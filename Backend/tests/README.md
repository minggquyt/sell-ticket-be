# Test REST API backend

Mỗi bộ test có đúng bốn file: api.test.js, result.md, run.sh và run.cmd.
Các suite gửi HTTP thật và query PostgreSQL riêng, không mock service/repository.

| Endpoint | Script macOS/Linux/Git Bash (từ root) | Kết quả |
| --- | --- | --- |
| Register | `bash Backend/tests/authen/register/run.sh` | [Register result](authen/register/result.md) |
| Login | `bash Backend/tests/authen/login/run.sh` | [Login result](authen/login/result.md) |
| Admin (7 endpoint) | `bash Backend/tests/admin/run.sh` | [Admin result](admin/result.md) |
| Events (list/details) | `bash Backend/tests/events/run.sh` | [Events result](events/result.md) |
| Booking (13 endpoint) | `bash Backend/tests/booking/run.sh` | [Booking result](booking/result.md) |

Windows chạy run.cmd trong folder tương ứng. Cần Node.js 24+, npm, Git và Docker
Desktop đang chạy. Script tự bật PostgreSQL, cài dependencies theo lockfile và
lấy cổng/tài khoản local từ Compose; không cần nhập URL DB. Chỉ DB test ngẫu nhiên
bị tạo/xóa, dữ liệu sell_ticket được giữ.

Từ Backend/, `npm test` chạy năm suite tuần tự. Chạy riêng bằng `npm run test:api:register`,
`npm run test:api:login`, `npm run test:api:events`, `npm run test:api:admin`
hoặc `npm run test:api:booking`. Test không được chạy đồng thời
khi mỗi suite đang tự npm ci vào cùng thư mục dependencies.

Booking dùng JWT từ login và SDK payOS với khóa test sinh ngẫu nhiên. Chỉ các
lệnh tạo, tra và hủy link được giả lập. Không cần khóa thật. Nếu đã cài dependencies,
có thể dùng `TEST_ADMIN_DATABASE_URL` trỏ tới DB `postgres` trên loopback,
không có query string, với quyền tạo và xóa DB tạm.

Suite booking kiểm tra thời gian giữ vé 120 giây, QR 300 giây và xác nhận
60 giây, cả lúc nhận webhook muộn và khi khôi phục phiên. Các ca hết hạn dịch
mốc thời gian trong DB tạm để kiểm tra ngay, giữ nguyên cấu hình ứng dụng.
Đơn cũ thiếu `payment_info.confirmSeconds` vẫn được đối soát theo mốc 30 giây.

Các ca [Admin](admin/result.md) kiểm tra giữ ID khi sửa giá, sửa thông tin sự kiện
và chặn thay sơ đồ khi còn vé hoặc đơn liên quan. Các ca [Booking](booking/result.md)
gọi cả API Admin để đổi giá lúc giữ và checkout, kiểm tra giá qua QR, nhả vé,
hủy, hết hạn, lỗi cổng, bán lại và hoàn tiền. BUY-057 mô phỏng schema trước khi
thêm `held_price` và chạy [migration](../../migrations/001_seat_held_price.sql)
hai lần trong DB tạm.

Các ca ADM-054 đến ADM-057 và EVT-027 đến EVT-028 kiểm tra lịch bán, múi giờ,
trạng thái theo giờ DB và cập nhật đồng thời. BUY-058 đến BUY-071 kiểm tra
giờ mở, giờ đóng, giới hạn giữ và 5 giây đệm, đổi lịch, mở lại, webhook,
QR, SSE, hoàn tiền và [migration lịch bán](../../migrations/002_event_sale_window.sql).
Các ca đúng mốc dùng cùng `statement_timestamp()` của PostgreSQL. BUY-067 chờ
cả hai HTTP request thực sự bị khóa rồi mới cho giao dịch đóng bán hoàn tất.

Nếu chuẩn bị môi trường thất bại trước khi test chạy, report vẫn là kết quả cũ;
xem thời điểm và source fingerprint trong result.md. Chạy lại sau khi đổi code
để cập nhật. Test email quota bật trust proxy loopback riêng trong test harness;
cấu hình app thật không bị thay đổi.
