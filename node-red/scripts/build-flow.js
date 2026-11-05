const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, "..");
const f = JSON.parse(fs.readFileSync(path.join(root, "flows.json"), "utf8"));
// Replace generated controls when rebuilding, preserving the original logging nodes.
const generated = [
  "control_state_route",
  "select_S",
  "select_M",
  "select_L",
  "manual_feed",
  "set_cooldown",
  "set_schedule",
  "control_tick",
  "control_inspect",
  "control_unlock",
];
generated.push(
  ...Array.from({ length: 7 }, (_, i) => "set_schedule_" + (i + 1)),
);
for (let i = f.length - 1; i >= 0; i--)
  if (generated.includes(f[i].id)) f.splice(i, 1);
const get = (id) => f.find((n) => n.id === id);
const controller = get("1cadaa7215fb4a50");
controller.name = "Điều khiển · chọn / lịch / anti-overfeed";
controller.func = fs
  .readFileSync(path.join(root, "src/controller.js"), "utf8")
  .replace(/\r\n?/g, "\n");
controller.outputs = 3;
controller.initialize =
  "context.set('selection',null); context.set('configSync',null); flow.set('lastStock',null);";
controller.wires = [
  ["2b00a85dd4004948"],
  ["54414551b74c4845"],
  ["c18fa092f71c4ce8", "9aa4866e608e45c9"],
];
controller.x = 720;
controller.y = 800;
get("2b00a85dd4004948").topic = "";
get("2b00a85dd4004948").retain = "false";
get("2b00a85dd4004948").name = "MQTT OUT · Feed / Config (không retain)";
get("c18fa092f71c4ce8").name = "Điều khiển / kết quả / cấu hình";
const stock = get("f2535502317546e4");
stock.func = stock.func.replace(
  /flow\.set\('lastStock',\{[^\n]+/,
  "flow.set('lastStock',{level:p.foodLevelPercent,distanceCm:p.distanceCm,status:status,at:nowMs,cooldownSeconds:p.cooldownSeconds,busy:p.busy,sensorValid:p.sensorValid});",
);
const state = get("9aa4866e608e45c9");
state.func = `// Only ACKs accepted by the controller reach Feeding History.
const p = msg.payload;
if (!p || p.event !== 'FEED') return [null,null];
if (typeof p.source !== 'string' || typeof p.portion !== 'string' ||
    typeof p.result !== 'string' || typeof p.commandId !== 'string') {
    node.warn('Invalid FEED state; ignored');
    return [null,null];
}
const now = new Date();
const entry = {timestamp:now.toISOString(),
    localTime:now.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}),
    event:'FEED',source:p.source,portion:p.portion,result:p.result,
    commandId:p.commandId,slot:p.slot || '',late:p.late === true};
return [{payload:entry},{payload:{...entry,event:'FEED_STATE'}}];`;
// Correlate raw state before logging; ignored/duplicate ACKs stay in Event Log.
get("bcda8c62a16b48b2").wires[0] = ["control_state_route"];
f.push({
  id: "control_state_route",
  type: "change",
  z: controller.z,
  name: "State → controller",
  rules: [{ t: "set", p: "topic", pt: "msg", to: "state", tot: "str" }],
  x: 460,
  y: 370,
  wires: [[controller.id]],
});
const remove = [
  "90ba07325a104d71",
  "6278ba1df70f45e0",
  "76e0bccffa1c43c7",
  "4cf144a280a24bbb",
];
for (let i = f.length - 1; i >= 0; i--)
  if (remove.includes(f[i].id)) f.splice(i, 1);
get("47f23486a20b4559").name =
  "04 · Nút chọn S/M/L → Cho ăn; sửa Inject cấu hình rồi bấm áp dụng";
function inject(id, name, topic, payload, payloadType, y, repeat = "") {
  f.push({
    id,
    type: "inject",
    z: controller.z,
    name,
    props: [{ p: "payload" }, { p: "topic", vt: "str" }],
    repeat,
    crontab: "",
    once: repeat !== "",
    onceDelay: 2,
    topic,
    payload,
    payloadType,
    x: 230,
    y,
    wires: [[controller.id]],
  });
}
["S", "M", "L"].forEach((p, i) =>
  inject("select_" + p, "Chọn " + p, "select", p, "str", 610 + i * 40),
);
inject(
  "manual_feed",
  "CHO ĂN · cần chọn lại mỗi lần",
  "manual",
  "",
  "str",
  740,
);
inject(
  "set_cooldown",
  "ÁP DỤNG thời gian chờ (giây)",
  "cooldown",
  "10",
  "num",
  790,
);
const dayNames = [
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
  "Chủ nhật",
];
dayNames.forEach((name, i) => {
  const sample = [2, 6].includes(i)
    ? []
    : [
        { time: "07:00", portion: "S" },
        { time: "18:00", portion: "M" },
      ];
  inject(
    "set_schedule_" + (i + 1),
    "LƯU lịch " + name + " (JSON)",
    "schedule/" + (i + 1),
    JSON.stringify(sample),
    "json",
    840 + i * 50,
  );
  f[f.length - 1].info =
    "Chỉ thay lịch ngày này. Payload [] để nghỉ; mỗi mục gồm time HH:mm và portion S/M/L. Done → Deploy → bấm Inject để lưu. Lịch lặp hằng tuần theo giờ Việt Nam.";
});
inject(
  "control_tick",
  "Scheduler tuần · mỗi giây",
  "tick",
  "",
  "str",
  1190,
  "1",
);
inject(
  "control_inspect",
  "XEM cấu hình / lựa chọn / trạng thái",
  "inspect",
  "",
  "str",
  1240,
);
inject(
  "control_unlock",
  "MỞ KHÓA sau khi kiểm tra ACK bị mất",
  "unlock",
  "",
  "str",
  1290,
);
const positions = {
  "47f23486a20b4559": [430, 555],
  "2b00a85dd4004948": [1140, 760],
  c18fa092f71c4ce8: [1140, 840],
  a03890db78994be8: [290, 1400],
  "76662ab373aa4d60": [230, 1450],
  "4eefa215f2c044a0": [570, 1450],
  "771558d1dddb49fd": [230, 1530],
  e2406b6f91eb4bc8: [570, 1530],
  "2bad7a9ee40641e3": [300, 1620],
  "54414551b74c4845": [1090, 1720],
  "0deb1300249c4b6f": [1410, 1720],
  "5fa98b5fd6fb4956": [230, 1800],
  "063b05d45e5e4bc9": [570, 1800],
};
for (const [id, [x, y]] of Object.entries(positions))
  Object.assign(get(id), { x, y });
get("9b23ee9d4b484e86").info =
  "Điều khiển bằng nút Inject trong editor. Xem README. Cần firmware V3 đi kèm; không cần Dashboard. Có 7 nút LƯU lịch riêng T2–CN. Ngày để [] không tự cho ăn. Bản cài mới có lịch rỗng đến khi bấm lưu; nâng cấp context cũ giữ lịch hằng ngày cho cả tuần.";
fs.writeFileSync(
  path.join(root, "flows.json"),
  JSON.stringify(f, null, 2) + "\n",
);
