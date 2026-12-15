# Sell Ticket

Backend bán vé dùng Node.js/Express và PostgreSQL. Docker local chạy cả backend
với nodemon và database; đăng ký tài khoản hiện tạo user trực tiếp, chưa xác minh
email OTP. Các API khác sẽ được bổ sung theo tiến độ.

## Chạy nhanh lần đầu

Cài Git, cài và mở Docker Desktop, sau đó:

```bash
git clone https://github.com/minggquyt/sell-ticket-be.git sell-ticket
cd sell-ticket
docker compose -f Database/compose.yaml up -d --build
docker compose -f Database/compose.yaml ps
curl --fail http://127.0.0.1:3000/health
```

Đã clone rồi thì chạy các lệnh Docker từ thư mục gốc hiện có. Không cần cài Node.js
hoặc PostgreSQL trên máy, không cần tạo `.env` cho cấu hình Docker local mặc định.
Lần đầu Docker tạo 10 bảng và 4 enum; chưa có dữ liệu mẫu. Sửa file trong
`Backend/src/` sẽ tự restart server.

## Tài liệu cho team

| Nhu cầu | Tài liệu |
| --- | --- |
| Clone, startup, Docker, đổi cổng, dev/production và xử lý lỗi | [Bắt đầu chạy dự án](docs/getting-started.md) |
| Mở psql, xem bảng, SELECT/JOIN, chạy file SQL và giữ/reset DB | [Database qua terminal](docs/database.md) |
| Tra endpoint, request/response và mã lỗi | [Danh sách API](docs/api/README.md) |
| Đăng ký tài khoản và các test liên quan | [Authentication API](docs/api/auth.md) |
| Schema, enum, khởi tạo DB và hướng dẫn deploy sau này | [Database README](Database/README.md) |
| Kiến trúc backend, quy định branch/commit/PR | [Quy định .claude](Backend/.claude/CLAUDE.md) |

## Cấu trúc

```text
sell-ticket/
├── Backend/               # Source, Dockerfile và test Node.js
├── Database/              # compose.yaml, types.sql, schema.sql
├── docs/
│   ├── README.md          # Mục lục tài liệu
│   ├── getting-started.md
│   ├── database.md
│   └── api/
│       ├── README.md
│       └── auth.md
└── README.md
```

## Các lệnh hay dùng

Chạy tại thư mục gốc:

```bash
# Xem log backend (Ctrl+C chỉ thoát xem log)
docker compose -f Database/compose.yaml logs -f backend

# Mở psql để viết SQL; gõ \q để thoát
docker compose -f Database/compose.yaml exec postgres psql -U ticket_dev -d sell_ticket

# Chạy test backend
docker compose -f Database/compose.yaml exec backend npm test

# Dừng container, giữ dữ liệu DB
docker compose -f Database/compose.yaml down
```

Làm việc trên branch riêng, push branch và mở PR để review/merge vào `main`.
Không commit `.env`, `node_modules/` hoặc dữ liệu DB local.
