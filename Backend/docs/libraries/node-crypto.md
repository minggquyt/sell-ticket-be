# node:crypto

Module built-in của Node.js, không cần npm install. Dự án dùng randomBytes tạo
salt và scrypt bất đồng bộ để hash password trước khi ghi database.

## Dùng ở đâu

- [password.util.js](../../src/utils/password.util.js): hashPassword.
- [auth.service.js](../../src/services/auth.service.js): hash trước khi tạo user.
- [auth.service.test.js](../../tests/auth.service.test.js): salt và derivation.
- [auth.integration.js](../../tests/auth.integration.js): kiểm tra hash đã lưu thật.

## Cấu hình hiện tại

| Thành phần | Giá trị |
| --- | --- |
| Salt | randomBytes(16), mới cho mỗi lần hash. |
| Thuật toán | scrypt bất đồng bộ, promisify qua node:util. |
| N / r / p | 16384 / 8 / 5. |
| Độ dài key | 64 byte. |
| maxmem | 32 MiB, giới hạn cấu hình cho thao tác scrypt. |
| Format lưu | scrypt$N$r$p$saltHex$keyHex. |

Đây là dẫn xuất hash một chiều, không giải mã lại để lấy password. Salt và tham
số lưu cùng hash; salt không phải secret. Nội dung password được giữ nguyên,
kể cả khoảng trắng, sau khi DTO kiểm tra type và độ dài.

## Cách dùng và thay đổi

Trong async service, import và gọi helper:

```javascript
const { hashPassword } = require('../utils/password.util');
const passwordHash = await hashPassword(password);
```

Không ghi password/hash vào log hoặc response. Repository nhận passwordHash để
lưu ở users.password; response DTO chỉ chọn field public.

Nếu đổi tham số/format, cần tính cách đọc hash đã lưu khi làm login, cập nhật test
và kiểm tra chi phí CPU/RAM. Hiện chưa có API login/hàm verify trong runtime,
chưa có cơ chế tự chuyển hash cũ từ hệ thống khác; test kiểm tra derivation độc lập.

Tài liệu chính thức: [Node.js 24 crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html).
Thông số register đã đối chiếu với
[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt).
