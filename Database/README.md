# Database — PostgreSQL

Mới clone dự án: xem [hướng dẫn startup](../infra/README.md).
Muốn viết SELECT/JOIN hoặc xem cấu trúc bảng qua terminal: xem
[hướng dẫn psql và truy vấn DB](docs/queries.md).

## Schema ứng dụng

Docker tự chạy `types.sql` trước, rồi `schema.sql` khi tạo volume PostgreSQL lần
đầu. Các lần restart hoặc build lại backend không chạy lại SQL. Hai file này
khởi tạo DB trống, không phải migration nâng cấp DB có sẵn.

`types.sql` định nghĩa bốn enum:

| Enum | Giá trị |
| --- | --- |
| `user_role` | `ADMIN`, `CUSTOMER` |
| `event_type_enum` | `SEAT_BASED`, `ZONE_BASED` |
| `order_status` | `PAYMENT_PROCESSING`, `SUCCESS`, `FAILED`, `EXPIRED`, `CANCELLED`, `REFUND_PENDING`, `REFUNDED` |
| `seat_status` | `AVAILABLE`, `RESERVED`, `PAYMENT_PROCESSING`, `SOLD` |

`schema.sql` tạo 10 bảng: `users`, `categories`, `cities`, `events`, `orders`,
`seats`, `order_items`, `system_audit_logs`, `pending_registrations`,
`registration_otps`, cùng các khóa ngoại, check constraint và hai sequence.
Schema chưa kèm dữ liệu mẫu.

Nếu đã có volume từ trước, Docker sẽ không tự thêm schema. Với DB thực sự trống,
áp dụng một lần từ thư mục `sell-ticket/`:

```sh
docker compose -f infra/compose.yaml exec -T postgres psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket < Database/types.sql
docker compose -f infra/compose.yaml exec -T postgres psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket < Database/schema.sql
```

Không chạy lại hai lệnh này trên DB đã có schema. Nếu DB đã có bảng/dữ liệu,
cần migration phù hợp thay vì reset volume. Kiểm tra các bảng bằng:

```sh
docker compose -f infra/compose.yaml exec postgres psql -U ticket_dev -d sell_ticket -c '\dt public.*'
```

## Nâng cấp giá giữ

DB mới đã có `seats.held_price` trong `schema.sql`. DB có sẵn cần chạy
[001_seat_held_price.sql](../migrations/001_seat_held_price.sql) trước khi dùng backend mới.
Khởi động lại Docker không tự chạy migration. Giữ nguyên volume.

1. Sao lưu DB nếu có dữ liệu cần bảo toàn. Tạm dừng các tiến trình ghi vào ghế và đơn,
   gồm API, worker và thao tác đổi giá. Với Docker local, chạy từ gốc repo
   `docker compose -f infra/compose.yaml stop backend` và giữ PostgreSQL chạy.
2. Chạy lệnh sau trong PowerShell cho DB Docker local. Với môi trường khác, dùng
   cùng file SQL trên đúng DB đích.

```powershell
Get-Content -Raw -Encoding utf8 migrations/001_seat_held_price.sql | docker compose -f infra/compose.yaml exec -T postgres psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket
```

3. Kiểm tra kết quả. Truy vấn đầu phải trả 0. Truy vấn sau liệt kê các khu có
   nhiều giá chưa bán hoặc có giá không hợp lệ. Bỏ qua vé đã bán.

```sql
SELECT count(*) AS missing_held_price
FROM public.seats
WHERE status = 'RESERVED' AND held_price IS NULL;

SELECT event_id, upper(zone_name) AS zone, array_agg(DISTINCT price ORDER BY price) AS prices
FROM public.seats
WHERE status <> 'SOLD'
GROUP BY event_id, upper(zone_name)
HAVING count(DISTINCT price) > 1
   OR bool_or(price <= 0 OR price <> trunc(price) OR price > 9007199254740991);
```

4. Hoàn tất [nâng cấp lịch bán](#nâng-cấp-lịch-bán) bên dưới trước khi
   khởi động lại API và worker. Trước khi cho
   khách mua lại, đối chiếu giá với bảng giá được duyệt và dùng
   [API Admin](../Backend/docs/api/admin.md) cập nhật đúng giá cho từng sự kiện
   hoặc khu cần sửa. Chỉ gửi giá, bỏ số lượng nếu giữ nguyên sơ đồ.

Migration chỉ gán `held_price = price` cho vé `RESERVED` thiếu giá giữ.
Có thể chạy lại mà không ghi đè giá đã giữ hoặc đơn cũ. Với vé từng bị nhả sai giá,
DB không đủ thông tin để suy ra giá đúng, kể cả khi mọi vé đều còn một mức giá cũ.
Truy vấn trên chỉ hỗ trợ rà soát. Không lấy giá thấp nhất hay cao nhất làm giá chuẩn.

Tránh chạy đồng thời hai phiên bản backend. Nếu cần quay về bản cũ, dừng giữ mới
và chờ xử lý hết các phiên `RESERVED` có `held_price IS DISTINCT FROM price`
trước khi chuyển, vì code cũ tính đơn trực tiếp từ `price`.

## Nâng cấp lịch bán

DB mới đã có lịch bán trong `schema.sql`. DB có sẵn cần chạy
[002_event_sale_window.sql](../migrations/002_event_sale_window.sql) sau 001.
Migration thêm hai cột `timestamptz`, ràng buộc thứ tự hai mốc và chỉ mục
`seats_reserved_session_idx` cho các phiên giữ vé. Chạy lại giữ nguyên lịch
đã cấu hình và các đơn cũ. Không lấy giờ diễn `start_time` làm hạn đóng.

1. Đối chiếu lịch bán được duyệt của từng sự kiện trước khi nâng cấp. Sao lưu DB,
   dừng nhận lượt giữ mới và để các phiên `RESERVED` hiện hữu kết thúc.
   Tạm dừng các tiến trình ghi trong lúc nâng cấp. Giữ PostgreSQL chạy.
2. Với Docker local, chạy từ gốc repo bằng PowerShell. Môi trường khác dùng
   cùng file SQL trên DB đích.

```powershell
docker compose -f infra/compose.yaml stop backend
Get-Content -Raw -Encoding utf8 migrations/002_event_sale_window.sql | docker compose -f infra/compose.yaml exec -T postgres psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket
```

3. Kiểm tra các sự kiện cần bổ sung hạn đóng bằng truy vấn chỉ đọc sau.

```sql
SELECT id, title, start_time, sale_start_time, sale_end_time
FROM public.events
WHERE sale_end_time IS NULL
ORDER BY start_time, id;
```

4. Khởi động đồng bộ API và worker phiên bản mới. Với Docker local dùng
   `docker compose -f infra/compose.yaml up -d --build backend`. Trước khi nhận
   lượt mua mới, dùng [PUT /api/admin/events/:eventId](../Backend/docs/api/admin.md)
   gửi `sale_end_time` có múi giờ cho từng sự kiện cần bán. Nếu cần hẹn giờ,
   gửi kèm `sale_start_time`. Kiểm tra `sale_status` trên [GET /api/events](../Backend/docs/api/events.md).

Sự kiện thiếu giờ đóng vẫn xem được và mặc định `CLOSED`. Tạo mới qua API
bắt buộc có hạn đóng. Các phiên giữ ngoài lịch không được tạo đơn mới.
Đơn đã lập tiếp tục được thanh toán và đối soát theo hạn riêng.
Không để backend cũ phục vụ song song vì phiên bản cũ bỏ qua lịch bán.

## Phạm vi thư mục

`Database/` chứa schema SQL, enum và tài liệu truy vấn. Compose chạy nhiều dịch vụ
nằm ở `infra/compose.yaml`; hướng dẫn startup/dev/production và deploy nằm trong
[infra/README.md](../infra/README.md).

Dữ liệu thật nằm trong Docker volume `sell-ticket-local_postgres_data`, không
commit vào Git. Xem [cách dùng psql, SELECT/JOIN và quản lý dữ liệu](docs/queries.md).
