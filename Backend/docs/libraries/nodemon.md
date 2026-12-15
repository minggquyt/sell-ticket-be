# nodemon

DevDependency tự restart Node khi source thay đổi. Nó không build image, cài
thư viện hoặc cập nhật schema DB.

## Dùng ở đâu

- [package.json](../../package.json): npm run dev chạy nodemon src/server.js.
- [Dockerfile](../../Dockerfile): stage development thêm các flag watch/polling/delay.
- [Compose](../../../infra/compose.yaml): chọn dev, mount source và tách node_modules.

## Docker development

Lệnh trong stage development tương đương:

```bash
npm run dev -- --watch src --legacy-watch --delay 1
```

| Flag | Vai trò |
| --- | --- |
| --watch src | Theo dõi source, không tự reload khi chỉ đổi .env. |
| --legacy-watch | Polling để nhận thay đổi qua Docker Desktop. |
| --delay 1 | Chờ 1 giây sau chuỗi thay đổi trước khi restart. |

Compose mount thư mục cha Backend/ vào /app để src mới vẫn hiện khi Git thay thế
thư mục. /app/node_modules là volume riêng từ image. Nếu code lỗi, nodemon đợi
sửa file rồi chạy lại; việc process nodemon còn sống không đảm bảo HTTP hoạt động.

## Xem log và cập nhật

Sửa Backend/src/ và lưu để reload. Từ root:

```bash
docker compose -f infra/compose.yaml logs -f backend
```

Đổi dependencies hoặc Dockerfile cần rebuild và cập nhật module volume:

```bash
docker compose -f infra/compose.yaml up -d --build --renew-anon-volumes backend
```

npm run dev trực tiếp trên máy không tự nhận flag riêng từ Dockerfile.
Production không cài/chạy nodemon, dùng node src/server.js.
Tài liệu chính thức: [nodemon](https://github.com/remy/nodemon).
