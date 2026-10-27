# Pet Feeder — Node-RED + ESP32 V3

Đã bổ sung cấu hình anti-overfeed bằng **giây**, chọn **S/M/L trước mỗi lần ăn thủ công**, và **lịch riêng cho từng ngày trong tuần** với khẩu phần riêng. Không có giới hạn khẩu phần mỗi giờ vì S/M/L chỉ là đơn vị khẩu phần theo yêu cầu. Chưa xây website hay Dashboard; dùng các nút Inject ngay trong editor Node-RED.

## 1. Tải và chạy Node-RED trên Windows

### Bước 1 — Cài Node.js (chỉ cần làm một lần)

Tải bộ cài Windows `.msi` của **Node.js LTS** tại [nodejs.org](https://nodejs.org/en/download). Chạy bộ cài, giữ các tùy chọn mặc định và bấm Next → Install → Finish. Sau đó mở cửa sổ PowerShell mới.

Kiểm tra:

```powershell
node --version
npm.cmd --version
```

Nếu cả hai lệnh hiện số phiên bản thì có thể tiếp tục. Nếu máy đã có Node.js phù hợp, bỏ qua việc cài lại.

### Bước 2 — Cài Node-RED (chỉ cần làm một lần)

Trong PowerShell, chạy và đợi cài đặt hoàn tất:

```powershell
npm.cmd install -g node-red
```

Dùng `npm.cmd` để tránh lỗi PowerShell chặn file `npm.ps1`; không cần đổi Execution Policy. Cần Internet để tải các gói cài đặt. Tham khảo [hướng dẫn cài đặt chính thức cho Windows](https://nodered.org/docs/getting-started/windows).

### Bước 3 — Khởi động và mở Node-RED

Mở thư mục **`pet-feader-iot/node-red`** trong File Explorer, gõ `powershell` vào thanh địa chỉ rồi nhấn Enter. Trong cửa sổ vừa mở, chạy:

```powershell
node-red.cmd
```

Nếu báo không tìm thấy `node-red.cmd`, thử đường dẫn cài đặt mặc định:

```powershell
& "$env:APPDATA\npm\node-red.cmd"
```

Khi cửa sổ hiện thông báo server đang chạy, mở trình duyệt tại **http://localhost:1880**. Giữ cửa sổ PowerShell mở trong lúc dùng. Để dừng, quay lại cửa sổ đó và nhấn **Ctrl+C**. Những lần sau chỉ cần thực hiện bước 3; không cần cài lại.

### Bước 4 — Import flow Pet Feeder

1. Trên trang Node-RED, chọn **☰ → Import → select a file to import**.
2. Chọn file **`flows.json`** trong cùng thư mục với README này (`pet-feader-iot/node-red/flows.json`).
3. Bấm **Import → Deploy**. Nếu đã có flow Pet Feeder cũ, dừng/xóa flow cũ trước khi Deploy để tránh hai scheduler cùng gửi lệnh.
4. Flow đã Deploy được Node-RED lưu lại; lần chạy sau không cần import lại, trừ khi bạn muốn cập nhật flow.

### Bước 5 — Kết nối Wokwi và thử cho ăn

1. Mở project Wokwi trong thư mục **`pet-feader-iot/wokwi`** (nằm cạnh thư mục `node-red`), dùng `sketch.ino`, `diagram.json` và `libraries.txt` đi kèm. Cần **ArduinoJson 7**, PubSubClient, ESP32Servo và LiquidCrystal I2C; Preferences có trong ESP32 core.
2. Chỉ giữ **một file firmware `sketch.ino`** trong project Wokwi. Khi cập nhật, thay toàn bộ nội dung file cũ; không thêm bản thứ hai như `sketch01.ino`, vì sẽ gây lỗi định nghĩa trùng.
3. Bấm chạy mô phỏng Wokwi. Trong Node-RED, mở bảng **Debug** bên phải và đợi telemetry xuất hiện. Firmware và flow đều phải dùng bản mới vì giao thức cho ăn đã chuyển sang JSON.
4. Khi ESP32 mới khởi động, chờ đủ thời gian anti-overfeed đang lưu trước lần ăn đầu. Mặc định là 10 giây.
5. Bấm ô vuông bên trái nút **Chọn S**, rồi bấm **CHO ĂN · cần chọn lại mỗi lần**. Quan sát servo trong Wokwi và kết quả `SUCCESS` trong Debug.
6. Muốn tự cho ăn theo tuần, sửa rồi bấm các nút **LƯU lịch Thứ Hai (JSON)** đến **LƯU lịch Chủ nhật (JSON)** như phần 2 bên dưới.

Nếu mở `localhost:1880` không được, kiểm tra cửa sổ PowerShell còn chạy và xem thông báo lỗi. Nếu báo cổng 1880 đã được sử dụng, thử mở trang đang chạy trước; tránh khởi động thêm một Node-RED nữa.

Flow chỉ dùng node có sẵn của Node-RED, không cần cài Dashboard. Broker giữ nguyên `broker.hivemq.com:1883`; chỉ chạy một bộ điều khiển trên các topic chung. Broker public này dành cho demo.

## 2. Các nút điều khiển trong Node-RED

Bấm ô vuông bên trái node Inject để phát lệnh. Nhấp đúp node để sửa payload; Done → Deploy → bấm nút Inject để áp dụng.

### Cho ăn thủ công

1. Bấm **Chọn S**, **Chọn M** hoặc **Chọn L**. Chọn chỉ ghi nhận khẩu phần, chưa mở servo.
2. Bấm **CHO ĂN · cần chọn lại mỗi lần**.
3. Xem Debug **Điều khiển / kết quả / cấu hình** và kết quả từ ESP32.

Sau mỗi lần bấm cho ăn, lựa chọn bị xóa, kể cả khi lệnh bị chặn. Muốn thử lại phải chọn lại khẩu phần. Chọn S rồi M nghĩa là lựa chọn hiện tại là M. Deploy controller cũng xóa lựa chọn thủ công.

Nút vật lý GPIO23 được giữ lại, nhưng chỉ gửi `MANUAL_REQUEST` tới Node-RED để dùng lựa chọn S/M/L vừa chọn. Không còn tự cho M. Nếu chưa chọn, mất kết nối hoặc Node-RED không chạy thì nút này không cho ăn. Lựa chọn được dùng chung bởi bộ điều khiển demo, chưa tách theo tài khoản người dùng.

### Cấu hình anti-overfeed

- Nhấp đúp **ÁP DỤNG thời gian chờ (giây)**, nhập payload kiểu number, ví dụ `30`.
- Giá trị hợp lệ: số nguyên **1–86400 giây**. Deploy rồi bấm Inject.
- Node-RED gửi cấu hình tới ESP32. Chờ telemetry xác nhận `cooldownSeconds` bằng giá trị vừa lưu; khi chưa đồng bộ, lệnh ăn bị chặn `CONFIG_NOT_CONFIRMED`.
- Thời gian chờ tính từ khi lần ăn trước **hoàn tất**, áp dụng cho cả thủ công, lịch và nút vật lý. ESP32 lưu cấu hình trong NVS bằng Preferences.
- Khi lệnh đang chờ kết quả, Node-RED khóa ngay bằng `pendingFeed`; ESP32 cũng khóa servo bằng `feeding`. Hai lần nhấn sát nhau không tạo hai lần ăn.

### Lập lịch riêng cho từng ngày trong tuần

Có 7 nút Inject: **LƯU lịch Thứ Hai (JSON)**, **LƯU lịch Thứ Ba (JSON)**, …, **LƯU lịch Chủ nhật (JSON)**. Mỗi nút chỉ thay đổi lịch của ngày đó, không ảnh hưởng các ngày khác.

Ví dụ, nhấp đúp **LƯU lịch Thứ Hai (JSON)** và sửa payload kiểu JSON:

```json
[
  { "time": "07:00", "portion": "S" },
  { "time": "12:00", "portion": "M" },
  { "time": "18:00", "portion": "L" }
]
```

Deploy rồi **bấm Inject của Thứ Hai để lưu**. Thứ Hai sẽ tự cho S lúc 07:00, M lúc 12:00 và L lúc 18:00. Bạn có thể đặt Thứ Ba chỉ một bữa lúc 08:30 bằng `[{"time":"08:30","portion":"L"}]`.

Để nghỉ một ngày, sửa payload nút ngày đó thành **`[]`**, Deploy và bấm Inject để lưu. Chẳng hạn đặt Thứ Tư và Chủ nhật thành `[]` thì hai ngày đó không tự cho ăn. Cho ăn thủ công vẫn dùng được. Để xóa lịch cả tuần, áp dụng `[]` cho cả 7 ngày.

Mỗi ngày tối đa 48 mốc giờ, định dạng `HH:mm`, không trùng giờ trong cùng ngày, khẩu phần bắt buộc là S/M/L. Hai ngày khác nhau được dùng cùng giờ với khẩu phần khác nhau. Dữ liệu sai bị từ chối và giữ lịch cũ.

Lịch **lặp lại mỗi tuần**, tự chạy theo **Asia/Ho_Chi_Minh (UTC+7)**, cả thứ và giờ đều không phụ thuộc timezone Windows. Không cần chọn khẩu phần thủ công cho lịch. Bản cài mới có cả 7 ngày rỗng; mẫu trong Inject chỉ kích hoạt sau khi bạn bấm lưu từng ngày. Scheduler kiểm tra mỗi giây, tối đa một lần cho mỗi mốc giờ trong ngày. Nếu Node-RED bắt đầu giữa phút đã hẹn, mốc đó có thể chạy trong phần còn lại của phút. Nếu chương trình ngừng qua cả phút hẹn thì không chạy bù.

**Nâng cấp từ lịch hằng ngày cũ:** nếu giữ nguyên flow context, controller tự sao chép lịch cũ sang cả 7 ngày để giữ hoạt động hiện tại. Sau đó chỉnh riêng từng ngày. Trong Debug của nút **XEM cấu hình / lựa chọn / trạng thái**, trường `config.weeklySchedule` dùng khóa `1` = Thứ Hai đến `7` = Chủ nhật. Các thao tác lịch mới không cần thay firmware V3.

Nếu đến giờ nhưng kho rỗng, telemetry cũ, đang ăn hoặc còn cooldown, lần ăn bị chặn và được log; không xếp hàng chạy lại sau đó. Bấm **XEM cấu hình / lựa chọn / trạng thái** để xem cấu hình thực sự đang lưu.

### Khi mất phản hồi

Nếu quá 15 giây chưa có phản hồi cuối cùng đúng `commandId`, controller hiện trạng thái đỏ và giữ khóa; không tự gửi lại vì servo có thể đã chạy. Kiểm tra thiết bị và lịch sử trước, chờ telemetry mới có `busy:false`, rồi bấm **MỞ KHÓA sau khi kiểm tra ACK bị mất**. Sau khi mở khóa, vẫn phải chờ đủ cooldown và chọn lại khẩu phần.

## 3. Lưu cấu hình/lịch qua lần khởi động Node-RED

Mặc định context Node-RED nằm trong RAM. Để giữ cấu hình, lịch, các mốc đã chạy, khóa lệnh và thời điểm ăn gần nhất qua lần khởi động, thêm thuộc tính sau vào đối tượng cấu hình trong `settings.js` của Node-RED rồi restart:

```js
contextStorage: {
    default: { module: "localfilesystem" }
},
```

Không tạo thêm thuộc tính `contextStorage` nếu đã có; sửa cấu hình hiện có. Store này có cache, thường ghi ra đĩa mỗi 30 giây; mất điện đột ngột có thể mất các thay đổi chưa flush. Cấu hình ESP32 vẫn lưu riêng trong NVS. Khi không dùng persistent context, sau khi restart Node-RED cần áp dụng lại cấu hình và lịch. Mỗi lần ESP32 reset, firmware chờ đủ cooldown từ lúc khởi động để tránh reset làm mất bảo vệ ngay lập tức.

Tham khảo: [Node-RED context](https://nodered.org/docs/user-guide/context), [localfilesystem và chu kỳ ghi](https://nodered.org/docs/api/context/store/localfilesystem).

## 4. MQTT

| Topic `iot/n05/petfeeder/…` | Payload / ý nghĩa                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `cmd/feed`                  | `{"commandId":"unique-id","portion":"S","source":"MANUAL"}`; source là MANUAL, SCHEDULER hoặc BUTTON               |
| `cmd/config`                | Chuỗi số giây, ví dụ `30`; chỉ đổi thời gian chờ                                                                   |
| `telemetry/stock`           | `{"distanceCm":10.0,"foodLevelPercent":75,"status":"NORMAL","cooldownSeconds":30,"busy":false,"sensorValid":true}` |
| `state`                     | `{"event":"FEED","source":"MANUAL","portion":"S","result":"SUCCESS","commandId":"unique-id"}`                      |
| `state`                     | `{"event":"MANUAL_REQUEST"}` khi bấm nút vật lý                                                                    |
| `alert`                     | NORMAL / LOW_STOCK / EMPTY                                                                                         |

Các lệnh **không retain**, QoS 0. Raw `S/M/L` cũ bị từ chối; cần gửi JSON có `commandId`. ESP32 bỏ qua 32 ID gần nhất trong RAM để giảm phát lại lệnh trùng. Đây không phải lưu trữ chống phát lại qua reset. Kết quả gồm STARTED, SUCCESS, REJECTED_BUSY, REJECTED_TOO_SOON, REJECTED_SENSOR, REJECTED_EMPTY, REJECTED_INVALID_PORTION và REJECTED_INVALID_COMMAND. SUCCESS xác nhận đã chạy chu trình servo, không chứng minh lượng thức ăn thực sự đã rơi.

S/M/L tương ứng mở servo **500/1000/1500 ms**, không quy đổi thành gram. Servo hoạt động không dùng `delay(openTime)` để MQTT vẫn xử lý lệnh và kiểm tra khóa trong lúc ăn. Khi cảm biến chưa sẵn sàng hoặc dữ liệu cảm biến quá 6 giây, firmware từ chối cho ăn.

## 5. Telemetry và log

Giữ các chức năng sẵn có: cảnh báo mức kho chuyển trạng thái NORMAL/LOW_STOCK/EMPTY, watchdog mất telemetry >12 giây, trạng thái broker, lịch sử ăn và log sự kiện. `COMMAND_ISSUED` chỉ nghĩa là yêu cầu publish, phải có `SUCCESS` từ ESP32 mới xác nhận chu trình kết thúc.

Đặt `PETFEEDER_LOG_DIR` trước khi chạy Node-RED nếu muốn chọn thư mục lưu; mặc định lưu ở thư mục process:

```powershell
$env:PETFEEDER_LOG_DIR = "D:\petfeeder-logs"
New-Item -ItemType Directory -Force $env:PETFEEDER_LOG_DIR | Out-Null
node-red
```

Hai file JSONL là `feeding-history.jsonl` (phản hồi FEED, gồm STARTED/kết quả cuối) và `events.jsonl` (lệnh, cấu hình, lịch và trạng thái). `PETFEEDER_LOW_THRESHOLD` chỉ đổi ngưỡng cảnh báo phía Node-RED; LED firmware vẫn dùng 25%.

## 6. Kiểm thử và chỉnh mã

```powershell
node tests/controller.test.js
node tests/firmware-logic.test.js
```

Test thứ hai cần `g++` trong PATH, biên dịch phần xử lý ăn lấy trực tiếp từ sketch với phần cứng giả lập. Đây **không phải** build firmware bằng ESP32 core. Chưa chạy mô phỏng Wokwi/ESP32 và MQTT thực tế trong lần chỉnh sửa này; kiểm tra theo `TEST_CHECKLIST.md`.

Nguồn controller ở `src/controller.js`; sửa file này rồi chạy `node scripts/build-flow.js` để cập nhật Function trong `flows.json`. Sau đó import lại flow hoặc thay Function tương ứng trong Node-RED. `config.example.json` là tài liệu tham khảo, không được flow tự đọc. Cách dùng Inject: [Core nodes](https://nodered.org/docs/user-guide/nodes). Firmware dùng [ArduinoJson 7](https://arduinojson.org/v7/tutorial/deserialization/).
