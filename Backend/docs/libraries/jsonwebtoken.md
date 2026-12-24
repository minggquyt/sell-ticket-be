# jsonwebtoken

Dependency dùng để ký và xác thực access token cho POST /api/auth/login. Được gọi tại
[token.util.js](../../src/utils/token.util.js), qua [auth.service.js](../../src/services/auth.service.js).

## Cấu hình hiện tại

| Thành phần | Giá trị |
| --- | --- |
| Thuật toán ký | HS256, đặt rõ trong options. |
| JWT_SECRET | Bắt buộc ít nhất 32 byte, không chỉ khoảng trắng. |
| JWT_EXPIRES_IN | Mặc định 7d; số giây dương hoặc số nguyên dương kèm s/m/h/d. |
| Payload | role từ DB, sub là user ID; thư viện thêm iat/exp. |

Token được trả qua response helper cùng user DTO và serverTime. Không đưa password,
hash hoặc thông tin ngân hàng vào payload. JWT đã ký không đồng nghĩa payload
được mã hóa; người có token có thể đọc claims.

Code chuyển TTL thành số giây trước khi gọi jwt.sign để tránh nhầm chuỗi số là
milliseconds. Key thiếu/quá ngắn hoặc TTL sai làm login trả lỗi 500 generic, không
fallback secret. Docker local có key gắn nhãn development; key đó bị từ chối khi
NODE_ENV=production. Cloud phải cấp secret ngẫu nhiên riêng qua runtime env.

## Kiểm tra và phạm vi

[Test login](../../tests/authen/login/api.test.js) xác minh chữ ký, subject/role,
thời hạn và hành vi key/TTL lỗi bằng token nhận từ HTTP thật.
[auth.middleware.js](../../src/middlewares/auth.middleware.js) verify HS256, expiry và UUID subject;
đọc user/role hiện tại từ DB trước khi cấp quyền. Thiếu token trả 401 AUTH_REQUIRED,
hết hạn TOKEN_EXPIRED, token lỗi TOKEN_INVALID; thiếu quyền ADMIN trả 403 FORBIDDEN.
[Test Admin](../../tests/admin/api.test.js) kiểm tra login token thật, thuật toán/chữ ký sai,
expiry, user bị xóa và admin bị hạ quyền. Refresh/logout chưa triển khai.
`jwt.decode` chỉ đọc payload, không xác thực token.

[Booking](../api/booking.md) dùng cùng middleware JWT. [requireCustomer](../../src/middlewares/customer.middleware.js)
kiểm tra quyền tạo phiên và checkout. Các truy vấn đơn dùng ID chủ sở hữu từ DB.

Thay secret làm token ký bằng key cũ không còn hợp lệ với key mới; thay TTL chỉ
tác động token phát hành sau đó. Không ghi token/secret vào log hoặc source.

Tài liệu chính thức: [node-jsonwebtoken](https://github.com/auth0/node-jsonwebtoken).
