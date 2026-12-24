# pg (node-postgres)

pg kết nối Node.js với PostgreSQL. Pool và helper query dùng chung để repository
không tự tạo kết nối cho mỗi request.

## Dùng ở đâu

- [database.js](../../src/config/database.js): Pool, testConnection và query.
- [auth.repository.js](../../src/repositories/auth.repository.js): query/insert user.
- [event.repository.js](../../src/repositories/event.repository.js): LEFT JOIN category/city, query ghế và tổng hợp zone.
- [auth.service.js](../../src/services/auth.service.js): xử lý kết quả và nghiệp vụ.

## Cấu hình hiện tại

| Biến | Tác dụng |
| --- | --- |
| DATABASE_URL | Connection string cho pool. |
| DATABASE_SSL=false | Tắt SSL cho PostgreSQL local. |
| DATABASE_SSL khác false hoặc không đặt | Bật SSL với rejectUnauthorized: false theo code hiện tại. |

SSL cloud hiện không xác thực đầy đủ chứng chỉ server; cần cấu hình CA/chính sách
xác thực theo nhà cung cấp trước khi triển khai. Credentials đặt qua runtime env.

## Cách query

Ví dụ từ repository, với query import từ src/config/database.js:

```javascript
const findByEmail = (email) => {
  return query('SELECT id FROM public.users WHERE lower(email) = $1 LIMIT 1', [email]);
};
```

Dùng placeholder $1, $2 và mảng tham số cho dữ liệu, không nối input vào SQL.
Repository trả pg.Result thô; service đọc rows/rowCount và quyết định tiếp.
Đăng ký dùng ON CONFLICT (email) DO NOTHING; không có dòng trả về thì service
trả lỗi 409. Unique constraint trong DB bảo vệ cả các request đồng thời.

Nếu thêm transaction, lấy một client và dùng nó cho toàn bộ BEGIN/query/COMMIT
hoặc ROLLBACK, release trong finally. Không chia transaction qua pool.query có
thể dùng các client khác nhau. testConnection hiện release client sau kiểm tra.

Xem [psql và SQL](../../../Database/docs/queries.md), tài liệu chính thức về
[queries](https://node-postgres.com/features/queries) và
[transactions](https://node-postgres.com/features/transactions).

Admin API dùng [admin.repository.js](../../src/repositories/admin.repository.js) và
[transaction.util.js](../../src/utils/transaction.util.js) cho transaction tạo/cập nhật event
và khóa order/user khi xác nhận hoàn tiền. Query luôn dùng tham số; dynamic UPDATE chỉ dùng
allowlist cột metadata. Transaction rollback khi lỗi, client được release trong finally.

[Giữ ghế](../../src/repositories/seat.repository.js) và [checkout](../../src/repositories/order.repository.js)
khóa người mua trước khi đọc phiên. [Đối soát](../../src/repositories/payment.repository.js)
khóa đơn trước khi khóa ghế. Gọi payOS sau khi trả client về pool.
