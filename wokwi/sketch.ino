#include <WiFi.h> // Thư viện Wi-Fi có sẵn trong ESP32 core.
#include <PubSubClient.h> // Thư viện MQTT dùng để ESP32 publish và subscribe qua MQTT Broker.
#include <ESP32Servo.h> // Thư viện điều khiển servo SG90 bằng ESP32.
#include <LiquidCrystal_I2C.h> // Thư viện điều khiển LCD1602 qua giao tiếp I2C.

#define TRIG_PIN 5 // Chân TRIG của cảm biến HC-SR04 nối với GPIO 5.
#define ECHO_PIN 18 // Chân ECHO của cảm biến HC-SR04 nối với GPIO 18.
#define SERVO_PIN 13 // Chân tín hiệu của servo SG90 nối với GPIO 13.
#define LED_PIN 19 // LED đỏ cảnh báo LOW_STOCK nối với GPIO 19.
#define BUTTON_PIN 23 // Nút nhấn cho ăn thủ công nối với GPIO 23.

const char* WIFI_SSID = "Wokwi-GUEST"; // Wokwi cung cấp mạng Wi-Fi giả lập tên Wokwi-GUEST.
const char* WIFI_PASSWORD = ""; // Mạng Wokwi-GUEST không cần mật khẩu.
const char* MQTT_SERVER = "broker.hivemq.com"; // Public MQTT Broker dùng để demo giữa Wokwi và Node-RED.
const int MQTT_PORT = 1883; // Cổng MQTT TCP không mã hóa thường dùng cho bài demo.

const char* TOPIC_STOCK = "iot/n05/petfeeder/telemetry/stock"; // Topic uplink gửi khoảng cách và mức thức ăn ước lượng.
const char* TOPIC_FEED_COMMAND = "iot/n05/petfeeder/cmd/feed"; // Topic downlink nhận lệnh S, M hoặc L từ Node-RED.
const char* TOPIC_STATE = "iot/n05/petfeeder/state"; // Topic gửi kết quả cho ăn để Node-RED tạo Feeding History.
const char* TOPIC_ALERT = "iot/n05/petfeeder/alert"; // Topic gửi trạng thái NORMAL hoặc LOW_STOCK.

const float DISTANCE_FULL_CM = 5.0; // Mốc hiệu chuẩn Wokwi: khoảng cách đo được khi hopper được xem là đầy.
const float DISTANCE_EMPTY_CM = 25.0; // Mốc hiệu chuẩn Wokwi: khoảng cách đo được khi hopper được xem là rỗng.
const int LOW_STOCK_THRESHOLD_PERCENT = 25; // Ngưỡng nghiệp vụ: mức thức ăn <= 25% thì phát cảnh báo LOW_STOCK.

const int SERVO_CLOSED_ANGLE = 0; // Góc servo khi cửa xả đóng.
const int SERVO_OPEN_ANGLE = 90; // Góc servo khi cửa xả mở.
const unsigned long PORTION_S_MS = 500; // Khẩu phần S giữ cửa xả mở 0.5 giây.
const unsigned long PORTION_M_MS = 1000; // Khẩu phần M giữ cửa xả mở 1.0 giây.
const unsigned long PORTION_L_MS = 1500; // Khẩu phần L giữ cửa xả mở 1.5 giây.
const unsigned long FEED_COOLDOWN_MS = 10000; // Demo chống cho ăn liên tiếp trong 10 giây; sản phẩm thật nên cấu hình lâu hơn.

const unsigned long SENSOR_INTERVAL_MS = 2000; // Đọc HC-SR04 và gửi telemetry mỗi 2 giây.
const unsigned long MQTT_RECONNECT_INTERVAL_MS = 5000; // Nếu mất MQTT thì thử kết nối lại sau mỗi 5 giây.
const unsigned long BUTTON_DEBOUNCE_MS = 300; // Bỏ qua các dao động nút trong 300 ms để tránh kích hoạt nhiều lần.

Servo feedServo; // Tạo đối tượng điều khiển servo cho cơ cấu xả thức ăn.
LiquidCrystal_I2C lcd(0x27, 16, 2); // Tạo LCD1602 địa chỉ I2C 0x27 với 16 cột và 2 dòng.
WiFiClient wifiClient; // Tạo kết nối TCP chạy trên Wi-Fi.
PubSubClient mqttClient(wifiClient); // Tạo MQTT client sử dụng kết nối TCP phía trên.

unsigned long lastSensorTime = 0; // Lưu thời điểm gần nhất hệ thống đọc cảm biến.
unsigned long lastMqttReconnectTime = 0; // Lưu thời điểm gần nhất hệ thống thử kết nối lại MQTT.
unsigned long lastFeedTime = 0; // Lưu thời điểm lần cho ăn thành công gần nhất để chống cho ăn liên tiếp.
unsigned long lastButtonPressTime = 0; // Lưu thời điểm nút được nhấn gần nhất để debounce.
int currentFoodLevelPercent = -1; // -1 = chưa có dữ liệu cảm biến
bool hasFedOnce = false; // Cho biết hệ thống đã từng cho ăn hay chưa để lần đầu không bị cooldown.
String lastStockStatus = ""; // Lưu trạng thái LOW_STOCK lần trước để chỉ publish alert khi trạng thái thay đổi.
bool hasPublishedStockState = false; // Cho biết trạng thái stock ban đầu đã được publish hay chưa.
int previousButtonState = HIGH; // Lưu trạng thái nút ở vòng lặp trước để phát hiện cạnh nhấn xuống.

void printLcdLine(int row, String text) { // Hàm in một dòng LCD và tự xóa ký tự thừa còn lại trên dòng.
  while (text.length() < 16) text += " "; // Bổ sung khoảng trắng đến đủ 16 ký tự để ghi đè nội dung cũ.
  if (text.length() > 16) text = text.substring(0, 16); // Nếu nội dung dài hơn 16 ký tự thì cắt cho vừa LCD.
  lcd.setCursor(0, row); // Đưa con trỏ LCD về cột đầu tiên của dòng cần hiển thị.
  lcd.print(text); // In chuỗi đã chuẩn hóa lên LCD.
} // Kết thúc hàm printLcdLine.

float readDistanceCm() { // Hàm đo khoảng cách từ HC-SR04 đến bề mặt thức ăn.
  digitalWrite(TRIG_PIN, LOW); // Đưa chân TRIG xuống LOW trước khi phát xung mới.
  delayMicroseconds(2); // Chờ 2 micro giây để tín hiệu ổn định.
  digitalWrite(TRIG_PIN, HIGH); // Đưa TRIG lên HIGH để bắt đầu xung kích hoạt.
  delayMicroseconds(10); // Giữ xung HIGH trong 10 micro giây theo cách sử dụng HC-SR04.
  digitalWrite(TRIG_PIN, LOW); // Kết thúc xung kích hoạt bằng cách đưa TRIG về LOW.
  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 30000); // Đo thời gian chân ECHO ở HIGH và timeout sau 30 ms.
  if (duration == 0) return -1.0; // Nếu timeout thì trả về -1 để báo giá trị cảm biến không hợp lệ.
  float distance = duration * 0.0343 / 2.0; // Đổi thời gian truyền âm thành khoảng cách một chiều theo đơn vị cm.
  return distance; // Trả khoảng cách đo được cho hàm gọi.
} // Kết thúc hàm readDistanceCm.

int calculateFoodLevelPercent(float distanceCm) { // Hàm ánh xạ khoảng cách sang Estimated Food Level từ hai mốc FULL và EMPTY.
  if (distanceCm <= DISTANCE_FULL_CM) return 100; // Nếu mặt thức ăn cao hơn hoặc bằng mốc FULL thì giới hạn kết quả ở 100%.
  if (distanceCm >= DISTANCE_EMPTY_CM) return 0; // Nếu mặt thức ăn thấp hơn hoặc bằng mốc EMPTY thì giới hạn kết quả ở 0%.
  float level = (DISTANCE_EMPTY_CM - distanceCm) / (DISTANCE_EMPTY_CM - DISTANCE_FULL_CM) * 100.0; // Nội suy tuyến tính giữa hai mốc hiệu chuẩn.
  return (int)round(level); // Làm tròn kết quả thành phần trăm nguyên để hiển thị và gửi MQTT dễ hiểu.
} // Kết thúc hàm calculateFoodLevelPercent.

void connectWiFi() { // Hàm kết nối ESP32 với Wi-Fi của Wokwi.
  Serial.print("[WIFI] Connecting to "); // In nhãn trạng thái kết nối Wi-Fi ra Serial Monitor.
  Serial.println(WIFI_SSID); // In tên mạng Wi-Fi đang được sử dụng.
  printLcdLine(0, "WiFi connecting"); // Hiển thị trạng thái đang kết nối Wi-Fi trên LCD.
  printLcdLine(1, WIFI_SSID); // Hiển thị tên mạng Wi-Fi ở dòng thứ hai.
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD); // Bắt đầu quá trình kết nối Wi-Fi bằng SSID và mật khẩu đã khai báo.
  while (WiFi.status() != WL_CONNECTED) { // Lặp đến khi ESP32 kết nối Wi-Fi thành công.
    delay(500); // Chờ nửa giây giữa các lần kiểm tra để tránh lặp quá nhanh.
    Serial.print("."); // In dấu chấm để người demo thấy thiết bị vẫn đang thử kết nối.
  } // Kết thúc vòng lặp chờ Wi-Fi.
  Serial.println(); // Xuống dòng sau chuỗi dấu chấm kết nối.
  Serial.print("[WIFI] Connected, IP: "); // In thông báo Wi-Fi đã kết nối thành công.
  Serial.println(WiFi.localIP()); // In địa chỉ IP mà Wokwi cấp cho ESP32.
} // Kết thúc hàm connectWiFi.

void publishFeedState(String source, String portion, String result) { // Hàm publish sự kiện cho ăn để Node-RED có thể lưu Feeding History.
  if (!mqttClient.connected()) return; // Nếu MQTT đang mất kết nối thì bỏ qua publish để chương trình vẫn hoạt động cục bộ.
  String payload = "{\"event\":\"FEED\",\"source\":\"" + source + "\",\"portion\":\"" + portion + "\",\"result\":\"" + result + "\"}"; // Tạo JSON đơn giản mô tả nguồn lệnh, khẩu phần và kết quả.
  mqttClient.publish(TOPIC_STATE, payload.c_str()); // Gửi JSON lên topic state để Node-RED hiển thị hoặc lưu lịch sử.
  Serial.print("[MQTT] STATE: "); // In nhãn bản tin state ra Serial Monitor.
  Serial.println(payload); // In toàn bộ JSON state để dễ kiểm tra khi demo.
} // Kết thúc hàm publishFeedState.

unsigned long getPortionOpenTime(String portion) { // Hàm đổi tên khẩu phần S/M/L thành thời gian mở servo.
  if (portion == "S") return PORTION_S_MS; // Khẩu phần S dùng thời gian mở cửa ngắn nhất.
  if (portion == "M") return PORTION_M_MS; // Khẩu phần M dùng thời gian mở cửa trung bình.
  if (portion == "L") return PORTION_L_MS; // Khẩu phần L dùng thời gian mở cửa dài nhất.
  return 0; // Trả về 0 nếu payload không phải S, M hoặc L.
} // Kết thúc hàm getPortionOpenTime.

void requestFeed(String portion, String source) { // Hàm xử lý chung cho cả lệnh MQTT và nút nhấn vật lý.
  portion.trim(); // Xóa khoảng trắng thừa ở đầu và cuối payload nếu có.
  portion.toUpperCase(); // Chuyển payload thành chữ hoa để s, m, l vẫn được chấp nhận như S, M, L.
  unsigned long openTime = getPortionOpenTime(portion); // Lấy thời gian mở servo tương ứng với khẩu phần được yêu cầu.
  if (openTime == 0) { // Kiểm tra trường hợp khẩu phần không hợp lệ.
    Serial.println("[FEED] Rejected: INVALID_PORTION"); // Báo lỗi payload không phải S, M hoặc L trên Serial Monitor.
    publishFeedState(source, portion, "REJECTED_INVALID_PORTION"); // Publish kết quả từ chối để Dashboard có thể hiển thị.
    return; // Dừng hàm vì không có khẩu phần hợp lệ để thực hiện.
  } // Kết thúc kiểm tra khẩu phần không hợp lệ.
  if (currentFoodLevelPercent == 0) {
    Serial.println("[FEED] Rejected: EMPTY");

    printLcdLine(0, "Feed rejected");
    printLcdLine(1, "Hopper EMPTY");

    publishFeedState(source, portion, "REJECTED_EMPTY");

    return;
  }
  unsigned long now = millis(); // Lấy thời gian hoạt động hiện tại của ESP32.
  if (hasFedOnce && now - lastFeedTime < FEED_COOLDOWN_MS) { // Kiểm tra lệnh mới có đến quá sớm sau lần cho ăn trước hay không.
    unsigned long remainingSeconds = (FEED_COOLDOWN_MS - (now - lastFeedTime) + 999) / 1000; // Tính số giây còn lại trước khi có thể cho ăn tiếp.
    Serial.print("[FEED] Rejected: TOO_SOON, wait "); // In lý do lệnh bị từ chối do anti-overfeeding.
    Serial.print(remainingSeconds); // In số giây cần chờ thêm.
    Serial.println(" s"); // Hoàn thành dòng log anti-overfeeding.
    printLcdLine(0, "Feed rejected"); // Hiển thị thông báo lệnh feed bị từ chối trên LCD.
    printLcdLine(1, "Wait " + String(remainingSeconds) + " sec"); // Hiển thị thời gian còn phải chờ trên LCD.
    publishFeedState(source, portion, "REJECTED_TOO_SOON"); // Publish trạng thái từ chối để Node-RED lưu vào history.
    return; // Dừng hàm và không cho servo hoạt động.
  } // Kết thúc kiểm tra anti-overfeeding.
  Serial.print("[FEED] Start portion "); // In thông báo bắt đầu một lần cho ăn hợp lệ.
  Serial.print(portion); // In tên khẩu phần S, M hoặc L.
  Serial.print(" from "); // In phần nối mô tả nguồn phát lệnh.
  Serial.println(source); // In nguồn lệnh MQTT hoặc BUTTON.
  printLcdLine(0, "Feeding " + portion); // Hiển thị khẩu phần đang được cấp trên LCD.
  printLcdLine(1, "Source: " + source); // Hiển thị nguồn lệnh cho ăn trên LCD.
  feedServo.write(SERVO_OPEN_ANGLE); // Quay servo đến góc mở để thức ăn chảy xuống.
  delay(openTime); // Giữ cửa xả mở theo thời gian của khẩu phần S, M hoặc L.
  feedServo.write(SERVO_CLOSED_ANGLE); // Đưa servo về góc đóng sau khi đủ thời gian khẩu phần.
  delay(300); // Chờ ngắn để servo có thời gian trở lại vị trí đóng ổn định.
  lastFeedTime = millis(); // Ghi lại thời điểm hoàn thành lần cho ăn để áp dụng cooldown cho lệnh tiếp theo.
  hasFedOnce = true; // Đánh dấu hệ thống đã có ít nhất một lần cho ăn thành công.
  Serial.println("[FEED] SUCCESS"); // In kết quả cho ăn thành công lên Serial Monitor.
  printLcdLine(0, "Feed success"); // Hiển thị kết quả thành công trên dòng đầu LCD.
  printLcdLine(1, "Portion: " + portion); // Hiển thị khẩu phần vừa cấp trên dòng thứ hai LCD.
  publishFeedState(source, portion, "SUCCESS"); // Publish kết quả thành công để Node-RED tạo Feeding History.
} // Kết thúc hàm requestFeed.

void mqttCallback(char* topic, byte* payload, unsigned int length) { // Hàm được gọi tự động khi ESP32 nhận bản tin từ topic đã subscribe.
  String message = ""; // Tạo chuỗi rỗng để ghép các byte payload MQTT thành văn bản.
  for (unsigned int i = 0; i < length; i++) message += (char)payload[i]; // Chuyển từng byte MQTT thành ký tự và nối vào chuỗi message.
  Serial.print("[MQTT] Received on "); // In nhãn báo ESP32 vừa nhận một bản tin MQTT.
  Serial.print(topic); // In topic vừa nhận để dễ debug.
  Serial.print(": "); // In dấu phân cách giữa topic và payload.
  Serial.println(message); // In payload MQTT nhận được.
  if (String(topic) == TOPIC_FEED_COMMAND) requestFeed(message, "MQTT"); // Nếu đúng topic cmd/feed thì dùng payload S/M/L để yêu cầu cho ăn.
} // Kết thúc hàm mqttCallback.

void reconnectMqttIfNeeded() { // Hàm thử kết nối MQTT theo chu kỳ nhưng không chặn toàn bộ chương trình.
  if (mqttClient.connected()) return; // Nếu MQTT đang kết nối bình thường thì không cần làm gì thêm.
  unsigned long now = millis(); // Lấy thời gian hiện tại để kiểm tra chu kỳ reconnect.
  if (now - lastMqttReconnectTime < MQTT_RECONNECT_INTERVAL_MS) return; // Nếu chưa đủ 5 giây từ lần thử trước thì tạm thời bỏ qua.
  lastMqttReconnectTime = now; // Cập nhật thời điểm thử reconnect mới nhất.
  String clientId = "N05-PetFeeder-" + String(random(0xffff), HEX); // Tạo client ID có phần ngẫu nhiên để giảm khả năng trùng trên public broker.
  Serial.print("[MQTT] Connecting as "); // In thông báo bắt đầu kết nối MQTT.
  Serial.println(clientId); // In client ID đang được dùng.
  if (mqttClient.connect(clientId.c_str())) { // Thử kết nối đến MQTT Broker bằng client ID vừa tạo.
    Serial.println("[MQTT] Connected"); // Báo kết nối MQTT thành công.
    mqttClient.subscribe(TOPIC_FEED_COMMAND); // Subscribe topic cmd/feed để nhận lệnh S, M hoặc L từ Node-RED.
    Serial.print("[MQTT] Subscribed: "); // In nhãn topic vừa được subscribe.
    Serial.println(TOPIC_FEED_COMMAND); // In tên topic downlink để kiểm tra cấu hình Node-RED.
  } else { // Xử lý khi lần kết nối MQTT hiện tại thất bại.
    Serial.print("[MQTT] Failed, state = "); // In mã lỗi kết nối của PubSubClient.
    Serial.println(mqttClient.state()); // In giá trị state để hỗ trợ debug khi broker không kết nối được.
  } // Kết thúc xử lý kết quả kết nối MQTT.
} // Kết thúc hàm reconnectMqttIfNeeded.

void publishStockTelemetry(float distanceCm, int foodLevelPercent) { // Hàm gửi dữ liệu cảm biến lên MQTT cho Node-RED Dashboard.
  bool lowStock = foodLevelPercent <= LOW_STOCK_THRESHOLD_PERCENT; // Xác định LOW_STOCK từ Estimated Food Level và threshold 25%.
  String statusText;
  if (foodLevelPercent == 0) {
    statusText = "EMPTY";
  } 
  else if (lowStock) {
    statusText = "LOW_STOCK";
  } 
  else {
    statusText = "NORMAL";
  }
  String payload = "{\"distanceCm\":" + String(distanceCm, 1) + ",\"foodLevelPercent\":" + String(foodLevelPercent) + ",\"status\":\"" + statusText + "\"}"; // Tạo JSON telemetry gồm khoảng cách, mức ước lượng và trạng thái.
  if (mqttClient.connected()) mqttClient.publish(TOPIC_STOCK, payload.c_str()); // Chỉ publish telemetry khi MQTT đang kết nối.
  Serial.print("[STOCK] "); // In nhãn telemetry cảm biến ra Serial Monitor.
  Serial.println(payload); // In JSON telemetry để đối chiếu với dữ liệu Node-RED nhận được.
  digitalWrite(LED_PIN, lowStock ? HIGH : LOW); // Bật LED khi LOW_STOCK và tắt LED khi mức thức ăn bình thường.
  printLcdLine(0, "Food: " + String(foodLevelPercent) + "%"); // Hiển thị Estimated Food Level trên dòng đầu LCD.
  if (foodLevelPercent == 0) {
    printLcdLine(1, "Status: EMPTY");
  }
  else if (lowStock) {
    printLcdLine(1, "LOW STOCK");
  }
  else {
    printLcdLine(1, "Status: NORMAL");
  }
  if (!hasPublishedStockState || statusText != lastStockStatus) { // Chỉ phát alert khi khởi động hoặc khi trạng thái NORMAL/LOW_STOCK thay đổi.
    if (mqttClient.connected()) mqttClient.publish(TOPIC_ALERT, statusText.c_str()); // Publish alert để Node-RED hiển thị cảnh báo nhưng không khóa servo.
    Serial.print("[ALERT] "); // In nhãn thông báo thay đổi trạng thái stock.
    Serial.println(statusText); // In trạng thái NORMAL hoặc LOW_STOCK mới nhất.
    lastStockStatus = statusText; // Ghi nhớ trạng thái hiện tại để tránh publish alert lặp lại mỗi 2 giây.
    hasPublishedStockState = true; // Đánh dấu trạng thái ban đầu đã được publish ít nhất một lần.
  } // Kết thúc kiểm tra thay đổi trạng thái stock.
} // Kết thúc hàm publishStockTelemetry.

void handleSensor() { // Hàm đọc HC-SR04 định kỳ và cập nhật telemetry, LCD, LED và alert.
  unsigned long now = millis(); // Lấy thời gian hoạt động hiện tại của ESP32.
  if (now - lastSensorTime < SENSOR_INTERVAL_MS) return; // Nếu chưa đủ 2 giây từ lần đo trước thì chưa đo lại.
  lastSensorTime = now; // Cập nhật thời điểm đo cảm biến gần nhất.
  float distanceCm = readDistanceCm(); // Đọc khoảng cách hiện tại từ HC-SR04.
  if (distanceCm < 0) { // Kiểm tra trường hợp cảm biến không nhận được echo hợp lệ.
    Serial.println("[SENSOR] HC-SR04 timeout"); // Báo lỗi timeout cảm biến trên Serial Monitor.
    printLcdLine(0, "Sensor error"); // Hiển thị lỗi cảm biến trên LCD.
    printLcdLine(1, "Check HC-SR04"); // Nhắc kiểm tra kết nối HC-SR04.
    return; // Không tính phần trăm từ một giá trị cảm biến không hợp lệ.
  } // Kết thúc kiểm tra timeout cảm biến.
  int foodLevelPercent = calculateFoodLevelPercent(distanceCm); // Chuyển khoảng cách hiện tại sang Estimated Food Level phần trăm.
  currentFoodLevelPercent = foodLevelPercent;
  publishStockTelemetry(distanceCm, foodLevelPercent); // Gửi telemetry MQTT và cập nhật giao diện cục bộ.
} // Kết thúc hàm handleSensor.

void handleButton() { // Hàm phát hiện nút xanh được nhấn để thực hiện Manual Feed trực tiếp tại thiết bị.
  int currentButtonState = digitalRead(BUTTON_PIN); // Đọc trạng thái hiện tại của nút nhấn.
  unsigned long now = millis(); // Lấy thời gian hiện tại để phục vụ debounce.
  if (previousButtonState == HIGH && currentButtonState == LOW && now - lastButtonPressTime >= BUTTON_DEBOUNCE_MS) { // Chỉ nhận một lần khi nút chuyển từ thả sang nhấn và đã qua thời gian debounce.
    lastButtonPressTime = now; // Ghi lại thời điểm nút vừa được nhận hợp lệ.
    requestFeed("M", "BUTTON"); // Nút vật lý mặc định cấp khẩu phần M và vẫn phải đi qua anti-overfeeding.
  } // Kết thúc xử lý sự kiện nhấn nút.
  previousButtonState = currentButtonState; // Lưu trạng thái nút cho vòng lặp tiếp theo.
} // Kết thúc hàm handleButton.

void setup() { // Hàm setup chạy đúng một lần khi ESP32 khởi động hoặc reset.
  Serial.begin(115200); // Mở Serial Monitor ở tốc độ 115200 baud để theo dõi log.
  Serial.println("=== N05 PET FEEDER V2 LITE ==="); // In tên phiên bản firmware để tránh nhầm với V1 hoặc V2 cũ.
  pinMode(TRIG_PIN, OUTPUT); // Cấu hình chân TRIG HC-SR04 là ngõ ra.
  pinMode(ECHO_PIN, INPUT); // Cấu hình chân ECHO HC-SR04 là ngõ vào.
  pinMode(LED_PIN, OUTPUT); // Cấu hình LED cảnh báo là ngõ ra.
  pinMode(BUTTON_PIN, INPUT_PULLUP); // Cấu hình nút với điện trở kéo lên nội bộ; nhấn nút sẽ đọc LOW.
  digitalWrite(LED_PIN, LOW); // Đảm bảo LED tắt khi hệ thống vừa khởi động.
  feedServo.attach(SERVO_PIN); // Gắn đối tượng servo vào GPIO 13.
  feedServo.write(SERVO_CLOSED_ANGLE); // Đưa servo về vị trí đóng ngay khi khởi động.
  lcd.init(); // Khởi tạo LCD1602 I2C.
  lcd.backlight(); // Bật đèn nền LCD.
  printLcdLine(0, "Pet Feeder V2L"); // Hiển thị tên phiên bản trên LCD lúc khởi động.
  printLcdLine(1, "Starting..."); // Hiển thị trạng thái khởi động.
  connectWiFi(); // Kết nối ESP32 với mạng Wi-Fi Wokwi-GUEST.
  mqttClient.setServer(MQTT_SERVER, MQTT_PORT); // Khai báo địa chỉ và cổng MQTT Broker cho PubSubClient.
  mqttClient.setCallback(mqttCallback); // Đăng ký hàm callback để xử lý lệnh MQTT nhận được.
  lastMqttReconnectTime = millis() - MQTT_RECONNECT_INTERVAL_MS; // Cho phép hệ thống thử kết nối MQTT ngay trong vòng loop đầu tiên.
  printLcdLine(0, "WiFi connected"); // Báo Wi-Fi đã sẵn sàng trên LCD.
  printLcdLine(1, "MQTT starting"); // Báo firmware chuẩn bị kết nối MQTT Broker.
} // Kết thúc hàm setup.

void loop() { // Hàm loop chạy liên tục trong suốt thời gian ESP32 hoạt động.
  reconnectMqttIfNeeded(); // Duy trì kết nối MQTT và tự thử reconnect khi cần.
  mqttClient.loop(); // Cho PubSubClient xử lý bản tin đến và duy trì phiên MQTT.
  handleSensor(); // Đọc mức thức ăn, publish telemetry và xử lý LOW_STOCK theo chu kỳ.
  handleButton(); // Kiểm tra nút vật lý để hỗ trợ cho ăn thủ công tại thiết bị.
} // Kết thúc hàm loop.
