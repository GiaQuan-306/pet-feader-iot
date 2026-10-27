const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const flows=JSON.parse(fs.readFileSync('flows.json','utf8'));
const src=fs.readFileSync('src/controller.js','utf8');
assert.equal(flows.find(n=>n.id==='1cadaa7215fb4a50').func,src);
const ids=new Set(flows.map(n=>n.id));
assert.equal(ids.size,flows.length,'No duplicate node IDs');
for(const n of flows) {
 for(const output of n.wires || []) for(const id of output) assert(ids.has(id),`Dangling wire ${id}`);
 if(n.type==='function') new Function('msg','flow','context','node','env',n.func);
}
let now=Date.parse('2026-10-27T00:00:00Z');
const data=new Map(),local=new Map();
const store=m=>({get:k=>m.get(k),set:(k,v)=>m.set(k,v)});
class Clock extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return now;} }
const run=(topic,payload)=>vm.runInNewContext('(function(){'+src+'})()',{
 msg:{topic,payload},flow:store(data),context:store(local),node:{status(){}},Date:Clock,Intl,Math
});
function fresh(extra={}) {data.set('lastStock',{at:now,level:80,cooldownSeconds:10,busy:false,sensorValid:true,...extra});}
function result(r){return r[1]?.[0]?.payload;}
fresh();
assert.equal(result(run('manual')).reason,'SELECT_PORTION_FIRST');
run('select','S'); let r=run('manual');
const first=JSON.parse(r[0][0].payload);
assert.equal(first.portion,'S'); assert(data.get('pendingFeed'));
assert.equal(result(run('manual')).reason,'SELECT_PORTION_FIRST');
run('select','L'); assert.equal(result(run('manual')).reason,'COMMAND_PENDING');
run('state',{event:'FEED',commandId:'unrelated',result:'REJECTED_BUSY'}); assert(data.get('pendingFeed'));
run('state',{event:'FEED',commandId:first.commandId,result:'STARTED'}); assert(data.get('pendingFeed'));
run('state',{event:'FEED',commandId:first.commandId,result:'SUCCESS'}); assert.equal(data.get('pendingFeed'),null);
run('select','M'); assert.equal(result(run('manual')).reason,'TOO_SOON');
now+=10000; fresh(); run('select','M'); assert(run('manual')[0]);
run('unlock'); assert.equal(data.get('pendingFeed'),null);
assert.equal(result(run('cooldown',0)).result,'BLOCKED');
assert.equal(result(run('cooldown','10')).result,'BLOCKED');
assert.equal(result(run('cooldown',1.5)).result,'BLOCKED');
assert.equal(result(run('cooldown',86401)).result,'BLOCKED');
assert.equal(run('cooldown',30)[0][0].payload,'30');
now+=31000; fresh(); run('select','S'); assert.equal(result(run('manual')).reason,'CONFIG_NOT_CONFIRMED');
fresh({cooldownSeconds:30}); run('select','S'); assert(run('manual')[0]); run('unlock');
now+=31000; fresh({cooldownSeconds:30,level:0}); run('select','S'); assert.equal(result(run('manual')).reason,'EMPTY');
fresh({cooldownSeconds:30,busy:true}); run('select','S'); assert.equal(result(run('manual')).reason,'DEVICE_BUSY');
fresh({cooldownSeconds:30,at:now-10001}); run('select','S'); assert.equal(result(run('manual')).reason,'NO_FRESH_TELEMETRY');
assert.equal(result(run('schedule',[{time:'25:00',portion:'S'}])).reason,'INVALID_SCHEDULE');
assert.equal(result(run('schedule',[{time:'07:00',portion:'S'},{time:'07:00',portion:'L'}])).reason,'INVALID_SCHEDULE');
assert.equal(result(run('schedule',[{time:'07:00',portion:''}])).reason,'INVALID_SCHEDULE');
run('schedule',[{time:'07:00',portion:'L'}]);
now=Date.parse('2026-10-28T00:00:00Z'); fresh({cooldownSeconds:30});
r=run('tick'); assert.equal(JSON.parse(r[0][0].payload).source,'SCHEDULER');
run('state',{event:'FEED',commandId:JSON.parse(r[0][0].payload).commandId,result:'REJECTED_EMPTY'});
assert.equal(run('tick')[0],null,'Same slot never replayed within its minute');
run('schedule',[]); assert(Object.values(data.get('feederConfig').weeklySchedule).every(s=>s.length===0));
fresh({cooldownSeconds:30}); run('select','M'); r=run('state',{event:'MANUAL_REQUEST'}); assert.equal(JSON.parse(r[0][0].payload).source,'BUTTON');
assert.equal(result(run('state',{event:'MANUAL_REQUEST'})).reason,'SELECT_PORTION_FIRST');
// Confirm extended telemetry properties survive the real validation function.
const stockFn=new Function('msg','flow','env','node',flows.find(n=>n.id==='f2535502317546e4').func);
stockFn({payload:{distanceCm:10,foodLevelPercent:75,cooldownSeconds:30,busy:false,sensorValid:true}},store(data),{get:()=>undefined},{warn(){}});
assert.equal(data.get('lastStock').cooldownSeconds,30);
// Upgrade persisted daily settings without losing the user's existing schedule.
data.clear();local.clear();data.set('feederConfig',{cooldownSeconds:10,schedule:[{time:'07:00',portion:'S'}]});
run('inspect');
assert.equal(Object.keys(data.get('feederConfig').weeklySchedule).length,7);
assert.equal(data.get('feederConfig').schedule,undefined);
run('schedule/1',[{time:'07:00',portion:'L'}]);
assert.equal(data.get('feederConfig').weeklySchedule['2'][0].portion,'S','Editing Monday must not change Tuesday');
// Separate portions for each weekday; Wednesday and Sunday are rest days.
const portions=['S','M',null,'L','S','M',null];
portions.forEach((p,i)=>run('schedule/'+(i+1),p?[{time:'07:00',portion:p}]:[]));
const prior=JSON.stringify(data.get('feederConfig').weeklySchedule);
assert.equal(result(run('schedule/2',[{time:'07:00',portion:'S'},{time:'07:00',portion:'L'}])).reason,'INVALID_SCHEDULE');
assert.equal(JSON.stringify(data.get('feederConfig').weeklySchedule),prior,'Invalid update leaves the entire week intact');
for(let i=0;i<7;i++) {
 now=Date.UTC(2026,9,26+i,0,0); // 07:00 Vietnam, Monday through Sunday.
 data.delete('pendingFeed');data.delete('lastFeedSuccess');fresh();
 r=run('tick');
 if(portions[i]) {
  assert.equal(JSON.parse(r[0][0].payload).portion,portions[i],`Weekday ${i+1}`);
  assert.equal(run('tick')[0],null,'No duplicate in the same minute');
 } else assert.equal(r[0],null,`Rest day ${i+1} must not feed`);
}
// The schedule repeats the next week even at the same time.
now=Date.UTC(2026,10,2,0,0);data.delete('pendingFeed');fresh();
assert.equal(JSON.parse(run('tick')[0][0].payload).portion,'S');
// Day boundary uses Vietnam time: Sunday 17:00 UTC is Monday 00:00 locally.
run('schedule/1',[{time:'00:00',portion:'L'}]);
now=Date.parse('2026-11-08T16:59:00Z');data.delete('pendingFeed');fresh();
assert.equal(run('tick')[0],null);
now=Date.parse('2026-11-08T17:00:00Z');fresh();
r=run('tick');assert.equal(JSON.parse(r[0][0].payload).portion,'L');
// Explicitly disabling one day keeps all other days and manual feeding available.
run('schedule/1',[]);assert.equal(data.get('feederConfig').weeklySchedule['2'][0].portion,'M');
data.delete('pendingFeed');run('select','M');assert(run('manual')[0]);
const weeklyControls=flows.filter(n=>/^set_schedule_[1-7]$/.test(n.id));
assert.equal(weeklyControls.length,7);assert(!flows.some(n=>n.id==='set_schedule'));
for(const n of weeklyControls) assert.equal(n.topic,'schedule/'+n.id.slice(-1));
console.log('PASS: flow structure, manual selection, concurrency/ACK/cooldown guards, legacy migration, seven independent weekdays, rest days, weekly recurrence, Vietnam midnight, schedule validation and physical request.');
