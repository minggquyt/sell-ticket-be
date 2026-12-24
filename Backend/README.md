# Sell Ticket Backend

[Mục lục backend](docs/README.md) · [API](docs/api/README.md) ·
[Thư viện](docs/libraries/README.md)

## Authentication

`POST /api/auth/register` tạo ngay user role `CUSTOMER`, hash mật khẩu bằng scrypt,
chưa gửi email/OTP. Validation và response nằm trong
[tài liệu API đăng ký](docs/api/auth.md). Test HTTP thật và bảng kết quả nằm trong
[hướng dẫn test auth](tests/README.md); chạy bằng run.sh hoặc run.cmd.

`POST /api/auth/login` xác minh password và trả JWT, user public và serverTime.
Test login: `bash Backend/tests/authen/login/run.sh` từ root hoặc run.cmd trên
Windows. Docker local có secret JWT development; khi chạy Node trực tiếp cần
đặt JWT_SECRET riêng theo [tài liệu login](docs/api/auth.md#post-login).

## Events

`GET /api/events` trả danh sách sự kiện với tên category/city. Public endpoint
`GET /api/events/:eventId/details` trả ghế, hoặc zone khi type=ZONE_BASED.
Xem [Events API](docs/api/events.md), [test case và kết quả](tests/events/result.md).
Chạy `bash Backend/tests/events/run.sh` từ root hoặc run.cmd trong folder đó.

## Đặt vé và thanh toán

[Booking API](docs/api/booking.md) gồm giữ ghế, mua theo khu, đơn hàng, QR và SSE.
Backend chốt giá khi giữ vé thành công. Sau khi nhả, lần giữ mới dùng giá bán
hiện tại. DB cũ cần nâng cấp [giá giữ](../Database/README.md#nâng-cấp-giá-giữ) và
[lịch bán](../Database/README.md#nâng-cấp-lịch-bán) trước khi chạy phiên bản này.

Admin cần đặt `sale_end_time` khi tạo sự kiện. Vé được giữ tối đa 2 phút,
đến trước giờ đóng bán. [Lịch bán](docs/api/booking.md#lịch-bán-vé) chỉ giới hạn
việc giữ vé và tạo đơn mới. Từ lúc tạo đơn, khách có 5 phút để thanh toán. Hệ thống dành
thêm 1 phút để xác minh giao dịch đúng hạn nếu chưa có kết quả.
Xem [cấu hình payOS](docs/libraries/payos.md) trước khi triển khai. Có thể chạy
`npm run test:api:booking` trong Backend mà không cần tài khoản payOS.

## Docker local

Dockerfile có stage `development` chạy nodemon và stage `production` dùng
`npm ci --omit=dev`, chạy `node src/server.js`. Cả hai chạy với user `node`.
Commit cả `package-lock.json` để team và Docker cài cùng phiên bản dependencies.

Khi có đủ `Backend/`, `Database/`, `migrations/` và `infra/`, chạy từ thư mục gốc dự án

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

## Admin API

Đã có 7 endpoint quản trị vé, hoàn tiền và sự kiện. Cần Bearer JWT và role ADMIN
hiện tại trong DB. Xem [contract, quy tắc inventory và ví dụ](docs/api/admin.md).
Chạy `bash Backend/tests/admin/run.sh` từ root hoặc mở run.cmd trong cùng folder
trên Windows; [kết quả kiểm thử](tests/admin/result.md).
