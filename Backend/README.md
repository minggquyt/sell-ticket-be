# Sell Ticket Backend

## Docker

Dockerfile có stage `development` chạy nodemon và stage `production` dùng
`npm ci --omit=dev`, chạy `node src/server.js`. Cả hai chạy với user `node`.
Commit cả `package-lock.json` để team và Docker cài cùng phiên bản dependencies.

Khi có thư mục `Database/` cạnh `Backend/`, chạy từ thư mục cha:

```sh
docker compose -f Database/compose.yaml up -d --build
```

API: http://127.0.0.1:3000/health. Hướng dẫn local và deploy Heroku nằm trong
`../Database/README.md`.

Compose chọn stage dev và mount `src/` vào container. Sửa code trong `src/` sẽ
tự restart server; chỉ cần build lại khi đổi dependencies hoặc Dockerfile.
Lệnh `docker build` mặc định chọn stage production để deploy.

## Chạy trực tiếp

Copy `.env.example` thành `.env`, cấu hình DB rồi chạy:

```sh
npm ci
npm run dev
```

Đặt `DATABASE_SSL=false` khi dùng PostgreSQL local. Server dùng biến `PORT`
(mặc định 3000), phù hợp với cổng động do Heroku cung cấp.
