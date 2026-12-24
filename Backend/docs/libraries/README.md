# Thư viện backend

Mỗi trang mô tả cách dùng thực tế trong dự án và dẫn về file source. Phiên bản/range
xem [package.json](../../package.json); bản chính xác để cài lại xem
[package-lock.json](../../package-lock.json), không ghi lặp phiên bản trong tài liệu.

| Thư viện/module | Nhóm | Vai trò |
| --- | --- | --- |
| [express](express.md) | Dependency | App HTTP, router và middleware. |
| [jsonwebtoken](jsonwebtoken.md) | Dependency | Ký JWT cho login, xác thực Admin, ghế và đơn hàng. |
| [@payos/node](payos.md) | Dependency | Tạo QR, tra và hủy link, xác minh webhook. |
| [pg](pg.md) | Dependency | Pool và query PostgreSQL. |
| [validator](validator.md) | Dependency | Kiểm tra định dạng email trong DTO. |
| [express-rate-limit](express-rate-limit.md) | Dependency | Giới hạn register/login theo IP/email. |
| [cors](cors.md) | Dependency | Header CORS cho frontend khác origin. |
| [dotenv](dotenv.md) | Dependency | Đọc cấu hình .env vào process.env. |
| [nodemon](nodemon.md) | Dev dependency | Restart server khi sửa source. |
| [node:crypto](node-crypto.md) | Built-in Node.js | Salt ngẫu nhiên và hash password bằng scrypt. |

`node:util`, `node:test`, `node:assert` và `node:events` cũng là module built-in,
không cần npm install. Dependency gián tiếp được quản lý trong lockfile.

## Cài lại và thay đổi dependencies

Từ `Backend/` nếu chạy Node trên máy:

```bash
npm ci
npm ls --depth=0
npm test
```

`npm ci` dùng lockfile. Khi chủ đích thêm/cập nhật thư viện, dùng
`npm install <package>`; công cụ dev dùng `npm install --save-dev <package>`.
Commit cả package.json và lockfile, kiểm tra hành vi chịu ảnh hưởng và cập nhật
trang tài liệu tương ứng.

Với Docker, chạy từ root `sell-ticket/` sau khi dependencies hoặc Dockerfile đổi:

```bash
docker compose -f infra/compose.yaml up -d --build --renew-anon-volumes backend
docker compose -f infra/compose.yaml exec backend npm ls --depth=0
bash Backend/tests/authen/register/run.sh
```

Test API chạy trên máy với Node.js 24+ và Docker Desktop; script tự chuẩn bị DB
test riêng và ghi result.md.

Volume node_modules được khởi tạo từ image mới; không reset named volume DB.
Production dùng `npm ci --omit=dev`, nên code runtime không được phụ thuộc nodemon.
Thêm thư viện thì thêm trang theo tên package và link vào bảng trên; mô tả nơi
sử dụng/cấu hình của dự án thay vì sao chép toàn bộ tài liệu thư viện.
