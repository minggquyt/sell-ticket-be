# Kết quả kiểm thử Admin API

**57/57 PASS** · 0 FAIL · 0 NOT RUN.

- Thời điểm: 2026-12-24 23:24:54 (Asia/Ho_Chi_Minh).
- Runtime: v24.20.0; PostgreSQL local qua pg; setup: PASS; cleanup: PASS.
- Commit nền: e84e659833b5b66e6cc9e192a19497bea9461db9; source SHA-256: 5a4d029458e132acccd02d7977b25255d719f134bc7345a0408d2e242deebfa7.
- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.

## Phạm vi và cách tính

Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case gọi endpoint Admin qua HTTP thật, dùng token login và fixture SQL trong database riêng. Test phân quyền, hoàn tiền, inventory và rollback; bigint vượt MAX_SAFE_INTEGER giữ dạng string. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.

Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Không tạo dữ liệu mẫu trong sell_ticket. Suite kiểm tra đủ 7 endpoint, JWT/quyền ADMIN hiện tại, so khớp ngân hàng, snapshot, xác nhận đồng thời, rollback và inventory. Không gọi dịch vụ chuyển khoản. Các lỗi DB được gây ra riêng trong DB test rồi khôi phục. Nền tảng chạy test là win32.

## Test cases

| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |
| --- | --- | --- | --- | --- |
| ADM-001 | Token login thật của ADMIN và CUSTOMER | 200; JWT dùng được trong middleware | HTTP 200, HTTP 200, HTTP 200, HTTP 200 | PASS |
| ADM-002 | Cả 7 endpoint thiếu token | 401 AUTH_REQUIRED; không ghi dữ liệu | HTTP 401, HTTP 401, HTTP 401, HTTP 401, HTTP 401, HTTP 401, HTTP 401 | PASS |
| ADM-003 | Cả 7 endpoint dùng CUSTOMER token | 403 FORBIDDEN | HTTP 403, HTTP 403, HTTP 403, HTTP 403, HTTP 403, HTTP 403, HTTP 403 | PASS |
| ADM-004 | Token hỏng, chữ ký sai, thuật toán sai, thiếu exp, sub sai | 401 TOKEN_INVALID | HTTP 401, HTTP 401, HTTP 401, HTTP 401, HTTP 401, HTTP 401 | PASS |
| ADM-005 | Token hết hạn và chưa có hiệu lực | 401 TOKEN_EXPIRED / TOKEN_INVALID | HTTP 401, HTTP 401 | PASS |
| ADM-006 | User bị xóa hoặc role đã hạ, dù JWT vẫn ADMIN | 401 hoặc 403 theo dữ liệu DB hiện tại | HTTP 401, HTTP 403, HTTP 403 | PASS |
| ADM-007 | Tickets gộp ghế, tên khách và trạng thái order | 200; đầy đủ whitelist DTO và status map | HTTP 200, HTTP 200, HTTP 200, HTTP 200, HTTP 200, HTTP 200, HTTP 200 | PASS |
| ADM-008 | Tickets zone và bigint vượt giới hạn JS | 200; ticketType zone; orderCode string chính xác | HTTP 200 | PASS |
| ADM-009 | Refunds chỉ REFUND_PENDING và REFUNDED, pending trước | 200; history items, current bank, FINAL | HTTP 200 | PASS |
| ADM-010 | Refunds user chưa có ngân hàng | 200; refundBank null | HTTP 200 | PASS |
| ADM-011 | Confirm refund trim, truncate và snapshot đóng băng | 200 REFUNDED; snapshot lưu actor, tiền, ngân hàng, thời gian | HTTP 200, HTTP 200 | PASS |
| ADM-012 | Confirm refund sai tài khoản hiện tại | 400; không thay status hoặc snapshot | HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-013 | Confirm khi sai status, không có order hoặc đang báo sai TK | 400; không thay trạng thái | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-014 | Hai confirm đồng thời cùng order | Một 200, một 400; chỉ một snapshot | HTTP 200, HTTP 400 | PASS |
| ADM-015 | Bigint tối đa được xác nhận chính xác | 200; không làm tròn orderCode | HTTP 200 | PASS |
| ADM-016 | Order code âm, 0, thập phân, khoa học, vượt bigint, injection | 400 VALIDATION_ERROR ở cả 2 action | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-017 | Thiếu bank fields, sai kiểu, body null hoặc array | 400 VALIDATION_ERROR | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-018 | Báo sai ngân hàng và chặn confirm tiếp theo | 200; trim/truncate reason; confirm 400 | HTTP 200, HTTP 400 | PASS |
| ADM-019 | Reason quá ngắn hoặc sai kiểu | 400 VALIDATION_ERROR | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-020 | Báo sai TK order đã hoàn hoặc không tồn tại | 400 ADMIN_REQUEST_INVALID | HTTP 400, HTTP 400 | PASS |
| ADM-021 | Create SEAT: rows × ceil, giá 0 fallback | 200; 12 ghế A1..C4 AVAILABLE, giá 200000 | HTTP 200 | PASS |
| ADM-022 | Create SEAT seatsPerRow rõ ràng không chặn totalSeats | 200; 2×3 = 6 ghế dù totalSeats=1 | HTTP 200 | PASS |
| ADM-023 | Create ZONE uppercase và numbering | 200; đúng số lượng zone, giá 0 fallback | HTTP 200 | PASS |
| ADM-024 | Create đầy đủ metadata, FK và JSON | 200; public read nhìn thấy tên category/city | HTTP 200, HTTP 200 | PASS |
| ADM-025 | Create required fields và enum lỗi | 400; không tạo event | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-026 | Số lượng phải nguyên dương, giá không âm, giới hạn inventory | 400; không dùng numeric string hoặc tạo quá 10000 ghế | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-027 | Metadata timestamp, UUID, thumbnails sai kiểu | 400 VALIDATION_ERROR | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-028 | Create FK không có thật rollback | 400; không để event hoặc seats thừa | HTTP 400 | PASS |
| ADM-029 | Create lỗi insert inventory rollback event | 500; không để event thừa | HTTP 500 | PASS |
| ADM-030 | Update inventory chưa held/sold tạo lại ID và giữ metadata thiếu | 200; đúng ghế mới, metadata giữ nguyên | HTTP 200, HTTP 200 | PASS |
| ADM-031 | Update chỉ metadata khi toàn ghế AVAILABLE | 200; giữ nguyên 84 ghế, ID, giá và metadata thiếu | HTTP 200, HTTP 200 | PASS |
| ADM-032 | Đổi giá khi có vé đang giữ, chờ thanh toán và đã bán | 400 nếu đổi sơ đồ, 200 nếu giữ sơ đồ, giá giữ và SOLD bất biến | HTTP 200, HTTP 400, HTTP 400, HTTP 200 | PASS |
| ADM-033 | Cập nhật metadata rồi gửi giá ghế bằng 0 | 200 cho metadata, 400 cho giá 0, giữ nguyên ghế | HTTP 200, HTTP 200, HTTP 400 | PASS |
| ADM-034 | Giảm giá VIP khi có vé đang giữ | 400 cho giá 0, 200 cho giá hợp lệ, giữ phiên VIP và giá khu khác | HTTP 200, HTTP 400, HTTP 200 | PASS |
| ADM-035 | Update invalid UUID, missing event và bad input | 400; metadata/config validation | HTTP 400, HTTP 400, HTTP 200, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-036 | Update FK lỗi rollback metadata và inventory | 400; dữ liệu gốc giữ nguyên | HTTP 200, HTTP 400 | PASS |
| ADM-037 | Update lỗi khi tạo inventory mới rollback cả xóa ghế và metadata | 400; event và ghế cũ giữ nguyên | HTTP 200, HTTP 400 | PASS |
| ADM-038 | Delete event không có liên kết | 200 data null; event biến mất | HTTP 200 | PASS |
| ADM-039 | Delete event có ghế bị FK chặn | 400; không cascade dữ liệu | HTTP 200, HTTP 400 | PASS |
| ADM-040 | Delete invalid UUID hoặc event không tồn tại | 400 | HTTP 400, HTTP 400 | PASS |
| ADM-041 | Lỗi DB trong list tickets/refunds không lộ SQL | 500 INTERNAL_SERVER_ERROR | HTTP 500, HTTP 500 | PASS |
| ADM-042 | JSON malformed và payload quá lớn | 400 VALIDATION_ERROR; 413 PAYLOAD_TOO_LARGE | HTTP 400, HTTP 413 | PASS |
| ADM-043 | Thiếu JWT config và DB auth lỗi không bị biến thành 401 | 500; không cho phép truy cập | HTTP 500, HTTP 500 | PASS |
| ADM-044 | Confirm lỗi ghi snapshot phải rollback trạng thái | 500 generic; status/snapshot rollback và lần thử lại thành công | HTTP 500, HTTP 200 | PASS |
| ADM-045 | Confirm và báo sai TK đồng thời | Một 200 và một 400; không tồn tại REFUNDED kèm cờ sai TK | HTTP 200, HTTP 400 | PASS |
| ADM-046 | Update ZONE chưa held tạo lại inventory | 200; ID mới, uppercase, giá 0 fallback khi tạo lại | HTTP 200, HTTP 200 | PASS |
| ADM-047 | Create metadata null và update JSON array | 200; null được giữ, JSON array không biến thành PostgreSQL array | HTTP 200, HTTP 200 | PASS |
| ADM-048 | Ghế đã nhả có order_items lịch sử | Đổi giá và tiêu đề giữ ID và giá đơn, đổi sơ đồ bị FK chặn | HTTP 200, HTTP 200, HTTP 400 | PASS |
| ADM-049 | Lỗi DB ở refund-bank-error không lộ chi tiết nội bộ | 500 INTERNAL_SERVER_ERROR | HTTP 500 | PASS |
| ADM-050 | Hai update cùng event được tuần tự hóa | Cả 2 thành công, không nhân đôi inventory | HTTP 200, HTTP 200, HTTP 200 | PASS |
| ADM-051 | Decimal gần MAX_SAFE_INTEGER không bị làm tròn trong ticket | 200; tiền cần thêm độ chính xác giữ string | HTTP 200 | PASS |
| ADM-052 | Giá VND lẻ, khu trùng và sơ đồ thiếu | 400 khi tạo hoặc sửa, giữ nguyên giá và sơ đồ | HTTP 200, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-053 | Gửi lại cấu hình khu khi tất cả vé còn trống | Giữ ID khi đổi thứ tự khu hoặc chỉ đổi một giá | HTTP 200, HTTP 200, HTTP 200, HTTP 400 | PASS |
| ADM-054 | Tạo lịch có múi giờ, mở ngay hoặc hẹn giờ | Trả mốc UTC, trạng thái bán độc lập giờ diễn | HTTP 200, HTTP 200, HTTP 200 | PASS |
| ADM-055 | Thiếu hạn đóng, sai múi giờ hoặc thứ tự hai mốc | 400, DB cũng từ chối khoảng rỗng, không tạo sự kiện | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| ADM-056 | Sửa từng mốc theo lịch đang lưu | Giữ ID và giá, chặn khoảng sai, cho bỏ giờ mở, không cho xóa hạn đóng | HTTP 200, HTTP 400, HTTP 400, HTTP 400, HTTP 200, HTTP 200 | PASS |
| ADM-057 | Hai yêu cầu sửa một mốc đồng thời | Một thành công, một bị chặn, không ghi khoảng đảo ngược | HTTP 200, HTTP 200, HTTP 400 | PASS |

## Chạy lại

- macOS/Linux/Git Bash: chạy [run.sh](run.sh).
- Windows: mở [run.cmd](run.cmd).

Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.

```bash
bash Backend/tests/admin/run.sh
```

Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:

```bash
TEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:admin
```

Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị PostgreSQL local từ Compose. [Mục lục kiểm thử](../README.md).
