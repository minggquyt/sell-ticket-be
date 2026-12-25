# Sell Ticket

Backend bán vé dùng Node.js/Express và PostgreSQL. Docker local chạy cả backend
với nodemon và database; đăng ký tài khoản hiện tạo user trực tiếp, chưa xác minh
email OTP. Login đã có JWT; Admin API đã có quản trị vé, hoàn tiền và sự kiện; profile và các API khác sẽ được bổ sung theo tiến độ.

## Chạy nhanh lần đầu

DB cũ cần chạy các migration còn thiếu theo thứ tự
[001 giá giữ](Database/README.md#nâng-cấp-giá-giữ) và [002 lịch bán](Database/README.md#nâng-cấp-lịch-bán).
**Sự kiện chưa có `sale_end_time` sẽ đóng bán** cho tới khi Admin bổ sung hạn.

Cài Git, cài và mở Docker Desktop, sau đó:

```bash
git clone https://github.com/minggquyt/sell-ticket-be.git sell-ticket
cd sell-ticket
docker compose -f infra/compose.yaml up -d --build
docker compose -f infra/compose.yaml ps
curl --fail http://127.0.0.1:3000/health
```

Đã clone rồi thì chạy các lệnh Docker từ thư mục gốc hiện có. Không cần cài Node.js
hoặc PostgreSQL trên máy, không cần tạo `.env` cho cấu hình Docker local mặc định.
Lần đầu Docker tạo 10 bảng và 4 enum. Để thử giao diện, làm theo
[hướng dẫn nạp dữ liệu mẫu và đăng nhập cho FE](Database/README.md#dữ-liệu-mẫu-cho-fe).
Sửa file trong `Backend/src/` sẽ tự restart server.

## Tài liệu cho team

| Nhu cầu | Tài liệu |
| --- | --- |
| Clone, startup, Docker, đổi cổng, dev/production và xử lý lỗi | [Bắt đầu chạy dự án](infra/README.md) |
| Mở psql, xem bảng, SELECT/JOIN, chạy file SQL và giữ/reset DB | [Database qua terminal](Database/docs/queries.md) |
| Tra endpoint, request/response và mã lỗi | [Danh sách API](Backend/docs/api/README.md) |
| Đăng ký tài khoản và các test liên quan | [Authentication API](Backend/docs/api/auth.md) |
| Danh sách sự kiện, ghế và zone | [Events API](Backend/docs/api/events.md) |
| Giữ vé, đơn hàng, thanh toán và SSE | [Booking API](Backend/docs/api/booking.md) |
| Khóa, webhook và đối soát | [Cấu hình payOS](Backend/docs/libraries/payos.md) |
| Thư viện backend, nơi sử dụng và cấu hình | [Libraries](Backend/docs/libraries/README.md) |
| Schema, enum, khởi tạo DB và hướng dẫn deploy sau này | [Database README](Database/README.md) |
| Kiến trúc backend, quy định branch/commit/PR | [Quy định .claude](Backend/.claude/CLAUDE.md) |

## Cấu trúc

```text
sell-ticket/
├── Backend/
│   ├── src/
│   ├── Dockerfile
│   └── docs/
│       ├── README.md
│       ├── api/           # Contract endpoint
│       └── libraries/     # Một file cho mỗi thư viện
├── Database/
│   ├── types.sql
│   ├── schema.sql
│   ├── seed.sql          # Dữ liệu mẫu local, chạy thủ công
│   ├── README.md
│   └── docs/queries.md    # psql và SELECT/JOIN
├── migrations/           # Nâng cấp DB có sẵn
├── infra/
│   ├── compose.yaml       # Chạy backend + PostgreSQL
│   └── README.md          # Startup, Docker và deploy
└── README.md
```

## Các lệnh hay dùng

Chạy tại thư mục gốc:

```bash
# Xem log backend (Ctrl+C chỉ thoát xem log)
docker compose -f infra/compose.yaml logs -f backend

# Mở psql để viết SQL; gõ \q để thoát
docker compose -f infra/compose.yaml exec postgres psql -U ticket_dev -d sell_ticket

# Chạy test REST API (cần Node.js 24+ trên máy)
bash Backend/tests/authen/register/run.sh

# Dừng container, giữ dữ liệu DB
docker compose -f infra/compose.yaml down
```

Làm việc trên branch riêng, push branch và mở PR để review/merge vào `main`.
Không commit `.env`, `node_modules/` hoặc dữ liệu DB local.

Quản trị backend: [Admin API](Backend/docs/api/admin.md),
[test cases và kết quả](Backend/tests/admin/result.md).
