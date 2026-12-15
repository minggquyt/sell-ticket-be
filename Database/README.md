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

## Phạm vi thư mục

`Database/` chứa schema SQL, enum và tài liệu truy vấn. Compose chạy nhiều dịch vụ
nằm ở `infra/compose.yaml`; hướng dẫn startup/dev/production và deploy nằm trong
[infra/README.md](../infra/README.md).

Dữ liệu thật nằm trong Docker volume `sell-ticket-local_postgres_data`, không
commit vào Git. Xem [cách dùng psql, SELECT/JOIN và quản lý dữ liệu](docs/queries.md).
