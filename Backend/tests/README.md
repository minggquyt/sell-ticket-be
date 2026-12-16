# Test REST API backend

Mỗi bộ test có đúng bốn file: api.test.js, result.md, run.sh và run.cmd.
Các suite gửi HTTP thật và query PostgreSQL riêng, không mock service/repository.

| Endpoint | Script macOS/Linux/Git Bash (từ root) | Kết quả |
| --- | --- | --- |
| Register | `bash Backend/tests/authen/register/run.sh` | [Register result](authen/register/result.md) |
| Login | `bash Backend/tests/authen/login/run.sh` | [Login result](authen/login/result.md) |
| Admin (7 endpoint) | `bash Backend/tests/admin/run.sh` | [Admin result](admin/result.md) |
| Events (list/details) | `bash Backend/tests/events/run.sh` | [Events result](events/result.md) |

Windows chạy run.cmd trong folder tương ứng. Cần Node.js 24+, npm, Git và Docker
Desktop đang chạy. Script tự bật PostgreSQL, cài dependencies theo lockfile và
lấy cổng/tài khoản local từ Compose; không cần nhập URL DB. Chỉ DB test ngẫu nhiên
bị tạo/xóa, dữ liệu sell_ticket được giữ.

Từ Backend/, `npm test` chạy bốn suite tuần tự; `npm run test:api:register`,
`npm run test:api:login` `npm run test:api:events` hoặc `npm run test:api:admin` chạy riêng từng suite. Test không được chạy đồng thời
khi mỗi suite đang tự npm ci vào cùng thư mục dependencies.

Nếu chuẩn bị môi trường thất bại trước khi test chạy, report vẫn là kết quả cũ;
xem thời điểm và source fingerprint trong result.md. Chạy lại sau khi đổi code
để cập nhật. Test email quota bật trust proxy loopback riêng trong test harness;
cấu hình app thật không bị thay đổi.
