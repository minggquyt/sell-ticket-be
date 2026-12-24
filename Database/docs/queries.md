# PostgreSQL local qua terminal

Các lệnh `docker compose` bên dưới chạy tại thư mục gốc `sell-ticket/` có
`infra/compose.yaml`. Các lệnh trong khối `sql` và lệnh bắt đầu bằng `\` chạy
bên trong psql, trừ phần minh họa chạy trực tiếp hoặc từ file.

## Khởi động và mở psql

Nếu chưa chạy cả hệ thống, xem [startup lần đầu](../../infra/README.md). Nếu chỉ
cần database:

```bash
docker compose -f infra/compose.yaml up -d postgres
docker compose -f infra/compose.yaml ps
docker compose -f infra/compose.yaml exec postgres psql -U ticket_dev -d sell_ticket
```

Thấy prompt `sell_ticket=#` là đã vào PostgreSQL. Không gõ câu SQL thẳng vào
terminal zsh/bash khi chưa mở psql. SQL kết thúc bằng `;` và có thể xuống nhiều dòng:

```sql
SELECT id, email, full_name, role, phone, created_at
FROM public.users
ORDER BY created_at DESC
LIMIT 20;
```

DB mới chưa có dữ liệu mẫu nên kết quả `(0 rows)` là bình thường. Có thể tạo user
qua [API register](../../Backend/docs/api/auth.md) rồi query lại. Không tự INSERT mật khẩu plaintext
vào `users.password`: endpoint đăng ký có bước hash mật khẩu.

## Lệnh psql thường dùng

Các lệnh này không cần dấu `;`:

| Lệnh | Công dụng |
| --- | --- |
| `\conninfo` | Xem database và user đang kết nối. |
| `\dt public.*` | Xem danh sách bảng trong schema public. |
| `\d public.users` | Xem cột, default, index và constraint của bảng users. |
| `\d public.orders` | Xem cấu trúc bảng orders. |
| `\x auto` | Tự đổi sang hiển thị dọc khi kết quả quá rộng. |
| `\pset pager off` | Tắt phân trang của trình hiển thị kết quả. |
| `\timing on` | Hiển thị thời gian chạy mỗi câu SQL. |
| `\r` | Xóa câu SQL đang nhập dở. |
| `\q` | Thoát psql về terminal máy. |

Prompt đổi sang `sell_ticket-#` thường là đang chờ phần còn lại của câu SQL.
Nếu nhập nhầm, nhấn `Ctrl+C` để hủy câu hiện tại và gõ lại. Nếu đang xem kết quả
trong pager và thấy `(END)`, nhấn `q` để quay lại psql.

## Các câu SELECT để thử

Xem các tài khoản gần nhất, chỉ chọn field cần thiết thay vì lấy cả password hash:

```sql
SELECT id, email, full_name, role, phone, created_at
FROM public.users
ORDER BY created_at DESC, id
LIMIT 20;
```

Tìm email chính xác hoặc gần đúng, không phân biệt hoa/thường:

```sql
SELECT id, email, full_name, role
FROM public.users
WHERE lower(email) = lower('register.demo@example.com');

SELECT id, email, full_name
FROM public.users
WHERE email ILIKE '%example.com%'
ORDER BY created_at DESC;
```

Đếm user và thống kê theo role:

```sql
SELECT COUNT(*) AS total_users FROM public.users;

SELECT role, COUNT(*) AS total
FROM public.users
GROUP BY role
ORDER BY role;
```

Xem sự kiện với category/city; `LEFT JOIN` vẫn giữ sự kiện chưa có category/city:

```sql
SELECT e.id, e.title, e.start_time, e.sale_start_time, e.sale_end_time, e.event_type,
       c.name AS category_name, ci.name AS city_name
FROM public.events AS e
LEFT JOIN public.categories AS c ON c.id = e.category
LEFT JOIN public.cities AS ci ON ci.id = e.city
ORDER BY e.start_time, e.id
LIMIT 20;
```

`start_time` là giờ diễn. Hai cột `sale_start_time` và `sale_end_time` xác định
lịch bán. [Kiểm tra sự kiện chưa có hạn đóng](../README.md#nâng-cấp-lịch-bán)
trước khi cho khách mua.

Xem đơn hàng và email người đặt:

```sql
SELECT o.order_code, u.email, o.total_amount, o.status, o.created_at
FROM public.orders AS o
JOIN public.users AS u ON u.id = o.user_id
ORDER BY o.created_at DESC, o.order_code DESC
LIMIT 20;
```

Xem ghế theo sự kiện:

```sql
SELECT e.title, s.seat_number, s.zone_name, s.price, s.held_price, s.status
FROM public.seats AS s
JOIN public.events AS e ON e.id = s.event_id
ORDER BY e.title, s.zone_name, s.seat_number
LIMIT 50;
```

`price` là giá hiện tại của vé chưa bán. `held_price` là giá của phiên
`RESERVED`. Khi đã có đơn, xem `order_items.price` theo `order_code`.
DB cũ xem [nâng cấp giá giữ](../README.md#nâng-cấp-giá-giữ) trước khi chạy truy vấn.

Phân trang đơn giản: trang đầu `OFFSET 0`, trang sau `OFFSET 20`.

```sql
SELECT id, email, full_name
FROM public.users
ORDER BY created_at DESC, id
LIMIT 20 OFFSET 20;
```

## Chạy SQL trực tiếp từ terminal

Không cần vào phiên psql tương tác; kết quả in ra rồi lệnh kết thúc:

```bash
docker compose -f infra/compose.yaml exec postgres \
  psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket \
  -c "SELECT id, email, role FROM public.users ORDER BY created_at DESC LIMIT 20;"
```

Chạy nhiều câu từ file trên máy. Ví dụ tự tạo file `queries.sql` ở root:

```sql
SELECT COUNT(*) AS total_users FROM public.users;
SELECT id, email, role FROM public.users ORDER BY created_at DESC LIMIT 10;
```

Sau đó chạy từ terminal máy:

```bash
docker compose -f infra/compose.yaml exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket < queries.sql
```

`-T` bỏ TTY để nhận stdin từ file; `ON_ERROR_STOP=1` dừng khi gặp SQL lỗi.
Nó không tự rollback các câu đã chạy thành công. Với ví dụ chỉ đọc, có thể thêm
`BEGIN READ ONLY;` đầu file và `ROLLBACK;` cuối file để phiên đó không ghi dữ liệu.
File trên máy không tự có trong container nên không dùng `psql -f queries.sql`
nếu chưa mount/copy file vào container.

## Kết nối từ công cụ DB trên máy

| Thuộc tính | Giá trị mặc định |
| --- | --- |
| Host | `127.0.0.1` |
| Port | `5432` |
| Database | `sell_ticket` |
| User | `ticket_dev` |
| Password | `ticket_local` |
| SSL | Tắt |

Backend bên trong Docker dùng hostname `postgres:5432`, còn DBeaver/pgAdmin trên
máy dùng `127.0.0.1:5432`. Nếu đổi `DB_PORT`, đổi port trong công cụ DB trên máy;
lệnh `docker compose exec postgres psql ...` vẫn giữ nguyên vì chạy trong container.

## Giữ dữ liệu và khởi tạo schema

Mỗi thành viên có dữ liệu local riêng trong named volume
`sell-ticket-local_postgres_data`. Git chỉ chia sẻ SQL và cấu hình, không chia sẻ
dữ liệu đã nhập. `down` giữ DB, `up -d` chạy lại với dữ liệu cũ.

```bash
docker compose -f infra/compose.yaml down
docker compose -f infra/compose.yaml up -d
```

Khi tạo volume mới, PostgreSQL chạy `Database/types.sql` trước, rồi
`Database/schema.sql`, tạo 4 enum và 10 bảng. Build/restart container hoặc sửa SQL
không tự cập nhật DB đã tồn tại. Với DB cũ nhưng còn trống, xem
[cách áp dụng schema một lần](../README.md#schema-ứng-dụng). Với DB có dữ
liệu, cần migration phù hợp; không reset chỉ để áp dụng thay đổi schema.

Các biến `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` cũng chỉ có tác dụng
khởi tạo khi volume trống; đổi chúng không tự đổi tài khoản/database hiện có.

## Reset DB local

Chỉ làm khi chủ đích muốn **xóa toàn bộ dữ liệu DB local**. Lệnh này xóa cả các
volume gắn với Compose, gồm volume dependencies; lần `up` sau sẽ tạo lại chúng.

```bash
docker compose -f infra/compose.yaml down -v
docker compose -f infra/compose.yaml up -d --build
```

Không cần reset DB cho việc sửa source hoặc cài lại dependencies backend.
