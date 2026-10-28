// Compile and run the ACTUAL requestFeed/handleFeeding bodies with hardware stubs.
// This verifies control logic on the host; it is not an ESP32 firmware build.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  cp = require("node:child_process"),
  assert = require("node:assert/strict");
const source = fs
  .readFileSync(path.resolve(__dirname, "../../wokwi/sketch.ino"), "utf8")
  .replace(/\r\n?/g, "\n");
const bodies = source.slice(
  source.indexOf("unsigned long getPortionOpenTime("),
  source.indexOf("void mqttCallback("),
);
const harness =
  String.raw`
#include <string>
#include <vector>
#include <cassert>
#include <iostream>
#include <cstdint>
struct String:std::string {
 using std::string::string;
 String(const std::string& s):std::string(s){}
 String substring(size_t p) const {return substr(p);}
};
unsigned long clockMs=20000;
unsigned long millis(){return clockMs;}
unsigned long PORTION_S_MS=500,PORTION_M_MS=1000,PORTION_L_MS=1500;
unsigned long lastValidSensorTime=20000,lastFeedTime=0,feedCooldownMs=10000;
unsigned long feedStageAt=0,activeOpenMs=0;
bool feeding=false,servoClosing=false,hasFedOnce=false;
int currentFoodLevelPercent=80;
String activePortion,activeSource,activeCommandId,recentCommandIds[32];
unsigned int recentIndex=0;
const int SERVO_OPEN_ANGLE=90,SERVO_CLOSED_ANGLE=0;
struct Servo {int angle=0;int opens=0;void write(int a){angle=a;if(a==90)opens++;}} feedServo;
std::vector<String> results;
void printLcdLine(int,const String&){}
void publishFeedState(String,String,String result,String = ""){results.push_back(result);}
` +
  bodies +
  String.raw`
int main(){
 requestFeed("S","MANUAL","a"); assert(feeding); assert(feedServo.opens==1);
 requestFeed("L","MANUAL","b"); assert(results.back()=="REJECTED_BUSY"); assert(feedServo.opens==1);
 const auto size=results.size();requestFeed("S","MANUAL","a");assert(results.size()==size);
 clockMs+=499;handleFeeding();assert(feedServo.angle==90);
 clockMs+=1;handleFeeding();assert(feedServo.angle==0);assert(feeding);
 clockMs+=300;handleFeeding();assert(!feeding);assert(results.back()=="SUCCESS");
 lastValidSensorTime=clockMs;requestFeed("M","MANUAL","c");assert(results.back()=="REJECTED_TOO_SOON");
 clockMs+=10000;lastValidSensorTime=clockMs;requestFeed("M","SCHEDULER","d");assert(feeding);
 clockMs+=1000;handleFeeding();clockMs+=300;handleFeeding();assert(!feeding);
 feedCooldownMs=30000;clockMs+=10000;lastValidSensorTime=clockMs;
 requestFeed("S","MANUAL","e");assert(results.back()=="REJECTED_TOO_SOON");
 clockMs+=20000;lastValidSensorTime=clockMs;
 currentFoodLevelPercent=0;requestFeed("S","MANUAL","f");assert(results.back()=="REJECTED_EMPTY");
 currentFoodLevelPercent=-1;requestFeed("S","MANUAL","g");assert(results.back()=="REJECTED_SENSOR");
 currentFoodLevelPercent=80;lastValidSensorTime=clockMs-6001;
 requestFeed("S","MANUAL","h");assert(results.back()=="REJECTED_SENSOR");
 lastValidSensorTime=clockMs;requestFeed("X","MANUAL","i");assert(results.back()=="REJECTED_INVALID_PORTION");
 requestFeed("S","MANUAL","");assert(results.back()=="REJECTED_INVALID_COMMAND");
 requestFeed("L","MANUAL","j");assert(feeding);assert(activeOpenMs==1500);
 std::cout << "PASS: firmware busy lock, duplicate commands, servo timing, cooldown, empty/unknown/stale sensor, explicit portion and ID.\n";
}
`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petfeeder-test-"));
const cpp = path.join(dir, "test.cpp"),
  exe = path.join(dir, process.platform === "win32" ? "test.exe" : "test");
fs.writeFileSync(cpp, harness);
try {
  const build = cp.spawnSync("g++", ["-std=c++17", cpp, "-o", exe], {
    encoding: "utf8",
  });
  assert.equal(build.status, 0, build.error?.message || build.stderr);
  const run = cp.spawnSync(exe, [], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  process.stdout.write(run.stdout);
} finally {
  for (const f of [cpp, exe]) if (fs.existsSync(f)) fs.unlinkSync(f);
  fs.rmdirSync(dir);
}
