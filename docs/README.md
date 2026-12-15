# Tài liệu Sell Ticket

Mới tham gia dự án thì đọc [Bắt đầu chạy dự án](getting-started.md) trước, sau đó
dùng [Database qua terminal](database.md) để xem dữ liệu và [Danh sách API](api/README.md)
để thử các endpoint bằng Postman hoặc curl.

| Tài liệu | Nội dung |
| --- | --- |
| [Getting started](getting-started.md) | Clone lần đầu, Docker, nodemon, cấu hình môi trường, lỗi thường gặp và quy trình Git. |
| [Database](database.md) | Kết nối PostgreSQL, lệnh psql, SELECT, JOIN, chạy SQL từ terminal/file và quản lý dữ liệu local. |
| [API](api/README.md) | Mục lục API và quy ước request/response. |
| [Authentication](api/auth.md) | Đăng ký trực tiếp chưa OTP, validation, mã lỗi và kiểm thử. |
| [Schema và hạ tầng DB](../Database/README.md) | Các enum/bảng, init SQL và hướng dẫn Heroku sau này. |
| [Quy định backend](../Backend/.claude/CLAUDE.md) | Tầng xử lý, naming, response helper và workflow branch/commit/PR. |

Tài liệu endpoint mới đặt trong `docs/api/` theo nhóm chức năng và thêm link vào
`docs/api/README.md`. Ghi rõ phương thức/path, trạng thái đã triển khai, body,
validation, response thành công/lỗi, authentication và ví dụ gọi thử. Cập nhật
tài liệu cùng PR thay đổi API để contract khớp với code.
