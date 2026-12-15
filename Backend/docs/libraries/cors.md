# cors

cors thêm header để browser quyết định frontend khác origin có được đọc response
backend hay không. Origin gồm scheme, hostname và port.

## Dùng ở đâu và cấu hình

[app.js](../../src/app.js) gọi middleware trước body parser/router:

```javascript
const cors = require('cors');
app.use(cors());
```

Đây là đoạn trích trong app. Hiện dùng cấu hình mặc định, không có allowlist
origin riêng và không bật credentials: true.

## Khi chỉnh

Sửa cors(...) trong app.js khi biết origin cụ thể của frontend. Nếu dùng cookie
cross-origin sau này, cần thiết kế đồng thời origin, credentials, cookie và cách
frontend gửi request. Hiện chưa có luồng login/cookie/session.

CORS không xác thực user hoặc thay thế authorization/rate limit. Postman/curl
không thực thi CORS như browser: Postman gọi được chưa chứng minh frontend browser
sẽ gọi được. Debug bằng Network: kiểm tra header response và preflight OPTIONS.

Tài liệu chính thức: [cors middleware](https://expressjs.com/en/resources/middleware/cors/).
