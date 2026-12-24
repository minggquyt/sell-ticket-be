# dotenv

dotenv đọc file .env vào process.env. Nó không quyết định Docker build stage
hoặc lệnh khởi động node/nodemon.

## Dùng ở đâu

- [server.js](../../src/server.js): nạp env trước khi tạo app.
- [database.js](../../src/config/database.js): nạp cấu hình pool.
- [.env.example](../../.env.example): mẫu cấu hình khi chạy Node trên máy.
- [Compose](../../../infra/compose.yaml): truyền biến môi trường local cho container.

## Ưu tiên cấu hình

Chạy npm run dev từ Backend/ thì dotenv tìm .env theo working directory này.
Chỉ copy .env.example khi chưa có .env, không ghi đè cấu hình cá nhân hiện có.
Với DB Docker local, URL trên máy dùng 127.0.0.1 và DATABASE_SSL=false.

Docker dev mount Backend/ vào /app và dùng /app làm working directory nên dotenv
có thể đọc file .env trên máy. Tuy nhiên biến đã có trong process không bị ghi đè
vì code không bật override: true. NODE_ENV, PORT, DATABASE_URL, DATABASE_SSL đang
được Compose đặt trực tiếp; JWT_SECRET/JWT_EXPIRES_IN cũng được Compose truyền
từ nội suy biến hoặc giá trị development mặc định. Compose cũng truyền FRONTEND_ORIGIN
và các biến PAYOS_* kể cả khi khóa để trống. Xem [cấu hình payOS](payos.md).

Vì thế sửa NODE_ENV trong .env không chuyển được chế độ Docker. Đổi build.target,
environment.NODE_ENV và mount dev theo [hướng dẫn infra](../../../infra/README.md).
Production image không chứa .env; cloud cần truyền runtime environment.

## Áp dụng thay đổi

Đổi .env cần restart backend, vì nodemon chỉ theo dõi src. Đổi environment trong
Compose cần chạy lại up để áp dụng. Các lệnh sau chạy từ root:

```bash
# Khi chỉ đổi .env
docker compose -f infra/compose.yaml restart backend
# Khi đổi Compose environment
docker compose -f infra/compose.yaml up -d backend
```

Không commit .env chứa secrets; commit .env.example và hướng dẫn tên biến.
Tài liệu chính thức: [dotenv](https://github.com/motdotla/dotenv).
