# @payos/node

[SDK Node chính thức](https://github.com/payOSHQ/payos-lib-node) dùng cho tạo, tra,
hủy link và xác minh webhook theo [API payOS](https://payos.vn/docs/api/).
Phiên bản cài đặt nằm trong [lockfile](../../package-lock.json).

## Cấu hình

Dùng `Backend/.env` khi chạy Node trực tiếp. Với Compose, đặt biến trong
`infra/.env` hoặc shell của Compose. Khi deploy, cấu hình bằng biến môi trường
của dịch vụ. Không đưa khóa vào Git, frontend, log, ảnh chụp hay report.

| Biến | Cách dùng |
| --- | --- |
| PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY | Cả ba thuộc cùng kênh của môi trường đang triển khai. Thiếu một biến thì chức năng gọi cổng bị tắt. |
| FRONTEND_ORIGIN | Origin của FE, ví dụ `http://localhost:5173` ở local. Production yêu cầu HTTPS. Không đặt path, query hay thông tin đăng nhập. |

Hai URL trả về và hủy đều trỏ tới `<FRONTEND_ORIGIN>/checkout/<orderCode>`.
Không dùng query redirect, dữ liệu trình duyệt hoặc cờ ngoài phần đã ký để bán vé.
Đường nhận thông báo là `POST https://<backend>/api/payos-webhook`. Việc đăng ký
do chủ kênh thực hiện riêng. **Tách kênh giữa các môi trường** vì hai DB trống
có thể cấp cùng mã đơn. Không chuyển webhook của demo sang máy cá nhân.

Sau khi cập nhật dependencies hoặc cấu hình Docker, chạy từ root dự án.

```sh
docker compose -f infra/compose.yaml up -d --build --renew-anon-volumes backend
docker compose -f infra/compose.yaml exec backend npm ls @payos/node --depth=0
```

[Config](../../src/config/payos.js) đặt timeout 6 giây, tắt retry ngầm và log SDK.
Không có khóa vẫn chạy được Auth, Events, giữ ghế, lịch sử và các bài kiểm thử.
Chạy `npm run test:api:booking` trong Backend để thử toàn bộ bằng kênh giả.

## Cách xử lý giao dịch

- [Order service](../../src/services/order.service.js) khóa người mua, kiểm cả phiên,
  ghi giá giữ của từng vé vào `order_items.price` và tổng vào `orders.total_amount`
  trong một transaction. QR, đối soát và hoàn tiền dùng số tiền của đơn kể cả
  khi giá bán đã thay đổi. Quyền tạo link được giữ tối đa
  20 giây trong `orders.payment_info`. Không giữ transaction trong khi chờ mạng.
- [Khi tạo đơn](../../src/repositories/order.repository.js), PostgreSQL chốt
  `expires_at` bằng thời điểm ghi đơn làm tròn xuống giây cộng 300 giây.
  payOS nhận cùng hạn qua `expiredAt` tính bằng giây Unix. Thời gian tạo QR
  được tính trong 5 phút. Gọi lại checkout không đặt lại đồng hồ.
- Đơn mới lưu `payment_info.confirmSeconds = 60`. API, màn hình hoàn tiền và
  job dùng `confirmUntil = expires_at + confirmSeconds`. Đơn tạo trước thay đổi
  thiếu trường này giữ 30 giây như cũ. Khi chuyển sang PAYMENT_PROCESSING,
  `seats.reserved_until` ghi mốc chờ xác nhận. Đủ tiền hợp lệ thì cấp vé ngay.
- Từ lúc hết hạn QR, khi chưa ghi nhận khoản tiền nào, chỉ nhả ghế dựa trên
  kết quả tra cứu bắt đầu từ `confirmUntil` trở đi. Nếu payOS báo CANCELLED,
  FAILED hoặc EXPIRED trong phút chờ, đơn vẫn có thể nhận giao dịch đúng hạn.
- [Dịch vụ gọi payOS](../../src/services/payos.service.js) dùng `paymentRequests.create`
  rồi lưu QR có điều kiện theo lượt tạo. Nếu mất phản hồi, lần sau tra mã cũ trước.
  Chỉ tạo lại khi lookup trả HTTP 404 cho đơn từng thử tạo và chưa có mã link.
  Đã có link nhưng thiếu QR thì trả 503. Không dựng QR từ dữ liệu suy đoán.
  Khi đã có mã link, tra cứu và hủy phải khớp mã đó.
- [Payment service](../../src/services/payment.service.js) nhận webhook qua
  `webhooks.verify`. Mỗi giao dịch có reference, số tiền VND và thời điểm.
  Chuỗi thời gian không ghi múi giờ được hiểu là giờ Việt Nam. Không dùng giờ
  nhận webhook thay giờ thanh toán. Cùng reference của một đơn chỉ tính một lần.
  Dữ liệu tra cứu phải khớp tổng các giao dịch và trạng thái cổng.
- Dù webhook, đối soát hay hủy tới trước, backend khóa lại đơn và kiểm tra
  trạng thái hiện tại. Cộng đủ tiền, mọi khoản đúng hạn (≤ expiresAt), các vé
  vẫn thuộc đơn và người mua thì bán cả nhóm. Nếu đã hủy, hết hạn, mất ghế
  hoặc trả muộn thì chuyển REFUND_PENDING. Không ghi đè ghế của đơn khác.
  Đã SUCCESS hoặc REFUNDED thì không đảo trạng thái vì thông báo lặp.
- Đóng bán chỉ chặn giữ vé và tạo đơn mới. Đơn đã tạo tiếp tục dùng QR, hạn
  xác nhận và giá đã chốt, kể cả khi trả tiền hoặc nhận webhook sau giờ đóng.
- [Job](../../src/jobs/booking.job.js) chạy trong server mỗi 15 giây, bỏ lượt nếu
  lần trước chưa xong. Nhả `RESERVED` khi hết hạn giữ cộng 5 giây hoặc khi
  [ngoài giờ bán](../api/booking.md#lịch-bán-vé), tùy mốc nào đến trước.
  Sau hạn xác nhận, lấy tối đa
  50 đơn mỗi lượt, 5 đơn song song. Nếu cổng vẫn PENDING và chưa có tiền,
  yêu cầu đóng link trước khi nhả ghế. Không nhả theo đồng hồ khi thiếu chứng cứ.
  Lỗi tra cứu thử lại sau 15 giây, từ lần thứ ba ghi cảnh báo và giãn tới 60 giây.
  Các mốc khác xem [booking.js](../../src/config/booking.js).

## Khi cần người kiểm tra

Dùng truy vấn chỉ đọc sau để tìm đơn chênh tiền, có giao dịch bổ sung, quá hạn
xác nhận hoặc gặp lỗi tra cứu lặp lại. Dữ liệu điều phối nằm trong JSONB hiện có.
DB cũ cần nâng cấp [giá giữ](../../../Database/README.md#nâng-cấp-giá-giữ) và
[lịch bán](../../../Database/README.md#nâng-cấp-lịch-bán) trước khi chạy backend mới.

```sql
SELECT order_code, status, total_amount, expires_at,
       payment_info->>'review' AS reason,
       payment_info->>'failures' AS failures,
       payment_info->>'syncAfter' AS retry_after
FROM public.orders
WHERE payment_info->>'review' IS NOT NULL
   OR (status = 'PAYMENT_PROCESSING' AND
       (expires_at + make_interval(secs => COALESCE((payment_info->>'confirmSeconds')::int, 30)) <= now()
        OR COALESCE((payment_info->>'failures')::int, 0) >= 3))
ORDER BY expires_at;
```

Đối chiếu orderCode, paymentLinkId, reference, tiền thực nhận và thời gian trên
kênh đúng môi trường. `AMOUNT_MISMATCH` là thừa tiền hoặc còn thiếu khi kết thúc
cửa sổ đối soát. `ADDITIONAL_PAYMENT` là khoản mới sau trạng thái cuối.
Admin hiện hoàn theo mệnh giá đơn nên cần xử lý riêng giao dịch chênh tiền.
Đơn chưa rõ kết quả vẫn có thể chặn phiên mới. Cần phân công người kiểm tra
trước khi mở bán thật. Không tự chuyển tiền, ép SUCCESS hoặc sửa ghế thủ công.
[Hướng dẫn API đặt vé](../api/booking.md) · [Test](../../tests/booking/result.md)
