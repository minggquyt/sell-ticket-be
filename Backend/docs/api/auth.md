# Authentication API

Base URL local: `http://127.0.0.1:3000/api/auth`.

Giai đoạn hiện tại đăng ký trực tiếp, chưa xác minh email: không gửi email,
không cần Gmail App Password hoặc Postal; endpoint register không phát hành JWT. Các bảng
`pending_registrations` và `registration_otps` được giữ cho giai đoạn OTP sau;
API đăng ký hiện không ghi vào hai bảng này. Login đã có JWT; chưa triển khai
verify/resend/cancel OTP, refresh token hoặc các API hồ sơ.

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

## POST /login

Header: `Content-Type: application/json`. Không cần Bearer token.

| Field | Bắt buộc | Validation |
| --- | --- | --- |
| email | Có | Chuỗi email hợp lệ; trim và chuyển chữ thường trước khi query. |
| password | Có | Chuỗi không rỗng, tối đa 1024 byte UTF-8; giữ nguyên khoảng trắng và hoa/thường. |

```bash
curl -i http://127.0.0.1:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","password":"password123"}'
```

Thành công HTTP 200, header `Cache-Control: no-store`:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Đăng nhập thành công!",
  "data": {
    "token": "<jwt>",
    "user": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "user@example.com",
      "fullName": "Nguyễn Văn A",
      "role": "CUSTOMER",
      "phone": "0901234567"
    },
    "serverTime": "2026-12-15T16:00:00.000Z"
  }
}
```

User/role lấy từ DB, không nhận role/id/thời hạn token từ client. Response và JWT
không chứa password/hash; JWT chỉ chứa role, sub (user ID), iat và exp. ServerTime
là thời gian server dạng ISO UTC. Token ký HS256, mặc định hết hạn sau 7 ngày.

| HTTP | data.code | Trường hợp |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | Thiếu/sai kiểu field, email sai định dạng, password rỗng/quá dài hoặc JSON lỗi. |
| 400 | INVALID_CREDENTIALS | Sai password hoặc email không tồn tại; cùng thông báo `Email hoặc mật khẩu không đúng.` |
| 413 | PAYLOAD_TOO_LARGE | Body vượt 16 KiB. |
| 429 | RATE_LIMITED | Vượt 10 request/15 phút theo IP hoặc email chuẩn hóa; có Retry-After. |
| 500 | INTERNAL_SERVER_ERROR | Lỗi hệ thống hoặc cấu hình JWT không hợp lệ; không trả chi tiết nội bộ. |

Hai limiter login độc lập với nhau và với register. Tính cả request thất bại đã
đi qua limiter, kể cả thành công; bộ đếm nằm trong từng process và reset khi
restart. Không có khóa tài khoản vĩnh viễn hoặc shared store giữa nhiều instance.
Trust proxy vẫn cần cấu hình theo hạ tầng khi deploy.

Login hiện hỗ trợ hash scrypt do register của dự án tạo. Hash cũ/không hợp lệ hoặc
profile khác trả lỗi thông tin đăng nhập; chưa hỗ trợ bcrypt/đổi hash hệ thống cũ.
So sánh key bằng timingSafeEqual; email không tồn tại vẫn chạy derivation giả cùng
profile để giảm khác biệt đường xử lý. Chưa có profile hoặc refresh/logout token.
[Admin API](admin.md) dùng middleware verify Bearer JWT và kiểm tra role hiện tại trong DB.

### Cấu hình JWT

Docker local đã có secret development và TTL trong `infra/compose.yaml`, có thể
đổi bằng biến JWT_SECRET/JWT_EXPIRES_IN được Compose nội suy. Chỉ sửa Backend/.env
không ghi đè các giá trị Compose đã truyền. Khi đổi Compose env, chạy lại up -d.

Chạy Node trực tiếp: đặt JWT_SECRET riêng trong Backend/.env, ít nhất 32 byte,
không chỉ khoảng trắng. Tạo giá trị ngẫu nhiên bằng:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

JWT_EXPIRES_IN mặc định 7d; nhận số giây dương (ví dụ 3600) hoặc số nguyên dương
kèm s/m/h/d (ví dụ 30m, 2h, 7d). Cấu hình sai trả 500 khi phát token; không tự dùng
secret fallback. Secret gắn nhãn `sell-ticket-local-` bị từ chối ở production.
Không đưa secret thật vào source, log hoặc Git.

### Test login

Bốn file nằm cùng folder [tests/authen/login](../../tests/authen/login/api.test.js):
api.test.js, result.md, run.sh, run.cmd. Test gửi HTTP thật và dùng DB riêng,
user fixture được tạo qua register. [Kết quả từng case](../../tests/authen/login/result.md).

```bash
# Từ root, macOS/Linux/Git Bash
bash Backend/tests/authen/login/run.sh
```

Windows chạy `Backend\tests\authen\login\run.cmd`. Chạy `npm test` từ Backend/
để test cả register và login tuần tự; các script tự chuẩn bị PostgreSQL local.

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
