# API local

Base URL: `http://127.0.0.1:3000`. Chạy Docker theo
[hướng dẫn startup](../../../infra/README.md) trước khi thử API.

## Endpoint đã triển khai

| Method | Path | Authentication | Chi tiết |
| --- | --- | --- | --- |
| `GET` | `/health` | Không | Kiểm tra HTTP server; không truy vấn lại DB ở mỗi request. |
| `POST` | `/api/auth/register` | Không | [Đăng ký tài khoản](auth.md#post-register), tạo user ngay, chưa xác minh OTP. |
| `POST` | `/api/auth/login` | Không | [Đăng nhập](auth.md#post-login), nhận JWT và thông tin user. |
| `GET` | `/api/events` | Không | [Danh sách sự kiện](events.md#get-apievents) và [trạng thái bán](events.md#lịch-bán-vé). |
| `GET` | `/api/events/:eventId/details` | Không | [Ghế hoặc zone](events.md#get-apieventseventiddetails). |
| `GET` | `/api/seats/my-active-session` | JWT | [Khôi phục phiên](booking.md). |
| `POST` | `/api/seats/reserve` | CUSTOMER | [Giữ ghế](booking.md). |
| `POST` | `/api/seats/confirm-partial-hold` | CUSTOMER | [Xác nhận phần còn lại](booking.md). |
| `POST` | `/api/seats/reserve-zone` | CUSTOMER | [Giữ vé theo khu](booking.md). |
| `POST` | `/api/seats/start-checkout` | CUSTOMER | [Tạo đơn và QR](booking.md). |
| `POST` | `/api/seats/release` | JWT | [Nhả ghế hoặc hủy theo mã](booking.md). |
| `GET` | `/api/orders/my-history` | JWT | [Lịch sử của tôi](booking.md). |
| `GET` | `/api/orders/:orderCode/payment` | JWT | [Chi tiết và QR](booking.md). |
| `GET` | `/api/orders/:orderCode/status` | JWT | [Đối soát](booking.md). |
| `GET` | `/api/orders/:orderCode/events` | JWT | [SSE trạng thái đơn](booking.md). |
| `POST` | `/api/orders/:orderCode/cancel` | JWT | [Hủy đơn](booking.md). |
| `GET` | `/api/payos-webhook` | Không | [Kiểm tra route](booking.md). |
| `POST` | `/api/payos-webhook` | Chữ ký payOS | [Xử lý giao dịch](../libraries/payos.md). |
| `GET` | `/api/admin/tickets` | ADMIN | [Vé và order](admin.md). |
| `GET` | `/api/admin/refunds` | ADMIN | [Danh sách hoàn tiền](admin.md). |
| `POST` | `/api/admin/orders/:orderCode/confirm-refund` | ADMIN | [Xác nhận đã hoàn tiền](admin.md). |
| `POST` | `/api/admin/orders/:orderCode/refund-bank-error` | ADMIN | [Báo sai tài khoản](admin.md). |
| `POST` | `/api/admin/events` | ADMIN | [Tạo sự kiện và inventory](admin.md). |
| `PUT` | `/api/admin/events/:eventId` | ADMIN | [Cập nhật sự kiện, lịch bán và giá vé](admin.md). |
| `DELETE` | `/api/admin/events/:eventId` | ADMIN | [Xóa sự kiện](admin.md). |

Profile, thông tin ngân hàng và verify/resend/cancel OTP chưa được triển khai.
Chưa tích hợp gửi email hoặc refresh token. Admin API được bảo vệ bằng Bearer JWT
và role ADMIN hiện tại trong DB.

## Response chung

Response JSON dùng helper chung với bốn field. Kết nối SSE thành công dùng `text/event-stream`.

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Thành công.",
  "data": null
}
```

`statusCode` khớp HTTP status. Thành công có thể trả object trong `data`; lỗi có
thể trả `data.code` và chi tiết validation trong `data.errors`. Ví dụ:

```json
{
  "success": false,
  "statusCode": 409,
  "message": "Email này đã được sử dụng.",
  "data": { "code": "EMAIL_ALREADY_EXISTS" }
}
```

## Thử trong Postman

1. Tạo request trong collection của dự án.
2. Chọn method và URL theo tài liệu endpoint.
3. Với request JSON, chọn **Body → raw → JSON**; Postman tạo header
   `Content-Type: application/json`.
4. Với register, chọn **No Auth** hoặc kế thừa collection đang dùng No Auth.
5. Điền body mẫu trong [auth.md](auth.md), lưu request và bấm Send khi muốn tạo user.

Register gửi thành công sẽ ghi dữ liệu vào DB local. Gửi lại cùng email nhận
`409`; quá 5 request/15 phút theo IP hoặc email nhận `429`. Dùng email khác khi
cần tạo tài khoản test khác; không lặp liên tục khi đang bị rate limit.

Nếu thay `API_PORT`, cập nhật cổng trong URL Postman/curl. Chạy các lệnh curl từ
terminal của máy; `127.0.0.1` trong một container khác không trỏ về backend.
