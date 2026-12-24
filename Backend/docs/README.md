# Tài liệu backend

| Nhu cầu | Tài liệu |
| --- | --- |
| Endpoint và quy ước response | [API](api/README.md) |
| Đăng ký trực tiếp chưa OTP | [Authentication](api/auth.md) |
| Quản trị vé, hoàn tiền và sự kiện | [Admin API](api/admin.md) |
| Danh sách sự kiện, ghế và zone | [Events API](api/events.md) |
| Giữ vé, checkout, đơn hàng và SSE | [Booking API](api/booking.md) |
| Cấu hình cổng và kiểm tra đơn treo | [payOS](libraries/payos.md) |
| Thư viện, file sử dụng và cách chỉnh cấu hình | [Libraries](libraries/README.md) |
| Test case và kết quả kiểm chứng API | [Kiểm thử backend](../tests/README.md) |
| Kiến trúc, naming, branch/commit/PR | [Quy định .claude](../.claude/CLAUDE.md) |
| Cách dùng response helper | [Response utility](../src/utils/README.md) |

Startup và cấu hình nhiều dịch vụ nằm trong [infra/README.md](../../infra/README.md).
Schema nằm trong [Database/README.md](../../Database/README.md); truy vấn terminal
nằm trong [hướng dẫn psql](../../Database/docs/queries.md).

Tài liệu endpoint mới đặt trong `Backend/docs/api/` theo nhóm chức năng và thêm
link vào mục lục API. Mỗi thư viện có một file trong `Backend/docs/libraries/`:
ghi vai trò, nơi sử dụng, cấu hình thực tế và cách thay đổi. Cập nhật tài liệu
cùng PR sửa code để nội dung khớp implementation.
