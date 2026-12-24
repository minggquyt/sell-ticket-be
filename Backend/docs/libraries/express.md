# express

Express tạo HTTP app, ghép router và chạy middleware. Dự án dùng CommonJS, tách
app khỏi entrypoint để có thể test HTTP không cần chạy cổng 3000.

## Dùng ở đâu

- [app.js](../../src/app.js): createApp, body parser, route health, mount auth, 404.
- [server.js](../../src/server.js): kiểm tra DB rồi listen PORT trên 0.0.0.0.
- [auth.routes.js](../../src/routes/auth.routes.js): ghép endpoint và middleware.
- [event.routes.js](../../src/routes/event.routes.js): hai endpoint public list/details.
- [admin.routes.js](../../src/routes/admin.routes.js): 7 endpoint ADMIN, bảo vệ bằng [auth.middleware.js](../../src/middlewares/auth.middleware.js).
- [seat.routes.js](../../src/routes/seat.routes.js) và [order.routes.js](../../src/routes/order.routes.js) dùng JWT cho phiên, thanh toán và SSE.
- [payment.routes.js](../../src/routes/payment.routes.js) nhận webhook có chữ ký từ payOS và hỗ trợ kiểm tra URL.
- [error.middleware.js](../../src/middlewares/error.middleware.js): xử lý lỗi chung.

## Cấu hình hiện tại

Đoạn trích trong app, sau khi tạo app bằng `express()`:

```javascript
app.use(cors());
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use('/api/auth', createAuthRouter());
```

Middleware 404 nằm sau route; error handler nằm cuối. JSON lỗi trả 400; body quá
lớn trả 413 qua response helper. Body parser không thay thế validation field ở DTO.

## Khi thêm hoặc đổi API

Route chỉ khai báo đường dẫn/middleware và gọi controller. Controller dùng DTO,
gọi service, trả qua response helper. SQL chỉ nằm ở repository. Controller async
hiện bắt lỗi bằng try/catch rồi gọi `next(error)` để tới middleware lỗi.

Đổi body limit tại app.js và cập nhật test request quá lớn. Đổi cổng qua PORT;
Compose truyền PORT cho container. App hiện chưa cấu hình trust proxy, cần xét
đúng reverse proxy của môi trường trước khi deploy.

Xem [API index](../api/README.md) và [Express 4 API](https://expressjs.com/en/4x/api/).
