# Kết quả kiểm thử API đăng nhập

**31/31 PASS** · 0 FAIL · 0 NOT RUN.

- Thời điểm: 2026-12-16 14:55:08 (Asia/Ho_Chi_Minh).
- Runtime: v26.14.0; PostgreSQL local qua pg; setup: PASS; cleanup: PASS.
- Commit nền: 775b3620243ad7504e69b9e48c8d4e7f3b48bf88; source SHA-256: da5a2ab05ff62c5d31007885b9ad6cbee4bca31bc6c56d423cffc30c7db996dc.
- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.

## Phạm vi và cách tính

Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case dùng app mới để tách bucket rate limit; riêng case quota gửi nhiều request trên cùng app. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.

Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Case LOG-026 bật trust proxy loopback riêng trong test harness để giả lập nhiều IP; cấu hình ứng dụng thật không đổi. User fixture được tạo qua API register thật. Phạm vi là login; chưa kiểm chứng profile, refresh token, middleware bảo vệ API hoặc email OTP.

## Test cases

| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |
| --- | --- | --- | --- | --- |
| LOG-001 | Đăng ký rồi đăng nhập hợp lệ | 200; JWT HS256 hợp lệ 7 ngày; user public; serverTime ISO | HTTP 200 | PASS |
| LOG-002 | Email có khoảng trắng và khác hoa/thường | 200; đúng user trong DB | HTTP 200 | PASS |
| LOG-003 | Sai mật khẩu | 400 INVALID_CREDENTIALS; không trả token | HTTP 400 | PASS |
| LOG-004 | Email không tồn tại | 400; cùng code/message với sai mật khẩu | HTTP 400 | PASS |
| LOG-005 | Bỏ khoảng trắng đầu/cuối của password đã đăng ký | 400; password không bị tự trim | HTTP 400 | PASS |
| LOG-006 | Client tự gửi role, id và expiresIn | 200; claims/user lấy từ DB, TTL từ cấu hình server | HTTP 200 | PASS |
| LOG-007 | Role ADMIN thực sự trong DB | 200; token và user trả ADMIN | HTTP 200 | PASS |
| LOG-008 | Password khác hoa/thường | 400; password so khớp chính xác | HTTP 400 | PASS |
| LOG-009 | Thiếu email | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-010 | Thiếu password | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-011 | Email sai định dạng | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-012 | Password là số JSON | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-013 | Password rỗng | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-014 | Password vượt 1024 byte | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-015 | Email là array | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-016 | Body là null | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-017 | Body là array | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-018 | Không gửi field nào | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-019 | JSON bị lỗi cú pháp | 400 VALIDATION_ERROR | HTTP 400 | PASS |
| LOG-020 | Body vượt 16 KiB | 413 PAYLOAD_TOO_LARGE | HTTP 413 | PASS |
| LOG-021 | Thiếu JWT_SECRET | 500 generic; không phát hành token | HTTP 500 | PASS |
| LOG-022 | JWT_SECRET quá ngắn | 500 generic; không dùng key yếu/fallback | HTTP 500 | PASS |
| LOG-023 | JWT_EXPIRES_IN sai định dạng | 500 generic; không phát hành token | HTTP 500 | PASS |
| LOG-024 | TTL cấu hình 5m và số giây 3600 | 200; exp-iat lần lượt 300 và 3600 | HTTP 200, HTTP 200 | PASS |
| LOG-025 | Một IP vượt 10 request | 10 lần 400; lần 11 trả 429 + Retry-After | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 429 | PASS |
| LOG-026 | Cùng email từ nhiều IP qua proxy test | 10 lần 400; lần 11 trả 429 + Retry-After | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 429 | PASS |
| LOG-027 | Hash cũ/hỏng không được hỗ trợ | 400 INVALID_CREDENTIALS; không crash | HTTP 400 | PASS |
| LOG-028 | Hash DB chứa scrypt cost vượt profile cho phép | 400; không thực thi cost tùy ý từ hash | HTTP 400 | PASS |
| LOG-029 | Production dùng secret gắn nhãn local | 500; từ chối phát hành token | HTTP 500 | PASS |
| LOG-030 | Quota login và register độc lập | Login vượt quota vẫn register được; login tiếp vẫn 429 | HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 400, HTTP 201, HTTP 429 | PASS |
| LOG-031 | Login không sửa password hoặc tạo registration/OTP | 200; password và số bản ghi OTP giữ nguyên | HTTP 200 | PASS |

## Chạy lại

- macOS/Linux/Git Bash: chạy [run.sh](run.sh).
- Windows: mở [run.cmd](run.cmd).

Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.

```bash
bash Backend/tests/authen/login/run.sh
```

Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:

```bash
TEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:login
```

Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị DB local từ Compose. [Mục lục kiểm thử](../../README.md).
