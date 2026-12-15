# Sell Ticket Backend

[Mục lục backend](docs/README.md) · [API](docs/api/README.md) ·
[Thư viện](docs/libraries/README.md)

## Đăng ký tài khoản

`POST /api/auth/register` tạo ngay user role `CUSTOMER`, hash mật khẩu bằng scrypt,
chưa gửi email/OTP. Validation và response nằm trong
[tài liệu API đăng ký](docs/api/auth.md). Chạy `npm test` để kiểm tra DTO, service và HTTP;
test tích hợp PostgreSQL dùng `TEST_DATABASE_URL` và `npm run test:integration`.

## Docker

Dockerfile có stage `development` chạy nodemon và stage `production` dùng
`npm ci --omit=dev`, chạy `node src/server.js`. Cả hai chạy với user `node`.
Commit cả `package-lock.json` để team và Docker cài cùng phiên bản dependencies.

Khi có đủ `Backend/`, `Database/` và `infra/`, chạy từ thư mục gốc dự án:

```sh
docker compose -f infra/compose.yaml up -d --build
```

API: http://127.0.0.1:3000/health. Hướng dẫn local và deploy Heroku nằm trong
[infra/README.md](../infra/README.md).

Compose chọn stage dev và mount thư mục `Backend/` vào `/app` để vẫn thấy `src/`
khi Git thay thế thư mục này. `/app/node_modules` dùng volume riêng với dependencies
từ image. Sửa code trong `src/` sẽ tự restart server sau 1 giây ổn định.
Khi đổi dependencies hoặc Dockerfile, chạy từ thư mục cha:

```sh
docker compose -f infra/compose.yaml up -d --build --renew-anon-volumes backend
```

Lệnh này cập nhật dependencies trong container và giữ dữ liệu DB local.
Lệnh `docker build` mặc định chọn stage production để deploy.

## Chạy trực tiếp

Copy `.env.example` thành `.env`, cấu hình DB rồi chạy:

```sh
npm ci
npm run dev
```

Đặt `DATABASE_SSL=false` khi dùng PostgreSQL local. Server dùng biến `PORT`
(mặc định 3000), phù hợp với cổng động do Heroku cung cấp.
