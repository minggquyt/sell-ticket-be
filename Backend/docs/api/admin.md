# 👑 Admin API

Base URL: `http://localhost:3000/api/admin`

Tất cả endpoint yêu cầu:

```http
Authorization: Bearer <admin-token>
```

- Thiếu/token invalid: HTTP `401` với `AUTH_REQUIRED`, `TOKEN_EXPIRED` hoặc `TOKEN_INVALID`.
- User không có role `ADMIN`: HTTP `403`, `data.code = FORBIDDEN`.
- Verify chữ ký HS256 và expiry bằng `JWT_SECRET`; không dùng `jwt.decode` để xác thực.
- Mỗi request lấy identity/role hiện tại trong DB: user đã xóa nhận 401; admin bị hạ quyền nhận 403 ngay cả khi JWT cũ còn hạn. JWT đăng nhập từ `/api/auth/login` dùng được trực tiếp.
- Response Admin và response lỗi có `Cache-Control: no-store`.
- Register luôn tạo CUSTOMER; không nhận role từ body. ADMIN phải được cấp quyền riêng bởi người quản lý DB, không có API tự nâng quyền.
- Endpoint có body JSON cần `Content-Type: application/json`.

---

## 1. Lấy toàn bộ vé/order cho trang admin

### Endpoint
```http
GET /api/admin/tickets
```

### Path / Query / Body
Không có.

### Response Success (200)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Thành công.",
  "data": [
    {
      "id": "tk_100000001",
      "orderCode": 100000001,
      "ticketCode": "#100000001",
      "eventId": "event-uuid",
      "eventTitle": "Concert 2026",
      "customerName": "Nguyen Van A",
      "customerEmail": "user@example.com",
      "seatNumber": "A1, A2",
      "ticketType": "Ghế: A1, A2",
      "purchaseDate": "23/11/2026 21:00:00",
      "price": 400000,
      "status": "paid",
      "orderStatus": "SUCCESS"
    }
  ]
}
```

Mỗi dòng gộp một order theo sự kiện, chỉ lấy order có order_items/seat/event liên quan. Ghế sắp theo seat_number, order mới nhất trước. Không phân trang.

Mapped `status`: `paid`, `cancelled`, `refund_pending`, `refunded`, `processing`.

### Response Error
`500` khi truy vấn/mapping thất bại, ngoài lỗi auth chung.

---

## 2. Lấy danh sách hoàn tiền

### Endpoint
```http
GET /api/admin/refunds
```

### Path / Query / Body
Không có.

### Response Success (200)
Chỉ lấy `REFUND_PENDING` và `REFUNDED`, pending trước rồi mới nhất trước. Order chưa có item vẫn xuất hiện với items rỗng; mỗi order nhiều event được tách theo event. Response là mảng cùng cấu trúc lịch sử order, có thêm:

- `refundBank`: ngân hàng hiện tại của khách hoặc `null`.
- `refundBankError`: lý do admin báo sai tài khoản hoặc `null`.
- `refundSnapshot`: snapshot hoàn tiền đã đóng băng hoặc `null`.
- `expiresAt` và `confirmUntil` cùng mốc với [lịch sử đặt vé](booking.md#thời-hạn-đặt-vé).
  Đơn mới có 60 giây xác nhận sau hạn QR. Đơn cũ chưa lưu thời gian xác nhận giữ 30 giây.
- `customerName`, `customerEmail` khi có.

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Thành công.",
  "data": [
    {
      "refundBank": {
        "bankBin": "970436",
        "bankShortName": "Vietcombank",
        "bankName": "Vietcombank",
        "bankLogo": null,
        "bankAccountNo": "1234567890",
        "bankAccountName": "NGUYEN VAN A"
      },
      "refundBankError": null,
      "refundSnapshot": null,
      "orderCode": 100000001,
      "totalAmount": "400000",
      "status": "REFUND_PENDING",
      "expiresAt": "2026-12-24T13:05:10.000Z",
      "confirmUntil": "2026-12-24T13:06:10.000Z",
      "phase": "FINAL",
      "items": []
    }
  ]
}
```

### Response Error
`500` khi truy vấn thất bại.

---

## 3. Xác nhận đã hoàn tiền

### Endpoint
```http
POST /api/admin/orders/:orderCode/confirm-refund
```

### Path Parameters
| Field | Type | Required |
|---|---|---:|
| `orderCode` | bigint | ✅ |

### Query Parameters
Không có.

### Request Body
| Field | Type | Required | Constraint |
|---|---|---:|---|
| `bankBin` | string | ✅ | DTO trim rồi cắt tối đa 6 ký tự |
| `bankAccountNo` | string | ✅ | Tối đa 25 ký tự |
| `bankAccountName` | string | ✅ | Tối đa 100 ký tự |
| `note` | string | ❌ | Tối đa 255 ký tự |

```json
{
  "bankBin": "970436",
  "bankAccountNo": "1234567890",
  "bankAccountName": "NGUYEN VAN A",
  "note": "Da chuyen khoan"
}
```

### Response Success (200)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Đã xác nhận hoàn tiền cho đơn #100000001 thành công.",
  "data": {
    "orderCode": 100000001,
    "status": "REFUNDED",
    "refundSnapshot": {
      "bankBin": "970436",
      "bankAccountNo": "1234567890",
      "bankAccountName": "NGUYEN VAN A"
    }
  }
}
```

### Response Error (400)
Thiếu bank fields; orderCode invalid; order không còn `REFUND_PENDING`; đang có `refund_bank_error`; hoặc thông tin không khớp dữ liệu ngân hàng hiện tại.

Bank fields phải là string, được trim rồi cắt như bảng. Note không gửi thành chuỗi rỗng; gửi sai kiểu nhận 400. So khớp chính xác 3 bank fields sau chuẩn hóa, có phân biệt hoa thường. Transaction khóa order và user để so dữ liệu hiện tại rồi cập nhật một lần; hai confirm đồng thời chỉ một request thành công. Endpoint ghi nhận admin đã chuyển tiền, không gọi cổng chuyển khoản.

Snapshot còn lưu bankShortName, bankName, amount (string), note, refundedBy (email/ID admin) và refundedAt. Snapshot giữ nguyên khi khách sửa bank sau đó; refundBank ở danh sách vẫn là bank hiện tại. Ghế và order_items không bị thay đổi bởi confirm-refund.

---

## 4. Báo sai thông tin ngân hàng hoàn tiền

### Endpoint
```http
POST /api/admin/orders/:orderCode/refund-bank-error
```

### Path Parameters
`orderCode`: bigint.

### Query Parameters
Không có.

### Request Body
| Field | Type | Required | Validation |
|---|---|---:|---|
| `reason` | string | ✅ | Trim rồi cắt còn tối đa 255 ký tự; kết quả phải dài tối thiểu 3 |

```json
{ "reason": "Tên chủ tài khoản không khớp" }
```

### Response Success (200)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Đã báo sai thông tin TK cho đơn #100000001.",
  "data": {
    "orderCode": 100000001,
    "refundBankError": "Tên chủ tài khoản không khớp"
  }
}
```

### Response Error (400)
Reason invalid, orderCode invalid hoặc không tìm thấy order `REFUND_PENDING`.

---

## 5. Tạo sự kiện

### Endpoint
```http
POST /api/admin/events
```

### Path / Query Parameters
Không có.

### Request Body chung
| Field | Type | Required | Description |
|---|---|---:|---|
| `title` | string | ✅ | Tên sự kiện |
| `description` | string | ❌ | Mô tả |
| `location` | string | ✅ | Địa điểm |
| `start_time` | ISO datetime | ❌ | Giờ diễn, mặc định thời điểm tạo |
| `sale_start_time` | ISO datetime hoặc null | ❌ | Mở bán từ mốc này. Bỏ qua hoặc gửi null để bán ngay nếu chưa đến giờ đóng |
| `sale_end_time` | ISO datetime | ✅ | Dừng giữ vé và tạo đơn mới ngay từ mốc này |
| `event_type` | enum | ✅ | `SEAT_BASED` hoặc `ZONE_BASED` |
| `category` | uuid | ❌ | FK `categories.id` |
| `city` | uuid | ❌ | FK `cities.id` |
| `time` | string | ❌ | Chuỗi hiển thị thời gian |
| `min_price`, `max_price` | number | ❌ | Giá hiển thị |
| `image`, `banner` | string | ❌ | URL/text |
| `organizer` | string | ❌ | Đơn vị tổ chức |
| `highlights`, `rules` | JSON | ❌ | Lưu jsonb |
| `thumbnails` | string[] | ❌ | Danh sách ảnh |

### Lịch bán vé

Gửi ISO 8601 có múi giờ, ví dụ `2026-12-31T18:30:00+07:00`. API trả giờ UTC.
Nếu có giờ mở thì giờ mở phải trước giờ đóng sau khi quy đổi múi giờ.
Giờ diễn `start_time` và chuỗi hiển thị `time` độc lập với lịch bán.
Backend tính [sale_status](events.md#lịch-bán-vé) theo giờ PostgreSQL. Client không tự đặt trạng thái.

Thiếu hạn đóng khi tạo, gửi hạn đóng bằng null hoặc sai định dạng thời gian
trả 400 `VALIDATION_ERROR`. Khoảng thời gian bằng nhau hoặc đảo ngược trả
400 `ADMIN_REQUEST_INVALID`. Không lưu sự kiện hay ghế dở dang.

### SEAT_BASED config
| Field | Required | Validation/behavior |
|---|---:|---|
| `seatConfig.totalSeats` | ✅ | > 0; dùng để suy ra `seatsPerRow` nếu field này thiếu |
| `seatConfig.price` | ✅ | Số nguyên VND không âm. Khi tạo ghế mới, 0 dùng giá mặc định 200000 |
| `seatConfig.rowsCount` | ❌ | Default 1 |
| `seatConfig.seatsPerRow` | ❌ | Default `ceil(totalSeats / rowsCount)` |

```json
{
  "title": "Concert 2026",
  "location": "Ha Noi",
  "start_time": "2026-12-31T12:00:00.000Z",
  "sale_start_time": "2026-12-01T08:00:00+07:00",
  "sale_end_time": "2026-12-31T18:30:00+07:00",
  "event_type": "SEAT_BASED",
  "seatConfig": { "totalSeats": 100, "rowsCount": 10, "seatsPerRow": 10, "price": 500000 }
}
```

Với `rowsCount` và `seatsPerRow` là số nguyên dương, số ghế thực tạo bằng `rowsCount × seatsPerRow`, không bị chặn ở `totalSeats`. Ví dụ `totalSeats=10`, `rowsCount=3`, không truyền `seatsPerRow` sẽ tạo 12 ghế. Tối đa 10000 cho từng số lượng và tổng số ghế. Giá ghế và khu phải là số nguyên VND không âm trong miền an toàn của JavaScript. Giá lẻ và chuỗi số trả 400 `VALIDATION_ERROR`.

### ZONE_BASED config
`zoneConfigs` là mảng bắt buộc, mỗi phần tử cần `zoneName`, `count > 0`, `price >= 0`. Khi tạo khu mới, `price=0` dùng giá mặc định `200000`. `count` phải là số nguyên dương, tổng số vé tối đa 10000. Tên khu được bỏ khoảng trắng hai đầu, cắt ở 100 ký tự và chuyển thành chữ hoa. Tên trống hoặc trùng sau chuẩn hóa trả 400.

```json
{
  "title": "Festival 2026",
  "location": "Ho Chi Minh City",
  "sale_end_time": "2026-12-31T20:00:00+07:00",
  "event_type": "ZONE_BASED",
  "zoneConfigs": [
    { "zoneName": "VIP", "count": 50, "price": 500000 },
    { "zoneName": "REGULAR", "count": 200, "price": 200000 }
  ]
}
```

### Response Success (200)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Tạo sự kiện và cấu hình ghế thành công!",
  "data": {
    "id": "event-uuid",
    "title": "Concert 2026",
    "description": null,
    "location": "Ha Noi",
    "start_time": "2026-12-31T12:00:00.000Z",
    "sale_start_time": "2026-12-01T01:00:00.000Z",
    "sale_end_time": "2026-12-31T11:30:00.000Z",
    "sale_status": "UPCOMING",
    "event_type": "SEAT_BASED",
    "created_at": "2026-11-23T14:00:00.000Z",
    "thumbnails": [],
    "category": null,
    "city": null,
    "time": null,
    "min_price": "0",
    "max_price": "0",
    "image": null,
    "banner": null,
    "organizer": null,
    "highlights": null,
    "rules": null
  }
}
```

### Response Error (400)
DTO validation hoặc lỗi ràng buộc DB (FK category/city, not-null, check, kiểu/số vượt miền). Lỗi hệ thống/DB bất ngờ trả 500 generic, không lộ SQL.

---

## 6. Cập nhật sự kiện

### Endpoint
```http
PUT /api/admin/events/:eventId
```

### Path Parameters
| Field | Type | Required |
|---|---|---:|
| `eventId` | uuid | ✅ |

### Query Parameters
Không có.

### Request Body
Body cần ít nhất một trường được hỗ trợ. Các trường sự kiện không gửi giữ nguyên giá trị, kể cả `event_type`. Chỉ gửi cấu hình tương ứng với loại sự kiện.

| Mục đích | Body mẫu | Kết quả |
| --- | --- | --- |
| Đổi tên | `{"title":"Concert updated"}` | Giữ toàn bộ ghế, ID, giá và phiên |
| Đổi hạn đóng | `{"sale_end_time":"2026-12-31T18:00:00+07:00"}` | Giữ giờ mở, rút ngắn phiên nếu cần |
| Bỏ giờ mở | `{"sale_start_time":null}` | Cho bán ngay nếu hạn đóng còn hiệu lực |
| Đổi giá tất cả ghế của SEAT_BASED | `{"seatConfig":{"price":100000}}` | Cập nhật tại chỗ, giữ mã ghế |
| Đổi giá riêng khu VIP của ZONE_BASED | `{"zoneConfigs":[{"zoneName":"vip","price":100000}]}` | Giữ các khu khác. Tên khu phải tồn tại |

Khi sửa một mốc, backend khóa sự kiện và kiểm tra với mốc còn lại trong DB.
Đổi lịch giữ nguyên ID ghế. Nếu hạn đóng mới đến sớm hơn, backend rút ngắn
`reserved_until`. Nếu đã đóng hoặc giờ mở bị dời về tương lai, backend nhả
vé `RESERVED` ngay trong transaction. Gia hạn bán không kéo dài phiên đã cấp
hoặc khôi phục phiên hết hạn. Đơn `PAYMENT_PROCESSING` vẫn theo hạn của đơn.
Sự kiện cũ thiếu hạn đóng cần bổ sung `sale_end_time` trước khi bán.

Giá cập nhật tại chỗ phải là số nguyên VND dương. Giá 0 trả 400 `ADMIN_REQUEST_INVALID` vì checkout yêu cầu giá dương. Admin sửa `seats.price` của vé `AVAILABLE`, `RESERVED` và `PAYMENT_PROCESSING`, giữ nguyên vé `SOLD`, giá của [phiên đang giữ](booking.md#giá-vé) và đơn cũ. Giá mới áp dụng ngay cho lần giữ tiếp theo. `min_price` và `max_price` là trường hiển thị riêng, gửi kèm nếu cần cập nhật.

**Chỉ gửi số lượng khi gửi cả sơ đồ.** Với ghế, gửi `totalSeats` và `price`, kèm số hàng và số ghế mỗi hàng nếu cần bố trí cụ thể. Với khu, gửi đầy đủ mọi khu cùng `count` và `price` của từng khu. Bỏ một khu trong danh sách có số lượng có nghĩa là bỏ khu đó khỏi sơ đồ. Sơ đồ không đổi giữ nguyên ID, kể cả khi đảo thứ tự khu. Đổi loại sự kiện luôn cần sơ đồ đầy đủ.

Ví dụ cập nhật sơ đồ SEAT_BASED

```json
{
  "title": "Concert updated",
  "event_type": "SEAT_BASED",
  "seatConfig": { "totalSeats": 100, "rowsCount": 10, "seatsPerRow": 10, "price": 500000 }
}
```

Khi thực sự thay sơ đồ, backend tạo ID mới. Nếu còn vé đang giữ, chờ thanh toán, đã bán hoặc từng gắn với `order_items`, backend trả 400 `ADMIN_REQUEST_INVALID` và hủy toàn bộ thay đổi.

### Response Success (200)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Cập nhật sự kiện thành công!",
  "data": {
    "id": "event-uuid",
    "title": "Concert updated",
    "sale_start_time": "2026-12-01T01:00:00.000Z",
    "sale_end_time": "2026-12-31T11:30:00.000Z",
    "sale_status": "ON_SALE",
    "event_type": "SEAT_BASED"
  }
}
```

Response `data` đầy đủ cùng `EventResponseDTO` như API tạo.

### Response Error (400)
Event không tồn tại, UUID/FK invalid hoặc lỗi ràng buộc DB. Lỗi DB bất ngờ trả 500 generic. Metadata và inventory nằm trong cùng transaction; lỗi ở bước tạo ghế rollback cả metadata và ghế cũ.

---

## 7. Xóa sự kiện

### Endpoint
```http
DELETE /api/admin/events/:eventId
```

### Path Parameters
`eventId`: uuid.

### Query / Body
Không có.

### Response Success (200)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Đã xóa sự kiện thành công.",
  "data": null
}
```

### Response Error (400)
UUID invalid, event không tồn tại hoặc lỗi ràng buộc FK/DB. Lỗi DB bất ngờ trả 500 generic. Schema được cung cấp không khai báo `ON DELETE CASCADE`, vì vậy event có seat/order liên quan có thể bị PostgreSQL từ chối xóa.

---

## Error Authorization dùng chung

```json
{
  "success": false,
  "statusCode": 403,
  "message": "Yêu cầu quyền Quản trị viên (Admin).",
  "data": { "code": "FORBIDDEN" }
}
```

## Validation và kiểu dữ liệu chung

- Body object, title/location là string không trống sau trim. Metadata string được trim; các field nullable có thể gửi null để xóa.
- start_time nếu gửi phải là ISO datetime hợp lệ có múi giờ (Z hoặc offset); không gửi lúc tạo dùng now. Timestamp response được serialize ISO.
- category/city chỉ nhận UUID hợp lệ hoặc null. FK không tồn tại trả 400, transaction không để dữ liệu dở dang.
- thumbnails nhận string[] hoặc null; highlights/rules nhận JSON kể cả array. Field không hỗ trợ bị bỏ qua.
- Giá hiển thị `min_price` và `max_price` nhận số hữu hạn từ 0 đến MAX_SAFE_INTEGER hoặc null. Mặc định khi tạo là 0. Checkout chỉ sử dụng giá đã giữ.
- Tạo/update thành công trả đủ EventResponseDTO; category/city ở response Admin là UUID. Public Events API JOIN tên category/city.
- orderCode path là chuỗi số nguyên dương chính tắc trong miền PostgreSQL bigint (1..9223372036854775807), không ép qua Number trước khi query. Response giữ number cho mã an toàn, trả string nếu lớn hơn Number.MAX_SAFE_INTEGER. Client nên dùng String(orderCode) cho URL/so sánh ID.
- totalAmount và refundSnapshot.amount là string để giữ chính xác tiền. Giá ticket/items là number khi round-trip giữ được các chữ số thập phân và trong miền an toàn; giá trị cần thêm độ chính xác trả string. Không gửi amount trong confirm: server lấy tiền từ order.
- Validation trả 400 VALIDATION_ERROR; lỗi nghiệp vụ/ràng buộc đã biết trả 400 ADMIN_REQUEST_INVALID. Lỗi hệ thống/DB không dự kiến trả 500 INTERNAL_SERVER_ERROR generic. JSON malformed 400, payload trên 16 KiB trả 413.
- Không thêm schema, seed ADMIN hoặc cấp quyền vào DB local tự động. Chưa có UI/API sửa bank hay xóa cờ refund_bank_error cho khách.

## Kiểm thử và source

- [Test API](../../tests/admin/api.test.js), [kết quả từng case](../../tests/admin/result.md).
- Từ root: `bash Backend/tests/admin/run.sh`; Windows mở [run.cmd](../../tests/admin/run.cmd).
- Chạy `npm run test:api:admin` trong Backend. Lệnh `npm test` chạy cả 5 bộ kiểm thử tuần tự.
- Suite tạo DB riêng, gửi HTTP thật, kiểm tra auth, cả 7 endpoint, hoàn tiền đồng thời, rollback, sơ đồ và giá vé. Không ghi fixture vào DB sell_ticket, không chuyển tiền thật.
- [Routes](../../src/routes/admin.routes.js), [middleware](../../src/middlewares/auth.middleware.js), [DTO](../../src/dto/admin.dto.js), [controller](../../src/controllers/admin.controller.js), [service](../../src/services/admin.service.js), [repository](../../src/repositories/admin.repository.js), [transaction](../../src/utils/transaction.util.js).

**Last Updated:** 2026-12-16

**Version:** Current backend contract
