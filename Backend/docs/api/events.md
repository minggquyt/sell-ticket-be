# Events API

Base URL local: `http://127.0.0.1:3000/api/events`. Hai endpoint đều public,
không yêu cầu JWT. Dùng response helper chung: success, statusCode, message, data.

## GET /api/events

Không có body hoặc query được hỗ trợ. Trả tất cả sự kiện, sắp tăng dần theo
start_time rồi id; chưa có search/filter/pagination.

```bash
curl --fail http://127.0.0.1:3000/api/events
```

Ví dụ HTTP 200:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Lấy danh sách sự kiện thành công.",
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "title": "Concert 2026",
      "description": "Mô tả sự kiện",
      "location": "Hà Nội",
      "start_time": "2026-12-31T12:00:00.000Z",
      "event_type": "SEAT_BASED",
      "created_at": "2026-12-01T00:00:00.000Z",
      "thumbnails": [],
      "category": "Âm nhạc",
      "city": "Hà Nội",
      "time": "19:00",
      "min_price": "200000",
      "max_price": "500000",
      "image": null,
      "banner": null,
      "organizer": "ABC",
      "highlights": null,
      "rules": null
    }
  ]
}
```

category và city là tên qua LEFT JOIN categories/cities, không phải UUID. Event
không có category/city vẫn xuất hiện với field null. Các cột nullable khác được
giữ nguyên null; numeric như min_price/max_price trả dạng string khi có giá trị.
thumbnails giữ kiểu array và highlights/rules giữ JSON. Không có sự kiện trả 200
với data là mảng rỗng, không trả 404.

## GET /api/events/:eventId/details

eventId phải có định dạng UUID 8-4-4-4-12, không phân biệt hoa/thường. Query type
chỉ dùng khi nó là đúng string `ZONE_BASED`; mọi trường hợp khác trả ghế. Không
tự chọn theo event_type lưu trong DB.

| Query | Dữ liệu trả về |
| --- | --- |
| Không có type hoặc type=SEAT_BASED | Danh sách ghế. |
| type=ZONE_BASED | Tổng hợp zone. |
| Giá trị khác, chữ thường, có khoảng trắng, type lặp/object | Danh sách ghế. |

Không có body. Route bắt buộc có hậu tố `/details`; `/api/events/:eventId` chưa
được khai báo và trả 404.

```bash
# Thay UUID ví dụ bằng ID lấy từ GET /api/events
curl --fail http://127.0.0.1:3000/api/events/550e8400-e29b-41d4-a716-446655440000/details
curl --fail 'http://127.0.0.1:3000/api/events/550e8400-e29b-41d4-a716-446655440000/details?type=ZONE_BASED'
```

Ghế — HTTP 200:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Thành công.",
  "data": [
    {
      "id": "770e8400-e29b-41d4-a716-446655440010",
      "event_id": "550e8400-e29b-41d4-a716-446655440000",
      "seat_number": "A1",
      "zone_name": "STANDARD",
      "price": "200000",
      "status": "AVAILABLE",
      "reserved_by": null,
      "reserved_until": null,
      "current_order_code": null
    }
  ]
}
```

Ghế sắp theo zone_name, seat_number rồi id (zone null nằm cuối). price là string;
current_order_code là string bigint hoặc null, không chuyển thành Number để tránh
mất chính xác. Với vé chưa bán, `price` là giá đang bán. Giá riêng của phiên
`held_price` không được công khai. Người đang giữ xem giá đã chốt qua
[my-active-session](booking.md#get-seatsmy-active-session).

Zone — HTTP 200:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Thành công.",
  "data": [
    {
      "zone_name": "VIP",
      "price": "500000",
      "available_count": "25",
      "total_count": "50"
    }
  ]
}
```

Nhóm theo cặp zone_name và price. Cùng tên zone nhưng khác giá trả hai dòng riêng;
sắp theo zone_name rồi price, zone null nằm cuối. total_count đếm tất cả ghế trong
nhóm, available_count chỉ đếm status AVAILABLE. Giá và cả hai count là string,
kể cả available_count bằng "0". Các status RESERVED, PAYMENT_PROCESSING, SOLD và
null không được tính là available. Một nhóm có thể chỉ gồm vé đã bán ở giá cũ.
Nếu nhiều giá cùng tên vẫn tồn tại trên vé chưa bán, [reserve-zone](booking.md#post-seatsreserve-zone)
trả 409 `ZONE_PRICE_REQUIRED` để tránh cấp vé sai giá.

GET không tự giữ/nhả ghế hay đổi status theo reserved_until. Nếu UUID hợp lệ nhưng
event không có, hoặc event chưa có ghế/zone, trả 200 với data [].

## Lỗi và khác biệt so với bản demo

| HTTP | data.code | Trường hợp |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | eventId không đúng định dạng UUID; data.errors nêu field eventId. |
| 500 | INTERNAL_SERVER_ERROR | DB/lỗi ngoài dự kiến, không trả SQL hoặc stack trace. |

Bản demo cũ trả 500 và message lỗi PostgreSQL khi UUID sai. Bản hiện tại validate
ở DTO và dùng middleware lỗi chung theo quy định dự án.

## Code và kiểm chứng

- [Routes](../../src/routes/event.routes.js) → [controller](../../src/controllers/event.controller.js).
- [DTO](../../src/dto/event.dto.js) validate UUID và chọn field output.
- [Service](../../src/services/event.service.js) chọn nhánh seat/zone.
- [Repository](../../src/repositories/event.repository.js) chỉ query SQL có tham số.

Bốn file test nằm trong `Backend/tests/events/`: api.test.js, result.md, run.sh,
run.cmd. [File test](../../tests/events/api.test.js) dùng HTTP/DB thật và fixture
riêng; [bảng kết quả](../../tests/events/result.md) được sinh sau mỗi lần chạy.
EVT-024/025 cố ý làm bảng tạm không khả dụng trong DB test để kiểm tra lỗi 500;
log lỗi DB ở hai case đó là kết quả mong đợi, bảng được phục hồi rồi DB test được xóa.

```bash
# Từ root, macOS/Linux/Git Bash
bash Backend/tests/events/run.sh
```

Windows chạy `Backend\tests\events\run.cmd`. Không thêm fixture test vào DB local
sell_ticket; các bảng/SQL schema hiện tại không cần thay đổi.
