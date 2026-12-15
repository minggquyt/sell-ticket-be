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

DTO validate/chuẩn hóa input và chọn output public. Service xử lý nghiệp vụ/hash
password; repository chỉ query DB. Response đi qua helper chung.

Bộ kiểm chứng gửi HTTP thật qua toàn bộ ứng dụng tới PostgreSQL, không mock.
[api.test.js](../../tests/authen/register/api.test.js) và
[result.md](../../tests/authen/register/result.md) nằm cùng thư mục.

Từ root trên macOS/Linux:

```bash
bash Backend/tests/authen/register/run.sh
```

Windows chạy `Backend\tests\authen\register\run.cmd`. Script tự chuẩn bị DB
local, cài dependencies và cập nhật bảng kết quả. Cần Node.js 24+, npm, Git và
Docker Desktop đang chạy. Xem [hướng dẫn test](../../tests/README.md).
