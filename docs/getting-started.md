# Khởi động dự án và làm việc với Docker

Chạy Node.js backend và PostgreSQL bằng Docker để cả team có cùng môi trường.
Chế độ dev dùng nodemon: sửa code trên máy sẽ tự khởi động lại server trong container.

## Clone dự án lần đầu

Cài Git và mở Docker Desktop trước. Dùng terminal Bash/zsh (macOS/Linux hoặc Git
Bash trên Windows) cho các ví dụ nhiều dòng trong tài liệu. Trên PowerShell,
`curl.exe` gọi curl thật và có thể viết lệnh curl trên một dòng.

```bash
git clone https://github.com/minggquyt/sell-ticket-be.git sell-ticket
cd sell-ticket
```

Đã clone rồi thì mở terminal tại thư mục có `Backend/`, `Database/` và `docs/`;
không clone thêm lần nữa. Các lệnh Docker trong tài liệu đều chạy tại thư mục gốc
này, không chạy từ `Backend/` hoặc `docs/`.

## 1. Cấu trúc dự án

```text
sell-ticket/
├── Backend/
│   ├── src/                 # Source code Node.js / Express
│   ├── Dockerfile           # Hai stage: development và production
│   ├── .dockerignore        # Loại .env, node_modules… khỏi build context
│   ├── .env.example         # Cấu hình mẫu khi chạy Node trực tiếp
│   ├── package.json
│   └── package-lock.json
├── Database/
│   ├── compose.yaml         # Khởi chạy PostgreSQL + backend local
│   ├── types.sql            # Bốn enum nghiệp vụ
│   ├── schema.sql           # Tạo 10 bảng, khóa ngoại và sequence
│   └── README.md            # Chi tiết DB và hướng dẫn Heroku
├── docs/
│   ├── getting-started.md   # Clone, startup, Docker, troubleshooting
│   ├── database.md          # psql và truy vấn SQL local
│   └── api/                # Tài liệu các nhóm API
│       ├── README.md
│       └── auth.md
└── README.md
```

Hiện chưa có thư mục frontend, migration nâng cấp hoặc seed. Khi tạo volume lần
đầu, PostgreSQL tự chạy `types.sql` rồi `schema.sql` để tạo 10 bảng, chưa có dữ
liệu mẫu. Backend có `GET /health` và `POST /api/auth/register` để đăng ký trực tiếp,
chưa dùng email OTP. Xem [tài liệu API đăng ký](api/auth.md).

## 2. Chuẩn bị

- Cài và mở Docker Desktop, dùng Linux containers và Docker Compose v2.
- Lấy đủ `Backend/` và `Database/`, giữ cấu trúc hai thư mục ngang hàng.
- Mở terminal tại thư mục `sell-ticket/`. Các lệnh Docker bên dưới chạy từ đây.

Kiểm tra Docker đã sẵn sàng:

```bash
docker version
docker compose version
```

Chạy toàn bộ bằng Docker thì không cần cài Node.js, npm hoặc PostgreSQL trên máy,
không cần tạo `Backend/.env` và không cần chạy `npm install` trên máy.
Compose truyền cấu hình local trực tiếp vào container.

## 3. Khởi động và kiểm tra lần đầu

```bash
docker compose -f Database/compose.yaml up -d --build
docker compose -f Database/compose.yaml ps
docker compose -f Database/compose.yaml logs -f backend
```

Lần đầu Docker tải image và cài dependencies nên có thể mất vài phút. Backend đợi
PostgreSQL healthy, sau đó kiểm tra kết nối DB trước khi mở cổng HTTP.
Log khởi động thành công có `Database connected successfully` và
`Server is running on port 3000`.

Nhấn `Ctrl+C` để thoát chế độ xem log; container vẫn tiếp tục chạy.

Mở [API health check](http://127.0.0.1:3000/health) hoặc gọi:

```bash
curl --fail http://127.0.0.1:3000/health
```

Kết quả mong đợi:

```json
{"success":true,"statusCode":200,"message":"Server is running","data":null}
```

Endpoint này xác nhận HTTP server phản hồi. DB được kiểm tra lúc khởi động;
`/health` hiện chưa truy vấn lại DB ở mỗi request.

## 4. Làm việc hằng ngày với nodemon

```bash
# Khởi động lại môi trường đã build
docker compose -f Database/compose.yaml up -d

# Theo dõi log và các lần nodemon restart
docker compose -f Database/compose.yaml logs -f backend
```

Sửa file trong `Backend/src/` và lưu. Thư mục cha `Backend/` được bind mount vào
`/app` ở chế độ chỉ đọc từ container. Nhờ mount thư mục cha, container vẫn thấy
`src/` mới khi Git checkout thay thế thư mục này. Nodemon theo dõi `src/` và tự restart server.
Không cần build lại khi sửa source. Nodemon dùng `--legacy-watch` (polling)
để nhận thay đổi file qua Docker Desktop, đợi 1 giây sau chuỗi thay đổi để tránh
restart liên tục trong lúc lưu nhiều file hoặc checkout branch.

Khi thay đổi `package.json`, cập nhật cả `package-lock.json` rồi build lại.
Đổi Dockerfile cũng cần build lại:

```bash
docker compose -f Database/compose.yaml up -d --build --renew-anon-volumes backend
```

Dependencies nằm trong volume riêng tại `/app/node_modules`, được khởi tạo từ
image, không lấy từ `Backend/node_modules` trên máy. `--renew-anon-volumes` thay
volume dependencies khi build lại; không xóa named volume dữ liệu PostgreSQL.
Compose mount cả `Backend/`, còn nodemon chỉ theo dõi `src/`.
Nếu có `Backend/.env`, dotenv có thể đọc file đó trong dev; biến đã đặt trong
Compose (như `NODE_ENV`, `DATABASE_URL`, `DATABASE_SSL`) được ưu tiên. Sửa `.env`
cần restart backend. File `.env` vẫn bị loại khỏi image production.
Nếu sửa biến môi trường trong `compose.yaml`, chạy lại `up -d` để áp dụng.

## 5. Truy vấn và quản lý database

Xem [hướng dẫn PostgreSQL qua terminal](database.md): mở psql, xem bảng/cột,
SELECT, lọc, JOIN, phân trang, chạy SQL một lần hoặc từ file, và vòng đời dữ liệu.
Mỗi thành viên có DB riêng trên máy; schema được Docker khởi tạo khi volume mới.

## 6. Dừng môi trường local

```bash
# Dừng và xóa container/network, giữ dữ liệu DB
docker compose -f Database/compose.yaml down
```

Dùng `up -d` để chạy lại. Không dùng `down -v` khi cần giữ dữ liệu;
xem [phần reset DB](database.md#reset-db-local) nếu chủ đích muốn tạo lại DB.

Trong `compose.yaml`, `services.postgres` dùng image PostgreSQL 17 và volume dữ
liệu; `services.backend` build từ `Backend/Dockerfile`. `depends_on` đợi health
check của DB trước khi chạy backend. Các cổng chỉ publish trên `127.0.0.1` của máy.

### Chọn development hoặc production

| Cấu hình | Development local | Production |
| --- | --- | --- |
| `backend.build.target` | `development` | `production` |
| `backend.environment.NODE_ENV` | `development` | `production` |
| `backend.volumes` | Mount `Backend/` và volume node_modules như hiện tại | Bỏ toàn bộ block volumes của backend để dùng code/dependencies trong image |
| Lệnh khởi động | nodemon qua `npm run dev` | `node src/server.js` |

Hai giá trị `target` và `NODE_ENV` trong Compose được đặt trực tiếp. Chỉ sửa
`Backend/.env` không chuyển được chế độ Docker, và `NODE_ENV` không tự đổi lệnh
khởi động. Sau khi sửa Compose, chạy lại `up -d --build --renew-anon-volumes backend`.
Cách test image production riêng mà không sửa cấu hình dev nằm ở mục 9.

## 7. Khi gặp lỗi

| Hiện tượng | Cách kiểm tra / xử lý |
| --- | --- |
| `Cannot connect to the Docker daemon` | Mở Docker Desktop, chờ engine sẵn sàng rồi chạy lại. |
| Cổng `3000` hoặc `5432` bị chiếm | Đổi cổng trên máy bằng `API_PORT` / `DB_PORT` như bên dưới. |
| Backend không khởi động | Xem `logs backend` và `logs postgres`; server cần kết nối DB thành công trước khi mở cổng. |
| DB báo lỗi SSL khi chạy Node trực tiếp | Đặt `DATABASE_SSL=false` cho PostgreSQL local. |
| Sửa source nhưng không restart | Kiểm tra đang sửa trong `Backend/src/` và đã build lại sau khi cập nhật cấu hình Docker dev. |
| `Cannot find module '/app/src/server.js'` dù file có trên máy | Nếu container còn dùng mount `src/` cũ, chạy `docker compose -f Database/compose.yaml up -d --build --force-recreate --renew-anon-volumes backend` để áp dụng mount thư mục cha. |
| Module mới không được tìm thấy | Cập nhật lockfile và build lại backend. |
| `/` trả về 404 | Hiện endpoint kiểm tra là `/health`. |
| `localhost` trả kết quả từ ứng dụng khác | Dùng `127.0.0.1`; Compose hiện publish cổng trên IPv4 loopback. |

Ví dụ đổi cổng trên macOS/Linux:

```bash
API_PORT=3001 DB_PORT=5433 docker compose -f Database/compose.yaml up -d
```

Khi đó gọi API tại `http://127.0.0.1:3001/health`, công cụ DB trên máy kết nối cổng
`5433`. Kết nối giữa các container vẫn dùng `postgres:5432`. Tiếp tục dùng các giá
trị cổng này trong các lần chạy `up` sau nếu muốn giữ cấu hình.

## 8. Tùy chọn: chạy Node trực tiếp, chỉ dùng DB Docker

Cách này cần Node.js và npm trên máy; nên dùng Node.js 24 để khớp Dockerfile.
Dừng backend Docker trước để tránh trùng cổng:

```bash
docker compose -f Database/compose.yaml stop backend
docker compose -f Database/compose.yaml up -d postgres
cd Backend
```

Tạo `.env` từ `.env.example` nếu chưa có, rồi cấu hình kết nối local:

```dotenv
PORT=3000
NODE_ENV=development
DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/sell_ticket
DATABASE_SSL=false
```

Giữ các biến khác trong file theo nhu cầu của backend. Nếu đã đổi `DB_PORT`,
sửa port trong URL cho khớp. Không commit `.env` chứa thông tin riêng.

```bash
npm ci
npm run dev
```

Nhấn `Ctrl+C` để dừng Node trước khi quay lại chạy backend bằng Compose.

## 9. Test image production ở local trước khi deploy

Dev dùng stage `development` và nodemon. Build mặc định chọn stage cuối
`production`, chỉ cài dependencies production và chạy `node src/server.js`.

Chạy từ `sell-ticket/` với DB Compose đang hoạt động:

```bash
docker compose -f Database/compose.yaml up -d postgres
docker build -t sell-ticket-backend:local ./Backend
docker run --rm --name sell-ticket-backend-production \
  --network sell-ticket-local_default \
  -p 127.0.0.1:3002:3000 \
  -e PORT=3000 \
  -e DATABASE_URL=postgresql://ticket_dev:ticket_local@postgres:5432/sell_ticket \
  -e DATABASE_SSL=false \
  sell-ticket-backend:local
```

Mở terminal khác để test:

```bash
curl --fail http://127.0.0.1:3002/health
```

Container production không mount source và không tự reload. Nhấn `Ctrl+C` ở
terminal chạy container để dừng và xóa container test; dữ liệu DB vẫn được giữ.

## 10. Chia sẻ cho team và deploy sau này

Git repo đặt tại `sell-ticket/`, quản lý cả `Backend/`, `Database/` và README này.
Commit Dockerfile, Compose và `package-lock.json` để team dùng cùng cấu hình.
Các file `.env` và thư mục `node_modules/` được bỏ qua; `.env.example` được commit
để làm mẫu. Chạy các lệnh Git từ thư mục gốc:

Tạo branch riêng từ `main` mới nhất; branch và commit dùng tiếng Anh. Push branch,
mở Pull Request, review rồi mới merge vào `main`, theo
[quy định .claude](../Backend/.claude/CLAUDE.md).

```bash
git switch main
git pull --ff-only origin main
git switch -c feature/your-feature
# Sau khi sửa code và kiểm tra
git add .
git commit -m "Add feature description" -m "- Describe what changed and why"
git push -u origin feature/your-feature
```

Mở PR từ branch vừa push về `main`. Sau khi PR được merge, quay lại `main` và
`git pull --ff-only origin main`. Không push thẳng vào `main`.

Compose này dành cho local. Khi deploy Heroku, sử dụng image production của
backend và PostgreSQL cloud qua `DATABASE_URL`. Server đã đọc biến `PORT` và
lắng nghe trên `0.0.0.0`. Không dùng Docker volume local làm DB trên dyno.

Xem [hướng dẫn deploy trong ../Database/README.md](../Database/README.md#deploy-backend-lên-heroku-sau-này)
và [tài liệu Heroku Container Registry](https://devcenter.heroku.com/articles/container-registry-and-runtime).

Backend có bộ test DTO, service và HTTP, chạy bằng `npm test` từ `Backend/` hoặc
`docker compose -f Database/compose.yaml exec backend npm test` từ root. Test tích hợp
PostgreSQL cần `TEST_DATABASE_URL` trỏ tới DB riêng; xem [hướng dẫn test auth](api/auth.md#kiến-trúc-và-test).
