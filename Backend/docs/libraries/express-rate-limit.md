# express-rate-limit

Middleware đếm request cho register và login, không đặt một quota chung cho
toàn server. Register dùng 5 request/15 phút; login dùng 10 request/15 phút theo
IP/email, các bucket độc lập. Phần cấu hình bên dưới mô tả register.

## Dùng ở đâu

- [registration-limit.middleware.js](../../src/middlewares/registration-limit.middleware.js): tạo hai limiter.
- [login-limit.middleware.js](../../src/middlewares/login-limit.middleware.js): limiter riêng cho login.
- [auth.routes.js](../../src/routes/auth.routes.js): gắn chúng trước controller.
- [api.test.js](../../tests/authen/register/api.test.js): kiểm tra IP/email và Retry-After.

## Cấu hình hiện tại

Đoạn trích trong factory, handleLimit gọi response helper:

```javascript
const options = {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: handleLimit,
};
```

Hai limiter có store độc lập:

| Bucket | Key | Giới hạn |
| --- | --- | --- |
| IP | Key IP mặc định của thư viện | 5 request/15 phút, dù email thay đổi. |
| Email | req.body.email.trim().toLowerCase() | 5 request/15 phút, dù IP thay đổi. |

Limiter IP dùng chuẩn hóa IPv6 mặc định, có thể gom địa chỉ cùng subnet; không
tự thay key bằng req.ip khi chưa xét IPv6. Email limiter skip khi email không
phải string; DTO vẫn kiểm tra và trả 400. Request thất bại đã đi qua limiter vẫn
tính lượt. Nếu limiter trước chặn, request không tới limiter/controller phía sau.

Chạm một bucket trả 429, data.code RATE_LIMITED, header Retry-After theo giây.
Frontend nên đợi thời gian này thay vì gửi lại liên tục.

## Thay giới hạn và phạm vi bộ đếm

Sửa windowMs/limit tại middleware. Options chung tác động cả IP và email; muốn
khác nhau thì tách options. Store hiện nằm trong RAM từng process; nodemon/server
restart sẽ reset. Nhiều instance chưa chia sẻ quota; cần shared store nếu muốn
đồng bộ giới hạn khi triển khai nhiều instance.

App chưa trust proxy. Cần cấu hình theo hạ tầng để dùng đúng IP; không tin
X-Forwarded-For tùy ý từ client. Các test giả lập proxy chỉ cấu hình trong harness.

Tài liệu chính thức: [configuration](https://express-rate-limit.mintlify.app/reference/configuration).
