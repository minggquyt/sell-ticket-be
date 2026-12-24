# validator

Thư viện kiểm tra định dạng chuỗi. Dự án dùng isEmail trong DTO đăng ký/đăng nhập;
password, phone và fullName được kiểm tra bằng JavaScript/regex trong DTO.

## Dùng ở đâu và cấu hình

[auth.dto.js](../../src/dto/auth.dto.js) import riêng hàm:

```javascript
const isEmail = require('validator/lib/isEmail');
```

DTO kiểm tra type trước, trim/chuyển email thành chữ thường rồi gọi isEmail.
Không dùng normalizeEmail để thay alias/dấu chấm theo nhà cung cấp email.

isEmail chỉ kiểm tra định dạng, không kiểm tra hộp thư có tồn tại hoặc người dùng
sở hữu nó. Kiểm tra trùng thuộc service/repository; xác minh OTP chưa triển khai.

## Thử và thay đổi

Từ Backend/ trên máy có Node và dependencies:

```bash
node -e "const isEmail = require('validator/lib/isEmail'); console.log(isEmail('user@example.com')); console.log(isEmail('invalid'));"
```

Kết quả mong đợi là true, false. Đổi validation tại validateRegister trong DTO,
cập nhật test DTO/HTTP và [contract register](../api/auth.md). Không đưa validation
format vào repository hoặc áp dụng chuẩn hóa email lên password.

Tài liệu chính thức: [validator.js](https://github.com/validatorjs/validator.js).

## UUID của events

[event.dto.js](../../src/dto/event.dto.js) dùng `validator/lib/isUUID` với mode
`loose`: kiểm tra định dạng UUID 8-4-4-4-12 cho kiểu uuid PostgreSQL, không ép phiên
bản UUID cụ thể. UUID sai trả 400 trước khi gọi service/repository.

[admin.dto.js](../../src/dto/admin.dto.js) dùng isUUID cho path/FK và isISO8601 strict
cho `start_time`, `sale_start_time` và `sale_end_time` có múi giờ. Khi sửa lịch,
service kiểm tra thứ tự hai mốc với dữ liệu đã khóa trong DB. DTO kiểm tra số lượng và giá vé trước khi mở transaction.

[seat.dto.js](../../src/dto/seat.dto.js) chuẩn hóa UUID về chữ thường trước khi
phát hiện trùng. [payos.service.js](../../src/services/payos.service.js) kiểm tra
ngày giao dịch bằng isISO8601 strict trước khi xử lý múi giờ.
