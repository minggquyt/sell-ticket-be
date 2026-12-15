# Docker local: PostgreSQL + Node.js

Mới clone dự án: xem [hướng dẫn startup](../docs/getting-started.md).
Muốn viết SELECT/JOIN hoặc xem cấu trúc bảng qua terminal: xem
[hướng dẫn psql và truy vấn DB](../docs/database.md).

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
docker compose -f Database/compose.yaml exec -T postgres psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket < Database/types.sql
docker compose -f Database/compose.yaml exec -T postgres psql -v ON_ERROR_STOP=1 -U ticket_dev -d sell_ticket < Database/schema.sql
```

Không chạy lại hai lệnh này trên DB đã có schema. Nếu DB đã có bảng/dữ liệu,
cần migration phù hợp thay vì reset volume. Kiểm tra các bảng bằng:

```sh
docker compose -f Database/compose.yaml exec postgres psql -U ticket_dev -d sell_ticket -c '\dt public.*'
```

Yêu cầu: Docker Desktop đang chạy, Docker Compose v2. Đặt `Database/` cạnh `Backend/`.

Chạy từ thư mục `sell-ticket/`:

```sh
docker compose -f Database/compose.yaml up -d --build
curl http://127.0.0.1:3000/health
```

Không cần cài Node.js hoặc PostgreSQL trên máy. Compose tạo hai container riêng:
PostgreSQL và backend. Backend đợi DB sẵn sàng rồi mới khởi động. `Dockerfile`
định nghĩa cách đóng gói backend; `compose.yaml` kết nối các dịch vụ ở local.

Compose chọn stage `development`, cài cả devDependencies và chạy `npm run dev`
bằng nodemon. Thư mục `Backend/` được bind mount read-only vào `/app`: khi Git
thay thế thư mục `src/`, container vẫn nhận thư mục mới thay vì giữ mount cũ.
Sửa file trong `Backend/src/` là nodemon tự restart server, không cần build lại. Chế độ
`--legacy-watch` dùng polling để nhận thay đổi file qua Docker Desktop ổn định hơn.
Nodemon chờ 1 giây sau chuỗi thay đổi trước khi restart. Dependencies nằm trong
volume riêng `/app/node_modules`, được khởi tạo từ image, không dùng `node_modules`
trên máy. Bind mount báo lỗi nếu không có thư mục `Backend/`, không tự tạo thư mục trống.

Thông tin DB local: database `sell_ticket`, user `ticket_dev`, password `ticket_local`.
Các giá trị này chỉ dùng cho môi trường local. Compose truyền biến môi trường
trực tiếp, không cần tạo `.env` để chạy. Do mount cả thư mục backend ở chế độ dev,
dotenv có thể đọc `Backend/.env` nếu file tồn tại, nhưng không ghi đè các biến
Compose đã đặt. File này không được đóng gói vào image production.

Trong Docker, backend dùng hostname `postgres`. Nếu chạy Node trực tiếp trên máy,
đặt `DATABASE_URL=postgresql://ticket_dev:ticket_local@localhost:5432/sell_ticket`
và `DATABASE_SSL=false` trong `Backend/.env`.

```sh
# Xem log
docker compose -f Database/compose.yaml logs -f backend

# Chỉ cần build lại khi đổi package.json/package-lock.json hoặc Dockerfile
docker compose -f Database/compose.yaml up -d --build --renew-anon-volumes backend

# Mở PostgreSQL shell
docker compose -f Database/compose.yaml exec postgres psql -U ticket_dev -d sell_ticket

# Dừng, giữ dữ liệu
docker compose -f Database/compose.yaml down
```

`--renew-anon-volumes` cập nhật volume dependencies từ image mới, không reset
named volume dữ liệu PostgreSQL. Nếu còn container dùng mount `src/` cũ và báo
`Cannot find module '/app/src/server.js'`, thêm `--force-recreate` vào lệnh build
backend ở trên để thay container và áp dụng mount mới.

Nếu cổng bị trùng, ví dụ trên macOS/Linux:

```sh
API_PORT=3001 DB_PORT=5433 docker compose -f Database/compose.yaml up -d --build
```

Backend bên trong Docker vẫn kết nối `postgres:5432`. Chỉ cổng trên máy thay đổi.
Dữ liệu lưu trong volume `postgres_data`; `down` giữ dữ liệu, còn `down -v`
xóa dữ liệu local. Khi khởi tạo lại volume, Docker tạo schema từ hai file SQL;
hiện chưa có migration nâng cấp hoặc seed.

## Chia sẻ qua Git

Git repo đặt tại `sell-ticket/`, quản lý cả `Backend/` và `Database/`.
Commit cấu hình từ thư mục gốc để team lấy được đủ hai thư mục. Giữ đúng cấu trúc
thư mục ở trên để đường dẫn build hoạt động. Không commit `.env` hoặc `node_modules/`.

## Deploy backend lên Heroku sau này

Heroku chạy image backend, kết nối tới PostgreSQL cloud qua `DATABASE_URL`.
Compose này dành cho local. Không đưa PostgreSQL local hoặc Docker volume lên dyno.
Server đọc `PORT` do Heroku cấp và lắng nghe trên `0.0.0.0`.
Stage cuối cùng của Dockerfile là `production`: mặc định `docker build` tạo image
chỉ cài dependencies production và chạy `node src/server.js`, không chạy nodemon.

Chuẩn bị Heroku CLI, một app có tên `YOUR_APP`, và DB cloud trước khi deploy.
Thiết lập `DATABASE_URL` trong Settings > Config Vars của app; dùng `DATABASE_SSL=true`
cho cấu hình cloud hiện tại. Nếu dùng Heroku Postgres, add-on cung cấp `DATABASE_URL`.
Code hiện giữ cách cấu hình SSL cloud cũ (`rejectUnauthorized: false`);
cần cấu hình CA theo nhà cung cấp nếu muốn xác thực chứng chỉ đầy đủ.

Chạy từ `Backend/` (thay `YOUR_APP` bằng tên app thực tế):

```sh
heroku login
heroku container:login
docker buildx build --platform linux/amd64 --provenance=false --sbom=false --output type=docker --tag registry.heroku.com/YOUR_APP/web .
docker push registry.heroku.com/YOUR_APP/web
heroku container:release web --app YOUR_APP
heroku logs --tail --app YOUR_APP
```

Image dùng `linux/amd64` để phù hợp Heroku kể cả khi build trên Mac Apple Silicon.
Không đặt `PORT` cố định trong Heroku Config Vars. Trước khi release, phải cấu hình
DB vì server kiểm tra kết nối DB trước khi mở cổng HTTP.

Tài liệu: https://devcenter.heroku.com/articles/container-registry-and-runtime
