# Kết quả kiểm thử Events API

**28/28 PASS** · 0 FAIL · 0 NOT RUN.

- Thời điểm: 2026-12-24 23:25:16 (Asia/Ho_Chi_Minh).
- Runtime: v24.20.0; PostgreSQL local qua pg; setup: PASS; cleanup: PASS.
- Commit nền: e84e659833b5b66e6cc9e192a19497bea9461db9; source SHA-256: 5a4d029458e132acccd02d7977b25255d719f134bc7345a0408d2e242deebfa7.
- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.

## Phạm vi và cách tính

Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case gọi GET events hoặc details qua HTTP thật, dùng fixture SQL trong database riêng. Giá trị tiền/bigint/count được kiểm tra dưới dạng string để không mất độ chính xác. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.

Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Không tạo dữ liệu mẫu trong sell_ticket. Suite kiểm tra danh sách, ghế, tổng hợp zone, UUID lỗi và lỗi DB được che chi tiết. Không kiểm chứng luồng giữ ghế/thanh toán.

## Test cases

| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |
| --- | --- | --- | --- | --- |
| EVT-001 | Danh sách khi DB chưa có sự kiện | 200; data [] | HTTP 200 | PASS |
| EVT-002 | Danh sách với category/city JOIN | 200; tên thay UUID, đúng public fields | HTTP 200 | PASS |
| EVT-003 | LEFT JOIN giữ event không có category/city | 200; category/city null, event vẫn xuất hiện | HTTP 200 | PASS |
| EVT-004 | Numeric lớn, array, jsonb và timestamp | Giữ chính xác string numeric, array/JSON và ISO time | HTTP 200 | PASS |
| EVT-005 | Các cột nullable | 200; giữ null thay vì làm mất field | HTTP 200 | PASS |
| EVT-006 | Thứ tự danh sách | Tăng dần start_time rồi id | HTTP 200 | PASS |
| EVT-007 | Endpoint public kể cả Bearer sai | 200; không yêu cầu JWT | HTTP 200 | PASS |
| EVT-008 | Query lạ không trở thành filter ngầm | 200; vẫn trả đủ danh sách | HTTP 200 | PASS |
| EVT-009 | Details mặc định trả ghế | 200; chỉ ghế của event, đủ status và đúng fields | HTTP 200 | PASS |
| EVT-010 | type=SEAT_BASED | 200; cùng dữ liệu với không truyền type | HTTP 200, HTTP 200 | PASS |
| EVT-011 | type sai, chữ thường hoặc có khoảng trắng | 200; fallback danh sách ghế | HTTP 200, HTTP 200, HTTP 200, HTTP 200 | PASS |
| EVT-012 | type lặp hoặc object | 200; fallback ghế vì không đúng string ZONE_BASED | HTTP 200, HTTP 200 | PASS |
| EVT-013 | Event ZONE_BASED nhưng thiếu query type | 200; vẫn trả ghế theo contract | HTTP 200 | PASS |
| EVT-014 | Tổng hợp zone với nhiều seat status | available_count chỉ đếm AVAILABLE; count/price là string | HTTP 200 | PASS |
| EVT-015 | Zone đã hết vé và zone null | 200; zero available là string 0, giữ null zone | HTTP 200 | PASS |
| EVT-016 | Cùng zone_name nhưng khác giá | 200; hai nhóm riêng theo zone_name và price | HTTP 200 | PASS |
| EVT-017 | Request zone cho event SEAT_BASED | 200; query type quyết định cách tổng hợp | HTTP 200 | PASS |
| EVT-018 | Event không có ghế | 200 []; cả seat và zone | HTTP 200, HTTP 200 | PASS |
| EVT-019 | UUID hợp lệ nhưng event không tồn tại | 200 []; cả seat và zone | HTTP 200, HTTP 200 | PASS |
| EVT-020 | UUID chữ hoa và nil UUID | 200; UUID chữ hoa tìm đúng event, nil trả [] | HTTP 200, HTTP 200 | PASS |
| EVT-021 | UUID sai và chuỗi SQL injection | 400 VALIDATION_ERROR; bảng events còn nguyên | HTTP 400, HTTP 400, HTTP 400, HTTP 400 | PASS |
| EVT-022 | Bigint order_code và reserved_until | Giữ chính xác bigint dạng string và ISO time | HTTP 200 | PASS |
| EVT-023 | Thiếu hậu tố details | 404 NOT_FOUND | HTTP 404 | PASS |
| EVT-024 | Lỗi bảng events thật trong DB test | 500 generic; không lộ SQL/stack | HTTP 500 | PASS |
| EVT-025 | Lỗi bảng seats thật cho cả seat và zone | 500 generic ở cả hai nhánh | HTTP 500, HTTP 500 | PASS |
| EVT-026 | GET details là public | 200; không cần token, không ghi trạng thái ghế | HTTP 200 | PASS |
| EVT-027 | Lịch bán công khai và sự kiện cũ | Đọc đủ 3 trạng thái, sự kiện thiếu hạn đóng vẫn xem được và đóng bán | HTTP 200, HTTP 200, HTTP 200 | PASS |
| EVT-028 | Đúng thời điểm mở và đóng theo giờ PostgreSQL | Đúng giờ mở được bán, đúng giờ đóng và sau đó đã đóng | HTTP 200 | PASS |

## Chạy lại

- macOS/Linux/Git Bash: chạy [run.sh](run.sh).
- Windows: mở [run.cmd](run.cmd).

Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.

```bash
bash Backend/tests/events/run.sh
```

Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:

```bash
TEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:events
```

Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị PostgreSQL local từ Compose. [Mục lục kiểm thử](../README.md).
