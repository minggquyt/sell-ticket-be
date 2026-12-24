# Kiểm thử đặt vé và thanh toán

**71/71 PASS** · 0 FAIL · 0 NOT RUN

Chạy lúc 2026-12-24 23:25:07 (Asia/Ho_Chi_Minh) trên Node v24.20.0. PostgreSQL local, tạo DB PASS, dọn DB PASS.
Commit nền e84e659833b5b66e6cc9e192a19497bea9461db9. SHA-256 của src là 5a4d029458e132acccd02d7977b25255d719f134bc7345a0408d2e242deebfa7.

HTTP thật, JWT từ login, SQL thật trên database ngẫu nhiên. SDK ký và kiểm webhook bằng khóa test.
Các lệnh gọi mạng tới payOS dùng dữ liệu giả. Mỗi dòng phải đạt cả kiểm tra HTTP lẫn các assertion trong test.

| ID | Kịch bản | Mong đợi | HTTP | Kết quả |
| --- | --- | --- | --- | --- |
| BUY-001 | JWT và vai trò | 401 với 11 đường riêng, 403 khi ADMIN giữ hoặc mua | 401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 403, 403, 403, 403, 200, 200 | PASS |
| BUY-002 | Ghế sai, trùng, vượt trần hoặc khác sự kiện | 400, không ghi phiên | 400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 200 | PASS |
| BUY-003 | Hai người tranh một ghế | Một giữ thành công, một ALL_SEATS_TAKEN | 200, 400 | PASS |
| BUY-004 | Hai tab của một người | Một phiên, kể cả khác loại event | 200, 400, 200 | PASS |
| BUY-005 | Một phần ghế còn trống | 200 success=false, chỉ giữ sau xác nhận | 200, 200, 200, 200 | PASS |
| BUY-006 | Ghế bị lấy trong thời gian xác nhận | 400 và không giữ dở | 200, 200, 200, 200, 400, 200 | PASS |
| BUY-007 | Đặt theo khu | Thiếu một khu không giữ, nhận cả hai cách đặt tên | 400, 400, 400, 400, 400, 200, 200, 200, 200, 200 | PASS |
| BUY-008 | Nhả đúng chủ và lặp lại | Bỏ qua userId giả, [] nhả hết | 200, 400, 200, 200, 200, 200, 200 | PASS |
| BUY-009 | Hết giờ, còn grace 5 giây | Không bị cướp ghế, checkout thành công | 200, 400, 200 | PASS |
| BUY-010 | Quá grace | Giữ lại trực tiếp hoặc tự dọn, checkout cũ bị chặn | 200, 400, 200 | PASS |
| BUY-011 | Tách một phiên thành hai đơn | Từ chối cả hai tập con, đúng 1 đơn đủ 2 vé | 200, 400, 400, 200, 200, 200 | PASS |
| BUY-012 | Nhả bớt rồi checkout | Giá DB và lịch sử bất biến | 200, 200, 200, 200, 200 | PASS |
| BUY-013 | Hai checkout khi cổng đang xử lý | Một link, không giữ khóa qua mạng, gửi lại lấy cùng QR | 200, 503, 200, 200 | PASS |
| BUY-014 | Giá tiền không nguyên hoặc vượt giới hạn | Không làm tròn hoặc tạo QR | 200, 400, 400, 400, 400, 400, 400 | PASS |
| BUY-015 | SQL lỗi giữa lúc tạo đơn | 500 không lộ SQL, rollback đơn và ghế | 200, 500 | PASS |
| BUY-016 | Không cấu hình payOS | Giữ chỗ được, không tạo đơn hoặc nhận webhook | 200, 503, 503, 200 | PASS |
| BUY-017 | Tạo link timeout khi chưa có link | 503 kèm mã đơn, tra 404 rồi tạo lại cùng mã | 200, 503, 200 | PASS |
| BUY-018 | Mất phản hồi sau tạo link | Không tạo thêm hoặc bịa QR, đối soát được | 200, 503, 503, 200, 200 | PASS |
| BUY-019 | Mã đơn, sở hữu và kiểm soát đồng bộ | 400 hoặc 404 trước khi gọi cổng, cooldown 10 giây | 200, 200, 404, 400, 404, 400, 404, 400, 404, 404, 400, 200, 200, 200, 200 | PASS |
| BUY-020 | Chữ ký, mã link, tiền tệ, thời điểm | Dữ liệu lỗi không bán vé, không tin cờ ngoài chữ ký | 200, 200, 400, 400, 400, 503, 200, 200 | PASS |
| BUY-021 | Webhook lặp, giờ Việt Nam và biên đúng hạn | Một giao dịch, SOLD toàn bộ, không còn QR | 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-022 | Trả muộn 1 ms và hoàn tiền thủ công | REFUND_PENDING rồi REFUNDED, lịch sử ẩn ghi chú nội bộ | 200, 200, 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-023 | Thiếu tiền rồi chuyển đủ | Không tính trùng reference, chỉ bán khi đủ tổng | 200, 200, 200, 200, 200 | PASS |
| BUY-024 | Thừa tiền | Gắn cờ kiểm tra, không bán hoặc hoàn sai số tiền | 200, 200, 200, 200 | PASS |
| BUY-025 | Lỗi SQL khi bán vé | Rollback hoàn toàn, retry webhook được | 200, 200, 500, 200 | PASS |
| BUY-026 | CONFIRMING và hủy qua hai đường | Ẩn QR, 409, chưa nhả sau 45 giây chờ xác nhận | 200, 200, 409, 409, 200, 200, 200 | PASS |
| BUY-027 | Hủy theo mã qua release và tiền về sau khi bán lại | Chờ hoàn, bảo toàn ghế của người mua mới | 200, 200, 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-028 | Hủy đồng thời qua hai đường | Chỉ chuyển CANCELLED một lần | 200, 200, 200, 409 | PASS |
| BUY-029 | Timeout khi hủy và phát hiện đã trả | 503 không nhả, 409 nếu thanh toán thắng | 200, 200, 503, 409 | PASS |
| BUY-030 | Webhook thắng trong lúc hủy bên payOS | Không đảo ngược SUCCESS | 200, 200, 200, 409 | PASS |
| BUY-031 | Mất một ghế trước khi tiền vào | Không bán dở hoặc chạm giữ chỗ khác | 200, 200, 200 | PASS |
| BUY-032 | Hai worker cùng xử lý đơn quá hạn | Một lookup và EXPIRED khi không có tiền | 200, 200, 200, 200, 200 | PASS |
| BUY-033 | Mất webhook, cổng có tiền trước hạn | Đối soát cuối bán đúng ghế | 200, 200 | PASS |
| BUY-034 | Ba lượt timeout, webhook đến sau | Giữ phiên, chặn giữ mới, cho xử lý lại | 200, 200, 200, 400, 200 | PASS |
| BUY-035 | Tra cứu trả sai link hoặc thiếu chứng cứ | Không bán, không mở lại ghế | 200, 200 | PASS |
| BUY-036 | SSE từ chờ tới thanh toán và reconnect | init, order_status, đóng stream, không lộ QR cuối | 200, 200, 200, 200, 200 | PASS |
| BUY-037 | SSE giới hạn 5 kết nối, ngắt và mở lại | 429, giải phóng chỗ, phát CANCELLED | 200, 200, 200, 200, 200, 200, 200, 429, 200, 200 | PASS |
| BUY-038 | SSE khi tắt server | Dọn listener, không giữ kết nối DB khi chờ | 200, 200, 200 | PASS |
| BUY-039 | Không nhận giao dịch trước khi tạo đơn | Chưa xác minh được thì giữ nguyên ghế và đơn | 200, 200, 503 | PASS |
| BUY-040 | Lookup bắt đầu trước hạn xác nhận | Không lấy kết quả cũ làm căn cứ nhả ghế | 200, 200, 200 | PASS |
| BUY-041 | Cổng không đóng được link quá hạn | Không nhả ghế tới khi có xác nhận | 200, 200, 200, 200 | PASS |
| BUY-042 | Khôi phục sau lỗi ghi QR | Tra mã cũ sau khi hết quyền tạo link, không gọi create lần hai | 200, 503, 503, 200 | PASS |
| BUY-043 | Hai phiên cũ mâu thuẫn | 409, không gộp ghế khác sự kiện hoặc nhiều đơn | 200, 200, 409, 409, 200 | PASS |
| BUY-044 | Đơn thanh toán, hủy và status khác chủ | Không nhả theo seatIds và không tạo QR thay người khác | 200, 400, 200, 200, 200, 404 | PASS |
| BUY-045 | Đồng hồ giữ ghế, QR và xác nhận | 120 giây, 300 giây từ tạo đơn, 60 giây sau hết hạn trên DB, API và payOS | 200, 200, 200, 200, 200 | PASS |
| BUY-046 | Đơn trước khi đổi thời gian | Giữ hạn QR và 30 giây xác nhận cũ cho cả API và job | 200, 200, 200 | PASS |
| BUY-047 | Đối soát trong phút xác nhận | Giữ ghế khi cổng báo đã đóng link, vẫn nhận tiền đúng hạn báo trễ | 200, 200, 200, 200, 200, 200 | PASS |
| BUY-048 | VIP 80.000 tăng lên 100.000 rồi nhả vé | Khách mới mua lại cả hai vé đúng 200.000, không trộn giá | 200, 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-049 | Tất cả vé VIP đang giữ, tăng rồi giảm giá | Giữ giá đến khi hủy đơn, lần giữ kế tiếp lấy giá mới nhất | 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-050 | Nhả một phần rồi hai khách checkout | Ghế còn giữ theo giá cũ, ghế nhả theo giá mới, lịch sử đúng khi bán | 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-051 | Đổi giá trước và sau khi xác nhận giữ một phần | Chỉ chốt giá khi xác nhận thành công | 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-052 | Giữ lại trước và sau job dọn ghế | Ghi đè giá phiên cũ khi nhận trực tiếp, job chỉ xóa giá đã hết hạn | 200, 200, 200, 200 | PASS |
| BUY-053 | Giữ lại cả khu đã hết hạn trước job | Phiên mới nhận giá vừa giảm, phiên cũ không thể checkout hoặc nhả thay | 200, 200, 200, 400, 200, 200 | PASS |
| BUY-054 | Tên khu có hai giá chưa bán | 409 kể cả mua một, không giữ dở khu khác, bỏ qua giá SOLD | 409, 409, 200, 200 | PASS |
| BUY-055 | Đổi giá lúc cổng lỗi | Timeout vẫn giữ đúng đơn, FAILED mới trả ghế theo giá mới | 200, 200, 200, 503, 400, 200, 200, 200, 200 | PASS |
| BUY-056 | Admin đổi giá đồng thời với giữ ghế và checkout | Không trộn giá, tổng giữ, QR và từng dòng đơn khớp nhau | 200, 200, 200, 200 | PASS |
| BUY-057 | Nâng cấp DB có phiên cũ | Migration chốt giá RESERVED đúng một lần và bảo toàn đơn đã tạo | 200, 200, 200, 200, 200, 200 | PASS |
| BUY-058 | Giữ ghế, xác nhận một phần, đặt theo khu và checkout ngoài lịch | 409 theo lịch thật của ghế, không ghi phiên, đơn hay QR | 200, 409, 409, 409, 200, 409, 200, 200, 409, 409, 409, 200, 409, 200, 409 | PASS |
| BUY-059 | Giờ đóng gần hơn 120 giây | Giữ theo ID, xác nhận một phần, giữ khu và khôi phục đều dùng giờ đóng | 200, 200, 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-060 | Đóng tự nhiên trong 5 giây đệm | Phiên cũ hết hiệu lực trước job, không checkout, không cản sự kiện khác, job dọn đúng ghế | 200, 200, 409, 409, 200, 200 | PASS |
| BUY-061 | Đổi giá và rút ngắn lịch khi đang giữ | Thu ngắn, không tự gia hạn, giữ giá cũ và không đổi ID ghế | 200, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-062 | Lùi giờ mở khi khách đang giữ | Trả vé khu ngay, không khôi phục phiên cũ khi mở lại, nhận giá mới | 200, 200, 200, 409, 200, 400, 200, 200 | PASS |
| BUY-063 | Mở lại trước khi job chạy | Không hồi sinh phiên đã qua giờ đóng kể cả khi còn thời gian giữ | 200, 200, 200, 400, 200, 200, 200 | PASS |
| BUY-064 | Đơn sát giờ đóng và SSE | Giữ nguyên QR 5 phút và 1 phút xác nhận, retry và webhook sau giờ đóng vẫn bán đúng vé | 200, 200, 200, 200, 200, 200, 409, 200, 200, 200, 200, 200, 200 | PASS |
| BUY-065 | Khôi phục QR và hủy đơn khi ngoài lịch | Timeout trước khi có QR vẫn tạo lại đúng mã, được hủy và không được giữ mới | 200, 503, 200, 200, 200, 409 | PASS |
| BUY-066 | Đối soát và trả tiền muộn khi sự kiện đã đóng | Job chờ đủ hạn, hết hạn vẫn nhả ghế, khoản đến sau chuyển chờ hoàn | 200, 200, 200, 200 | PASS |
| BUY-067 | Giữ và tạo đơn cùng chờ khóa khi đóng bán | Đọc lại lịch sau khi có khóa, không giữ hoặc lập đơn theo lịch cũ | 200, 409, 409 | PASS |
| BUY-068 | Admin đóng bán đồng thời với checkout qua HTTP | Chỉ có đơn hợp lệ lập trước khi đóng hoặc từ chối toàn bộ | 200, 200, 409, 409 | PASS |
| BUY-069 | Nâng cấp sự kiện cũ thiếu lịch | Giữ dữ liệu và đơn hiện hữu, đóng mặc định, chạy lại migration không mất lịch | 200, 200, 409, 409, 200, 200, 200, 200, 200 | PASS |
| BUY-070 | Biên 5 giây đệm và giờ đóng | Dừng đúng mốc sớm hơn, vẫn cho nhả chủ động sau khi đóng | 200, 200 | PASS |
| BUY-071 | Đóng giữa lúc đề nghị và xác nhận một phần | Không giữ dở, không tự khôi phục yêu cầu cũ sau khi mở lại | 200, 200, 200, 409, 200, 200, 200 | PASS |

Chạy lại bằng [run.cmd](run.cmd), [run.sh](run.sh) hoặc npm run test:api:booking trong Backend.
