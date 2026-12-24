# Kết quả kiểm thử API đăng ký

**27/27 PASS** · 0 FAIL · 0 NOT RUN.

- Thời điểm: 2026-12-24 22:55:16 (Asia/Ho_Chi_Minh).
- Runtime: v24.20.0; PostgreSQL local qua pg; setup: PASS; cleanup: PASS.
- Commit nền: a2a455023065f70da17fe9e04e40de3fea7fa422; source SHA-256: ffd8339ca059669c3e9bd8cc87069325ce09d9a593724ff0963bb644d47fec6b.
- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.

## Phạm vi và cách tính

Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case dùng app mới để tách bucket rate limit; riêng case quota gửi nhiều request trên cùng app. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.

Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Case REG-025 bật trust proxy loopback riêng trong test harness để giả lập nhiều IP; cấu hình ứng dụng thật không đổi. Phạm vi là register; login có bộ test riêng, chưa kiểm chứng email OTP/Postal.

## Test cases

| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |
| --- | --- | --- | --- | --- |
| REG-001 | Đăng ký hợp lệ, kiểm tra user và password trong DB | 201; public DTO; hash scrypt đúng password | HTTP 201 | PASS |
| REG-002 | Không gửi fullName | 201; tên mặc định từ phần trước @ | HTTP 201 | PASS |
| REG-003 | Trim email/phone và chuẩn hóa email chữ thường | 201; email/phone được chuẩn hóa | HTTP 201 | PASS |
| REG-004 | Client gửi role ADMIN | 201; role vẫn CUSTOMER | HTTP 201 | PASS |
| REG-005 | Đăng ký lại email khác hoa/thường | 201 rồi 409 EMAIL_ALREADY_EXISTS | HTTP 201, HTTP 409 | PASS |
| REG-006 | Hai request cùng email gửi đồng thời | Một 201, một 409; DB chỉ có 1 user | HTTP 201, HTTP 409 | PASS |
| REG-007 | Thiếu email | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-008 | Thiếu password | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-009 | Thiếu phone | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-010 | Email sai định dạng | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-011 | Password dưới 6 ký tự | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-012 | Password là số JSON | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-013 | Password chỉ có 5 ký tự Unicode | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-014 | Password vượt 1024 byte | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-015 | Phone dùng tiền tố +84 | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-016 | Phone là số JSON | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-017 | fullName là object | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-018 | fullName vượt 255 ký tự | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-019 | Body là null | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-020 | Body là array | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-021 | fullName chứa NUL | 400 VALIDATION_ERROR; không tạo user | HTTP 400 | PASS |
| REG-022 | JSON bị lỗi cú pháp | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| REG-023 | Request body vượt 16 KiB | 413 PAYLOAD_TOO_LARGE | HTTP 413 | PASS |
| REG-024 | Một IP gửi request thứ 6 dù email thay đổi | 5 lần 400; lần 6 trả 429 + Retry-After | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 429 | PASS |
| REG-025 | Cùng email từ nhiều IP qua proxy test | 5 lần 400; lần 6 trả 429 + Retry-After | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 429 | PASS |
| REG-026 | Đăng ký trực tiếp không ghi dữ liệu OTP | 201; hai bảng registration/OTP không đổi | HTTP 201 | PASS |
| REG-027 | Tên chứa dấu nháy và chuỗi giống SQL | 201; lưu nguyên tên; bảng users vẫn tồn tại | HTTP 201 | PASS |

## Chạy lại

- macOS/Linux/Git Bash: chạy [run.sh](run.sh).
- Windows: mở [run.cmd](run.cmd).

Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.

```bash
bash Backend/tests/authen/register/run.sh
```

Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:

```bash
TEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:register
```

Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị PostgreSQL local từ Compose. [Mục lục kiểm thử](../../README.md).
