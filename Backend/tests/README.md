# Test REST API register

```text
tests/authen/register/
├── api.test.js   # HTTP thật + PostgreSQL riêng, không mock
├── result.md     # Bảng test case và tổng PASS/FAIL tự sinh
├── run.sh        # macOS/Linux/Git Bash
└── run.cmd       # Windows
```

Từ root, macOS/Linux chạy:

```bash
bash Backend/tests/authen/register/run.sh
```

Windows mở `Backend\tests\authen\register\run.cmd` hoặc chạy file đó trong CMD.
Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Script tự bật PostgreSQL,
cài dependencies theo lockfile và lấy cổng/tài khoản local từ Compose; không cần
nhập URL DB. Chỉ DB test ngẫu nhiên bị tạo/xóa, dữ liệu sell_ticket được giữ.

Xem [file test](authen/register/api.test.js) và [kết quả](authen/register/result.md).
Nếu chuẩn bị môi trường thất bại trước khi test chạy, report vẫn là kết quả cũ;
xem thời điểm trong result.md. Chạy lại sau khi đổi code để cập nhật kết quả.
