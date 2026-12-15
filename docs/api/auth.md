# API đăng ký tài khoản

Base URL local: `http://127.0.0.1:3000/api/auth`.

Giai đoạn hiện tại đăng ký trực tiếp, chưa xác minh email: không gửi email,
không cần Gmail App Password hoặc Postal, không phát hành JWT. Các bảng
`pending_registrations` và `registration_otps` được giữ cho giai đoạn OTP sau;
API đăng ký hiện không ghi vào hai bảng này. Chưa triển khai login,
verify/resend/cancel OTP hoặc các API hồ sơ.

## POST /register

Header: `Content-Type: application/json`. Không cần Bearer token.

| Field | Bắt buộc | Quy tắc |
| --- | --- | --- |
| `email` | Có | Chuỗi email hợp lệ; trim và chuyển chữ thường trước khi kiểm tra trùng/lưu. |
| `password` | Có | Chuỗi từ 6 ký tự Unicode, tối đa 1024 byte UTF-8; giữ nguyên khoảng trắng và nội dung. |
| `fullName` | Không | Chuỗi tối đa 255 ký tự, không chứa NUL; trim; bỏ trống thì dùng phần trước `@`. |
| `phone` | Có | Chuỗi 10–11 chữ số sau khi trim; không nhận số JSON, khoảng trắng bên trong hoặc tiền tố `+84` ở API đăng ký. |

Chỉ nhận các field trên. Những field như `role`, `id`, `created_at` từ client
không được sử dụng. Service luôn tạo user role `CUSTOMER`.

```bash
curl -i http://127.0.0.1:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","password":"password123","fullName":"Nguyễn Văn A","phone":"0901234567"}'
```

Thành công trả HTTP `201`, user được tạo ngay trong `public.users`:

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Đăng ký tài khoản thành công!",
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "user@example.com",
    "fullName": "Nguyễn Văn A",
    "role": "CUSTOMER",
    "phone": "0901234567"
  }
}
```

Password lưu trong cột `users.password` dưới dạng hash scrypt kèm salt ngẫu nhiên
và tham số. Không lưu plaintext, không trả password/hash qua API. Các query dùng
tham số SQL. Unique constraint của DB xử lý cả hai request cùng đăng ký một email;
request bị trùng vẫn nhận `409`.

Scrypt dùng `N=16384, r=8, p=5`, một cấu hình được liệt kê trong
[OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt).
Format lưu: `scrypt$N$r$p$saltHex$keyHex`, để phần đăng nhập sau có thể đọc
đúng thuật toán/tham số. Chưa hỗ trợ xác thực password hash cũ từ hệ thống khác.

## Lỗi và rate limit

| HTTP | `data.code` | Trường hợp |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Body/field không hợp lệ hoặc JSON bị lỗi; lỗi field có thêm `data.errors`. |
| `409` | `EMAIL_ALREADY_EXISTS` | Email đã tồn tại, kể cả khác cách viết hoa/thường. |
| `413` | `PAYLOAD_TOO_LARGE` | Request body vượt 16 KiB. |
| `429` | `RATE_LIMITED` | Vượt 5 request/15 phút theo IP hoặc email đã trim/chuyển chữ thường. |
| `500` | `INTERNAL_SERVER_ERROR` | Lỗi ngoài dự kiến; không trả chi tiết DB hoặc stack trace. |

```json
{
  "success": false,
  "statusCode": 409,
  "message": "Email này đã được sử dụng.",
  "data": { "code": "EMAIL_ALREADY_EXISTS" }
}
```

Giới hạn IP và email dùng bucket độc lập; bucket nào hết lượt thì chặn request.
Tính cả request không thành công đã đi qua middleware. Response `429` có header
`Retry-After` theo giây. Bucket nằm trong bộ nhớ từng process, reset khi restart
server/nodemon; chưa dùng shared store cho nhiều instance.

Ứng dụng hiện không trust các header proxy từ client. Trước khi triển khai sau
reverse proxy/Heroku, cần cấu hình `trust proxy` theo hạ tầng thực tế để rate limit
nhận đúng IP; không bật trust proxy tùy ý cho mọi nguồn.

## Kiến trúc và test

```text
server.js → app.js → auth.routes.js → auth.controller.js
                                      ├── auth.dto.js
                                      └── auth.service.js → auth.repository.js
```

DTO validate/chuẩn hóa input và định dạng output. Service xử lý nghiệp vụ/hash
password. Repository chỉ query DB và trả kết quả thô. Middleware xử lý giới hạn
request và lỗi; response dùng helper chung. App được tách khỏi entrypoint để test
HTTP mà không khởi động cổng 3000 hoặc kết nối DB cloud.

Từ `Backend/`:

```bash
npm ci
npm test
```

`npm test` chạy test DTO, password/service và HTTP với repository/service được mock;
không cần PostgreSQL hoặc email provider. Test tích hợp cần một DB riêng đã được
khởi tạo bằng `Database/types.sql` rồi `Database/schema.sql`:

```bash
TEST_DATABASE_URL=postgresql://user:password@127.0.0.1:5432/sell_ticket_test DATABASE_SSL=false npm run test:integration
```

Chỉ trỏ `TEST_DATABASE_URL` vào database dành cho test. Nếu chưa cấu hình, test
tích hợp sẽ được skip. Test tạo dữ liệu bằng email UUID riêng và dọn chúng sau khi
chạy; kiểm tra ghi DB, hash password, cạnh tranh email, dữ liệu cũ viết hoa và
việc không ghi vào các bảng OTP.

Nếu test trong backend Docker, hostname DB là `postgres`. Sau khi thêm dependencies,
build lại để cập nhật image và volume dependencies:

```bash
docker compose -f Database/compose.yaml up -d --build --renew-anon-volumes backend
docker compose -f Database/compose.yaml exec backend npm test
```

Các lệnh Docker trên chạy từ thư mục gốc `sell-ticket/`.
