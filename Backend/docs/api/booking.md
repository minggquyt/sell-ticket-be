# Giữ vé, đơn hàng và thanh toán

Dùng base URL `http://127.0.0.1:3000/api`. [Đăng nhập](auth.md#post-login) để lấy
`data.token`, gửi `Authorization: Bearer <token>`. Các request có body dùng
`Content-Type: application/json`. Chỉ hai route webhook được gọi không cần JWT.

Một tài khoản có tối đa **một phiên đang giữ hoặc thanh toán**, từ 1 đến 4 vé
cùng sự kiện. Chỉ CUSTOMER được tạo phiên hoặc checkout. Đọc, nhả và hủy kiểm tra
chủ sở hữu bằng ID từ JWT. Server bỏ qua `userId`, giá và URL do trình duyệt gửi.

## Giá vé

| Thời điểm | Giá áp dụng |
| --- | --- |
| Xem ghế hoặc khu | `seats.price` là giá hiện tại của vé chưa bán. [Admin](admin.md) có thể tăng hoặc giảm giá. |
| Giữ thành công | Backend sao chép `price` vào `held_price` ngay khi giữ, kể cả xác nhận một phần hoặc nhận trực tiếp vé quá hạn. Đề nghị giữ một phần chưa chốt giá. |
| Khôi phục phiên RESERVED | `seats[].price` và `totalAmount` lấy từ giá đã giữ. Admin đổi giá không làm thay đổi phiên. |
| Tạo đơn | Ghi từng giá đã giữ vào `order_items.price`, ghi tổng vào `orders.total_amount` và xóa `held_price` trong cùng transaction. Mọi lần lấy lại QR, đối soát, xem lịch sử và hoàn tiền đều theo đơn đó. |
| Nhả, hết hạn hoặc trả ghế sau thanh toán | Xóa giá giữ của vé được trả. Lần giữ tiếp theo lấy giá bán mới nhất. Nếu cổng chưa xác nhận kết quả, vé vẫn thuộc đơn đang xử lý. |

Ví dụ A giữ một vé VIP giá 80.000 đồng, sau đó Admin tăng giá lên 100.000 đồng.
A vẫn checkout với giá 80.000 đồng. Nếu A nhả vé hoặc hủy đơn thành công,
B mua lại vé đó cùng một vé VIP khác với tổng tiền 200.000 đồng.

DB cũ cần [nâng cấp giá giữ](../../../Database/README.md#nâng-cấp-giá-giữ) và
[lịch bán](../../../Database/README.md#nâng-cấp-lịch-bán).

## Lịch bán vé

Backend lấy sự kiện từ ghế trong DB hoặc từ khu được chọn, dùng giờ PostgreSQL
để kiểm tra [lịch bán](events.md#lịch-bán-vé) sau khi lấy khóa và ngay trong
lệnh giữ vé hoặc tạo đơn mới. Được mua từ đúng giờ mở đến **trước** giờ đóng.

| API | Ngoài giờ bán |
| --- | --- |
| `reserve`, `confirm-partial-hold`, `reserve-zone` và `start-checkout` cho đơn mới | 409 `SALE_NOT_OPEN` nếu chưa mở, 409 `SALE_CLOSED` nếu đã đóng hoặc thiếu hạn đóng. Không giữ dở và không tạo QR mới cho phiên này |
| `my-active-session` | Phiên `RESERVED` ngoài lịch hết hiệu lực ngay, dù job chưa dọn. Khách có thể mua sự kiện khác |
| `release` | Vẫn được nhả vé đúng chủ. Nếu kèm mã đơn thì áp dụng điều kiện hủy đơn |
| Đơn đã tạo trước khi đóng | Lấy lại QR theo đúng đơn, xem trạng thái, SSE, hủy, webhook, đối soát và hoàn tiền theo quy tắc hiện hành |

Ví dụ đóng bán lúc **20:00:00**. Giữ ghế lúc 19:59:30 chỉ còn 30 giây.
Đúng 20:00:00, hệ thống chặn tạo đơn mới kể cả trong 5 giây đệm.
Nếu đã tạo đơn lúc 19:59:50, QR vẫn có hạn 20:04:50 và chờ đối soát
đến 20:05:50. Gọi lại checkout cùng danh sách ghế giữ nguyên mã đơn và hai mốc này.

Khi Admin dời lịch, [quy tắc cập nhật](admin.md) có thể rút ngắn hoặc kết thúc
phiên đang giữ. Việc mở lại không khôi phục phiên đã hết hạn.

## Thời hạn đặt vé

Các môi trường dùng chung [cấu hình đặt vé](../../src/config/booking.js).

| Bước | Thời gian | Mốc cho giao diện |
| --- | --- | --- |
| Giữ ghế, giữ theo khu hoặc xác nhận giữ một phần | Tối đa 2 phút, kết thúc sớm khi đóng bán | `reserved_until` trên phản hồi giữ chỗ, `reservedUntil` trên phiên RESERVED |
| Thanh toán QR | 5 phút từ lúc ghi đơn, theo độ chính xác giây | `expiresAt` |
| Chờ xác nhận | 1 phút sau hạn QR của đơn mới | `confirmUntil` |

Ví dụ giữ ghế lúc 20:00:00, tạo đơn lúc 20:00:10 thì hạn QR là 20:05:10.
Giao dịch đủ tiền lúc 20:05:09 vẫn có thể được cấp vé khi thông báo về lúc
20:05:55 nếu đơn còn giữ đúng ghế. Giao dịch đủ tiền lúc 20:05:11 chuyển
sang `REFUND_PENDING`. Đến 20:06:10, nếu đơn vẫn chờ thì job có thể đối soát
lần cuối. Chỉ thông báo đã nhả ghế khi server xác nhận kết quả.

Dùng `serverTime` để bù lệch đồng hồ. Đọc mốc trả về cho từng đơn, kể cả khi
tải lại, khôi phục phiên hoặc xem lịch sử. Đơn cũ có thể chỉ chờ xác nhận
30 giây. Không cộng dồn thời gian giữ vé còn dư vào hạn QR.

## Các bước mua vé

1. Lấy ID ghế hoặc tên khu từ [GET /events/:eventId/details](events.md).
2. Gọi `reserve` hoặc `reserve-zone`. Nếu còn một phần, cho người mua chọn
   xác nhận rồi gọi `confirm-partial-hold`. Dùng `data.serverTime` để bù lệch đồng hồ.
3. Gửi lại toàn bộ `data.seatIds` tới `start-checkout`. Mở `/checkout/:orderCode`
   của frontend, vẽ QR từ `paymentInfo.qrCode`. Tải lại bằng `GET /orders/:orderCode/payment`.
4. Theo dõi bằng SSE hoặc đọc lại payment, chỉ hiển thị vé khi `status=SUCCESS`.
   Nếu trang bị đóng, gọi `GET /seats/my-active-session`. Lịch sử ở `GET /orders/my-history`.

### POST /seats/reserve

```json
{ "seatIds": ["770e8400-e29b-41d4-a716-446655440010", "770e8400-e29b-41d4-a716-446655440011"] }
```

ID phải là UUID, không trùng kể cả khi đổi hoa/thường, thuộc một event SEAT_BASED.
Đủ chỗ trả HTTP 200, `success=true`. Mẫu `data` khi giữ một ghế thành công như sau.

```json
{
  "code": "FULLY_RESERVED",
  "seatIds": ["770e8400-e29b-41d4-a716-446655440011"],
  "reserved_until": "2026-12-24T13:02:00.000Z",
  "serverTime": "2026-12-24T13:00:00.000Z",
  "seats": [
    {
      "id": "770e8400-e29b-41d4-a716-446655440011",
      "seat_number": "A2",
      "zone_name": "STANDARD",
      "price": "12000",
      "status": "RESERVED",
      "reserved_until": "2026-12-24T13:02:00.000Z"
    }
  ]
}
```

Nếu chỉ còn A2, backend trả HTTP 200 và **chưa giữ ghế nào**. FE cần đọc cả
`success` và `data.code` trước khi chuyển màn hình.

```json
{
  "success": false,
  "statusCode": 200,
  "message": "Một số ghế bạn chọn vừa có người khác giữ.",
  "data": {
    "code": "PARTIAL_AVAILABILITY",
    "unavailableSeats": ["A1"],
    "availableSeats": [{ "id": "770e8400-e29b-41d4-a716-446655440011", "seat_number": "A2" }],
    "availableSeatIds": ["770e8400-e29b-41d4-a716-446655440011"]
  }
}
```

### POST /seats/confirm-partial-hold

Gửi `{"confirmSeatIds":["770e8400-e29b-41d4-a716-446655440011"]}`.
Server kiểm tra lại từng ghế. Đủ chỗ trả cùng dữ liệu như reserve với mã
`PARTIAL_RESERVED_SUCCESS`. Mất ghế trong lúc xác nhận trả 400 `PARTIAL_HOLD_EXPIRED`.

### POST /seats/reserve-zone

```json
{
  "eventId": "550e8400-e29b-41d4-a716-446655440000",
  "zones": [{ "zone_name": "VIP", "quantity": 2 }, { "zoneName": "REGULAR", "quantity": 1 }]
}
```

Chỉ nhận ZONE_BASED. Không lặp tên khu, số lượng nguyên dương, tổng tối đa 4.
Một khu thiếu vé thì toàn bộ yêu cầu thất bại. HTTP 200 trả `totalTickets`,
`seatIds`, `seats`, `reserved_until` và `serverTime`.

Nếu cùng tên khu có nhiều giá bán trên các vé chưa `SOLD`, API trả
409 `ZONE_PRICE_REQUIRED` ngay cả khi mua một vé và không giữ dở khu khác.
Admin cần kiểm tra và đồng bộ giá của khu. API chỉ nhận tên và số lượng,
không cho người mua tự chọn giá. Giá lịch sử của vé `SOLD` không chặn đặt vé.

### GET /seats/my-active-session

Không có phiên trả `data=null`. Nếu có, `data` chứa `step`, `eventId`,
`eventTitle`, `eventType`, `orderCode`, `checkoutUrl` (null), `totalAmount`,
`reservedUntil`, `serverTime` và `seats[]` gồm `id, seat_number, zone_name, price`.

- `RESERVED` có `orderCode=null`. Đếm ngược theo `reservedUntil` và `serverTime`.
  Checkout phải diễn ra trước cả `reservedUntil + 5 giây` và `sale_end_time`.
  Nhả chủ động có hiệu lực ngay.
- `PAYMENT_PROCESSING` có thêm `expiresAt, confirmUntil, phase`. Phiên tiếp tục
  tồn tại khi cổng chưa xác nhận kết quả. Không cộng gộp các đơn khác nhau.

### POST /seats/release

`{"seatIds":["770e8400-e29b-41d4-a716-446655440011"]}` nhả ghế RESERVED đúng chủ.
`{"seatIds":[]}` nhả toàn bộ ghế RESERVED của người gọi. Trả mảng
`{id, seat_number, current_order_code}`, gọi lặp lại trả `[]`.
Nếu có `orderCode` khác null, áp dụng quy tắc hủy đơn bên dưới, kể cả khi body
có cả `seatIds`. Mảng trả về khi đó ghi mã đơn vừa hủy.

### POST /seats/start-checkout

Gửi `{"seatIds":["770e8400-e29b-41d4-a716-446655440011"]}`. Nhả ghế dư trước
khi checkout nếu muốn mua ít hơn. Nếu thiếu giá giữ, giá không phải số nguyên
VND dương hoặc tổng vượt miền số nguyên an toàn, API trả 400 `INVALID_PRICE`
và không tạo đơn. Mã đơn do sequence PostgreSQL cấp. Không yêu cầu đủ 9 chữ số.

Mẫu `data` trả về khi đã lưu QR, dùng giá trị giả cho các trường ngân hàng.

```json
{
  "orderCode": 101,
  "totalAmount": 12000,
  "phase": "WAITING",
  "serverTime": "2026-12-24T13:00:10.100Z",
  "expiresAt": "2026-12-24T13:05:10.000Z",
  "paymentTimeout": "2026-12-24T13:05:10.000Z",
  "confirmUntil": "2026-12-24T13:06:10.000Z",
  "expiredAt": 1798117510,
  "paymentInfo": {
    "paymentLinkId": "link-101",
    "bin": "970422",
    "accountNumber": "123456",
    "accountName": "TEST",
    "amount": 12000,
    "description": "101",
    "qrCode": "QR-TEST",
    "currency": "VND"
  }
}
```

`expiredAt` tính bằng giây Unix. Gửi lại đúng tập ghế trong lúc chờ trả cùng
mã và QR đã lưu, giữ nguyên hạn. Nếu đang tạo hoặc chưa khôi phục được QR,
503 `PAYMENT_UNAVAILABLE` có `data.orderCode` khi đơn đã tạo. Theo dõi mã này
qua payment hoặc thử checkout lại cùng tập ghế. Nếu thiếu cấu hình, 503 trước
khi tạo đơn. Xem [cấu hình payOS và xử lý sự cố](../libraries/payos.md).

### GET /orders/:orderCode/payment và GET /orders/:orderCode/status

`orderCode` là số nguyên dương an toàn cho JavaScript. Cả hai trả
`orderCode, status, phase, totalAmount, expiresAt, confirmUntil, serverTime,
createdAt, eventId, eventTitle, eventType, eventStartTime, location, items`.
Mỗi item có `seatId, seatNumber, zoneName, price`.

| Route | Dữ liệu riêng | Đối soát |
| --- | --- | --- |
| payment | `paymentInfo` hoặc null | Đọc DB mặc định. Thêm `?sync=1` hoặc `?sync=true` để thử tra cổng. |
| status | `checkoutUrl` hoặc null | Tự thử tra cổng, kể cả đơn đã hủy, hết hạn hoặc thất bại để phát hiện tiền đến sau. |

Chỉ trả QR hoặc URL khi còn WAITING và không có cờ cần kiểm tra. Tra cứu tự động
cách nhau ít nhất 10 giây mỗi đơn. Nếu chưa xác nhận được, đọc trạng thái DB
hiện có. Không xem HTTP 200 là bằng chứng đã trả tiền.

| Pha | Hành vi |
| --- | --- |
| WAITING | Đồng hồ QR bắt đầu khi tạo đơn, trước khi gọi payOS. Hạn thanh toán là `expiresAt`. |
| CONFIRMING | Từ `expiresAt`, ẩn QR, khóa hủy và dặn khách không chuyển lại. Chỉ chấp nhận giao dịch có thời điểm ≤ `expiresAt`. Sau `confirmUntil` vẫn chờ nếu chưa xác minh được. |
| FINAL | SUCCESS, CANCELLED, EXPIRED, FAILED, REFUND_PENDING hoặc REFUNDED. |

### GET /orders/my-history

Trả mảng mới nhất trước, cùng trường với status. `totalAmount` là chuỗi numeric
trong lịch sử. `refundBank` cho đơn chờ hoàn gồm tên viết tắt ngân hàng và số
tài khoản nếu đã có. `refundBankError` cho biết lỗi tài khoản. `refundSnapshot`
chỉ xuất hiện dưới dạng object khi đã hoàn, không đưa ghi chú hay email nhân viên
vào phản hồi. [Admin](admin.md) xác nhận hoàn tiền thủ công.

### POST /orders/:orderCode/cancel

Không cần body. Chỉ hủy trong WAITING, kiểm tra với payOS trước khi nhả.
HTTP 200 trả `{orderCode, status:"CANCELLED", releasedSeats}`. Đã nhận tiền,
đã hết hạn QR hoặc đơn đã kết thúc trả 409. Kết quả chưa rõ trả 503.
Đọc lại payment sau khi hủy để hiển thị trạng thái mới nhất.

### GET /orders/:orderCode/events

Dùng `fetch` với Bearer token và `Accept: text/event-stream`. Trước khi mở
stream, lỗi trả JSON. Sau khi mở, mỗi khối gồm dòng `event: init` hoặc
`event: order_status`, dòng `data: <JSON>` và dòng trống. Dữ liệu có
`type` (INIT hoặc STATUS_CHANGED), `orderCode, status, phase, serverTime` và
`order` cùng cấu trúc với payment. Đơn kết thúc gửi bản cuối rồi đóng.

Tối đa 5 kết nối mỗi đơn trên một tiến trình. Giới hạn mỗi kết nối là
390 giây (300 giây QR + 60 giây xác nhận + 30 giây dự phòng). Khi mất kết nối,
đọc lại đơn hoặc mở lại stream. Hạn thanh toán vẫn giữ nguyên.
Heartbeat 15 giây đọc lại DB để thấy thay đổi từ tiến trình khác. Không giữ
client PostgreSQL trong lúc chờ. Tắt buffering ở proxy. FE demo có thể đọc lại
payment mỗi 12 giây khi stream hoạt động hoặc 3 giây khi ngắt.

### GET và POST /payos-webhook

GET kiểm tra route đang chạy, không kiểm tra khóa. POST nhận JSON nguyên gốc
từ payOS, SDK xác minh chữ ký trước khi cập nhật. Chỉ dùng `data` đã ký.
Thông báo hợp lệ được xử lý, thông báo trùng hoặc mã đơn không có trong DB trả
200. Chữ ký sai trả 400. Lỗi ghi trả 500, không xác minh được giao dịch trả
503. Không gọi route này từ frontend. [Quy tắc thanh toán](../libraries/payos.md).

## Mã lỗi

| HTTP | data.code |
| --- | --- |
| 400 | VALIDATION_ERROR, INVALID_SEATS, USER_HAS_ACTIVE_HOLD, ALL_SEATS_TAKEN, PARTIAL_HOLD_EXPIRED, ZONE_UNAVAILABLE, INVALID_HOLD, INVALID_PRICE |
| 400 webhook | INVALID_WEBHOOK, INVALID_SIGNATURE, INVALID_PAYMENT, LINK_MISMATCH |
| 401, 403 | AUTH_REQUIRED, TOKEN_INVALID, TOKEN_EXPIRED, FORBIDDEN |
| 404 | ORDER_NOT_FOUND cho cả mã không tồn tại và khác chủ |
| 409 | SALE_NOT_OPEN, SALE_CLOSED, HOLD_CONFLICT, ZONE_PRICE_REQUIRED, SESSION_CONFLICT, CHECKOUT_CONFLICT, ORDER_CONFLICT, ORDER_CONFIRMING, CANNOT_CANCEL |
| 429 | STREAM_LIMIT |
| 503 | PAYMENT_UNAVAILABLE |

[Kiểm thử bằng HTTP và PostgreSQL](../../tests/booking/result.md) · [Danh sách API](README.md)
