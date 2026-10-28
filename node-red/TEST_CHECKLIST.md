# Kiểm thử Pet Feeder V3

Kết quả kiểm tra ngày 28/10/2026:

| Bộ kiểm tra | Kết quả | Phạm vi |
|---|---|---|
| `node tests/controller.test.js` | PASS | Hồi quy cũ và 27 kịch bản bổ sung: xung đột lịch/cooldown, ACK, ưu tiên lịch, bỏ qua bữa, giới hạn gửi cấu hình, khôi phục trạng thái |
| `node tests/firmware-logic.test.js` | PASS | Logic C++ lấy trực tiếp từ firmware với phần cứng giả lập; không phải build ESP32 core |
| `node tests/persistence.test.js` | PASS | Hai tiến trình Node-RED thật: giữ cấu hình/mốc lịch/pending qua restart, cần telemetry mới, JSONL append, không ghi ACK trùng vào history; không có MQTT |

Các kết quả trên là kiểm thử cục bộ. Chưa xác nhận tích hợp bản flow mới với Wokwi/MQTT đang chạy; cột thực tế/ảnh bên dưới dành cho lượt kiểm thử đó.

Điền kết quả thực tế và ảnh sau khi chạy Wokwi. Chỉ dùng một controller trên topic chung.

| ID | Thao tác | Mong đợi | Thực tế / ảnh |
|---|---|---|---|
| 01 | Chạy firmware V3 và import flow mới | Telemetry có cooldownSeconds, busy, sensorValid | |
| 02 | Bấm Cho ăn khi chưa chọn | SELECT_PORTION_FIRST; servo không mở | |
| 03 | Chọn S, bấm Cho ăn sau thời gian chờ khởi động | STARTED → SUCCESS cùng commandId; mở 500 ms | |
| 04 | Bấm Cho ăn lần nữa không chọn lại | SELECT_PORTION_FIRST | |
| 05 | Chọn M/L rồi cho ăn | M: 1000 ms; L: 1500 ms | |
| 06 | Chọn rồi bấm hai lần sát nhau / chọn lại trong lúc đang ăn | Tối đa một lần ăn; SELECT_PORTION_FIRST / COMMAND_PENDING / DEVICE_BUSY | |
| 07 | Đặt cooldown=30, bấm áp dụng | Telemetry xác nhận 30; ăn tiếp trước 30 giây bị chặn | |
| 08 | Đợi đủ 30 giây từ SUCCESS, chọn lại và cho ăn | SUCCESS | |
| 09 | Cấu hình 0, -1, 1.5, 86401 hoặc chuỗi | Bị chặn; cấu hình cũ còn nguyên | |
| 10 | Lưu lịch vài phút tới với S/M/L | Đúng phút giờ Việt Nam tự chạy khẩu phần đã lưu, không cần chọn thủ công | |
| 11 | Scheduler tick nhiều lần trong cùng phút | Mỗi mốc tối đa một yêu cầu; không phát lại khi lệnh bị từ chối | |
| 12 | Lịch trùng giờ / thiếu portion / sai HH:mm | INVALID_SCHEDULE, giữ lịch cũ | |
| 13 | Lưu [] cho một ngày | Ngày đó không tự ăn; lịch các ngày khác giữ nguyên | |
| 14 | Lịch đến trong cooldown / stock=0 / mất telemetry | Log SCHEDULE_SKIPPED kèm reason/slot, không chạy bù | |
| 15 | Không chọn rồi bấm GPIO23; sau đó chọn L rồi bấm GPIO23 | Lần đầu không ăn; lần sau ăn L qua guard Node-RED | |
| 16 | Mất Node-RED/MQTT rồi bấm GPIO23 | Không tự cho M hoặc tự mở servo | |
| 17 | Gửi lại JSON cùng commandId | Không mở servo thêm lần nữa | |
| 18 | Gửi lệnh JSON mới trực tiếp trong lúc servo chạy / cooldown | Firmware REJECTED_BUSY / REJECTED_TOO_SOON | |
| 19 | Gửi raw M hoặc JSON khẩu phần sai | Không cho ăn | |
| 20 | Cảm biến chưa đo / timeout / kho hết | Firmware REJECTED_SENSOR / REJECTED_EMPTY | |
| 21 | Thay stock 25 → 0 → 80; giữ mỗi mức nhiều lần đo | LOW_STOCK / EMPTY / NORMAL chỉ log khi đổi trạng thái | |
| 22 | Dừng Wokwi >12 giây rồi chạy lại | DEVICE_OFFLINE / DEVICE_ONLINE | |
| 23 | Cố tình mất phản hồi cuối sau khi gửi lệnh | Khóa pending, báo timeout; không tự gửi lại | |
| 24 | Kiểm tra máy idle, bấm mở khóa | Chỉ mở khi telemetry mới busy=false; chờ cooldown rồi chọn lại | |
| 25 | Restart ESP32 sau khi cấu hình | Giữ cooldown trong NVS; chờ đủ thời gian sau boot | |
| 26 | Bật localfilesystem, đợi qua chu kỳ flush, dừng Ctrl+C rồi restart Node-RED | Giữ cấu hình/lịch/mốc đã chạy/pending; lựa chọn và telemetry cũ trống | |
| 27 | Restart Node-RED với context RAM | Áp dụng lại cấu hình/lịch; log JSONL cũ vẫn còn | |
| 28 | Đặt cùng 07:00: T2=S, T3=L | Mỗi ngày chạy đúng khẩu phần riêng; không dùng lịch ngày khác | |
| 29 | Đặt Thứ Tư và Chủ nhật [] | Không tự ăn hai ngày đó; vẫn cho ăn thủ công được | |
| 30 | Đi qua Chủ nhật 23:59 sang Thứ Hai 00:00 giờ VN | Dùng lịch Thứ Hai ngay khi đổi ngày, không phụ thuộc timezone Windows | |
| 31 | Chạy đến cùng giờ tuần sau | Lịch lặp lại, không bị khóa bởi dedup tuần trước | |
| 32 | Nâng cấp controller với context lịch hằng ngày cũ | Sao chép lịch cũ sang 7 ngày; sửa một ngày không thay các ngày khác | |
| 33 | Lưu lịch sai cho một ngày | INVALID_SCHEDULE; toàn bộ lịch đã lưu giữ nguyên | |
| 34 | Lịch 07:00/12:00/18:00, tăng cooldown từ 30 phút lên 6 giờ | SCHEDULE_COOLDOWN_CONFLICT; giữ 30 phút và không gửi giá trị 6 giờ | |
| 35 | Cooldown 6 giờ, thêm lịch 07:00/12:00 | Từ chối toàn bộ thay đổi, giữ lịch trước đó | |
| 36 | Cooldown 30 phút; T2 hoặc CN 23:50, ngày kế tiếp 00:10 | Phát hiện xung đột, kể cả vòng CN → T2 | |
| 37 | Khoảng cách hai mốc bằng cooldown, chưa tính servo | Từ chối; requiredSeconds gồm servo, 300 ms đóng và 2 giây dự phòng | |
| 38 | Thủ công/nút vật lý 11:50, lịch 12:00, cooldown 30 phút | UPCOMING_SCHEDULE_CONFLICT; không phát lệnh; lịch 12:00 vẫn được ưu tiên | |
| 39 | Gửi SUCCESS sai commandId khi đang pending | ACK_IGNORED; pending và lastFeedSuccess không đổi; không thêm Feeding History | |
| 40 | Gửi STARTED trùng, SUCCESS trùng hoặc ACK lệnh cũ khi có pending mới | Không cập nhật sai thời gian hay mở khóa lệnh mới; history không trùng | |
| 41 | ACK đúng ID đến sau timeout, trước mở khóa thủ công | Nhận kết quả cuối với late=true; không tự gửi lại lệnh | |
| 42 | ACK đúng ID nhưng trạng thái không hỗ trợ | ACK_IGNORED; vẫn giữ pending | |
| 43 | ESP32 chưa xác nhận cooldown, quan sát ít nhất 15 giây | Cùng một giá trị gửi lại tối đa 5 giây/lần; có CONFIG_SYNC_PENDING | |
| 44 | Telemetry mới xác nhận cooldown | CONFIG_SYNCED; ngừng gửi lại khi telemetry tiếp tục mới | |
| 45 | ESP32 từ chối lệnh Scheduler | History ghi đúng REJECTED_*; events ghi SCHEDULE_SKIPPED và lý do | |
| 46 | Restart Node-RED khi pending chưa có ACK | Không phát lại lệnh; giữ khóa đến ACK đúng ID hoặc mở khóa sau xác minh | |
| 47 | Kiểm tra hai file JSONL trước và sau restart, cùng thư mục log | Dữ liệu cũ còn nguyên, bản ghi mới được append | |
| 48 | Clone repo sang laptop khác, chạy ba test theo README và nạp flow | Test tìm đúng đường dẫn; telemetry/ACK/log hoạt động; điền kết quả máy thứ hai | |
