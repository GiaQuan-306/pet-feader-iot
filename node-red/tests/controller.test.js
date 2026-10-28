const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const flows=JSON.parse(fs.readFileSync(path.join(root,'flows.json'),'utf8'));
const src=fs.readFileSync(path.join(root,'src/controller.js'),'utf8').replace(/\r\n?/g,'\n');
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
console.log('PASS: existing flow, manual, firmware guard and seven-day scheduler regressions.');

const feedCommands=r=>(r[0] || []).filter(m=>m.topic.endsWith('/cmd/feed'));
const configCommands=r=>(r[0] || []).filter(m=>m.topic.endsWith('/cmd/config'));
const eventOf=(r,name)=>(r[1] || []).map(m=>m.payload).find(p=>p.result===name);
const copy=value=>JSON.parse(JSON.stringify(value));
let scenarios=0;
function scenario(name,test) {
 data.clear();local.clear();now=Date.parse('2026-10-28T00:00:00Z');
 run('inspect');fresh();
 try {test();scenarios++;} catch(error) {error.message=name+': '+error.message;throw error;}
}
function manual(portion='S',button=false) {run('select',portion);return run(button?'state':'manual',button?{event:'MANUAL_REQUEST'}:undefined);}
function pendingCommand(r) {return JSON.parse(feedCommands(r)[0].payload);}
function restart() {
 const persisted=copy([...data]);data.clear();local.clear();
 for(const [key,value] of persisted) data.set(key,value);
 new Function('flow','context',flows.find(n=>n.id==='1cadaa7215fb4a50').initialize)(store(data),store(local));
}

scenario('Increasing cooldown rejects conflicts without modifying the saved config',()=>{
 run('cooldown',1800);
 const meals=[{time:'07:00',portion:'S'},{time:'12:00',portion:'M'},{time:'18:00',portion:'L'}];
 assert(eventOf(run('schedule',meals),'SCHEDULE_SAVED'));
 const before=JSON.stringify(data.get('feederConfig'));
 const r=run('cooldown',21600),conflict=eventOf(r,'BLOCKED');
 assert.equal(conflict.reason,'SCHEDULE_COOLDOWN_CONFLICT');
 assert.equal(conflict.previous.time,'07:00');assert.equal(conflict.next.time,'12:00');
 assert.equal(conflict.gapSeconds,18000);assert(conflict.requiredSeconds>21600);
 assert.equal(JSON.stringify(data.get('feederConfig')),before);assert.equal(r[0],null);
});
scenario('Editing a schedule rejects conflicts with the current cooldown',()=>{
 run('cooldown',21600);run('schedule/3',[{time:'07:00',portion:'S'}]);
 const before=JSON.stringify(data.get('feederConfig'));
 const r=run('schedule/3',[{time:'07:00',portion:'S'},{time:'12:00',portion:'L'}]);
 assert.equal(eventOf(r,'BLOCKED').reason,'SCHEDULE_COOLDOWN_CONFLICT');
 assert.equal(JSON.stringify(data.get('feederConfig')),before);
});
for(const [previousDay,nextDay] of [['1','2'],['7','1']]) scenario('Day boundary '+previousDay+' -> '+nextDay,()=>{
 run('cooldown',1800);run('schedule/'+previousDay,[{time:'23:50',portion:'L'}]);
 const before=JSON.stringify(data.get('feederConfig'));
 const conflict=eventOf(run('schedule/'+nextDay,[{time:'00:10',portion:'S'}]),'BLOCKED');
 assert.equal(conflict.reason,'SCHEDULE_COOLDOWN_CONFLICT');assert.equal(conflict.gapSeconds,1200);
 assert.equal(conflict.previous.day,previousDay);assert.equal(conflict.next.day,nextDay);
 assert.equal(JSON.stringify(data.get('feederConfig')),before);
});
scenario('Rest days and a single weekly meal are valid with a 24 hour cooldown',()=>{
 run('cooldown',86400);
 assert(eventOf(run('schedule/1',[{time:'07:00',portion:'L'}]),'SCHEDULE_SAVED'));
 assert(eventOf(run('schedule/3',[{time:'07:00',portion:'M'}]),'SCHEDULE_SAVED'));
 assert.equal(data.get('feederConfig').weeklySchedule['2'].length,0);
 assert.equal(eventOf(run('schedule',[{time:'07:00',portion:'S'}]),'BLOCKED').reason,'SCHEDULE_COOLDOWN_CONFLICT');
 assert(eventOf(run('schedule/3',[]),'SCHEDULE_SAVED'));
});
scenario('Servo duration and safety allowance participate in conflict detection',()=>{
 run('cooldown',57);
 assert(eventOf(run('schedule/3',[{time:'07:00',portion:'S'},{time:'07:01',portion:'S'}]),'SCHEDULE_SAVED'));
 const conflict=eventOf(run('schedule/3',[{time:'07:00',portion:'L'},{time:'07:01',portion:'S'}]),'BLOCKED');
 assert.equal(conflict.requiredSeconds,60.8);assert.equal(conflict.gapSeconds,60);
 run('schedule/3',[]);run('cooldown',60);
 assert.equal(eventOf(run('schedule/3',[{time:'07:00',portion:'S'},{time:'07:01',portion:'S'}]),'BLOCKED').reason,'SCHEDULE_COOLDOWN_CONFLICT');
});
for(const button of [false,true]) scenario('Manual priority applies to '+(button?'BUTTON':'MANUAL'),()=>{
 run('cooldown',1800);run('schedule/3',[{time:'12:00',portion:'M'}]);
 now=Date.parse('2026-10-28T04:50:00Z');fresh({cooldownSeconds:1800});
 const r=manual('L',button),blocked=eventOf(r,'BLOCKED');
 assert.equal(blocked.reason,'UPCOMING_SCHEDULE_CONFLICT');assert.equal(blocked.nextSchedule.time,'12:00');
 assert.equal(feedCommands(r).length,0);assert.equal(data.get('pendingFeed'),undefined);assert.equal(local.get('selection'),null);
});
scenario('Unprocessed schedule in the current minute has priority',()=>{
 run('schedule/3',[{time:'12:00',portion:'S'}]);
 now=Date.parse('2026-10-28T05:00:20Z');fresh();
 assert.equal(eventOf(manual(),'BLOCKED').reason,'UPCOMING_SCHEDULE_CONFLICT');
 assert.equal(feedCommands(run('tick')).length,1);
});
scenario('Manual priority spans Sunday -> Monday and allows the exact safe boundary',()=>{
 run('cooldown',1800);run('schedule/1',[{time:'00:00',portion:'S'}]);
 now=Date.parse('2026-11-01T16:50:00Z');fresh({cooldownSeconds:1800});
 assert.equal(eventOf(manual(),'BLOCKED').nextSchedule.day,'1');
 now=Date.parse('2026-11-01T16:29:57.200Z');fresh({cooldownSeconds:1800});
 assert.equal(feedCommands(manual()).length,1);
});
scenario('Wrong IDs, malformed results and mismatched payloads cannot complete a command',()=>{
 data.set('lastFeedSuccess',now-10000);
 const command=pendingCommand(manual()),before=copy(data.get('pendingFeed')),last=data.get('lastFeedSuccess');
 for(const ack of [
  {commandId:'unrelated',result:'SUCCESS'},
  {commandId:'unrelated',result:'STARTED'},
  {result:'SUCCESS'},
  {commandId:command.commandId,result:'UNKNOWN'},
  {commandId:command.commandId,result:'REJECTED_UNKNOWN'},
  {commandId:command.commandId,result:'SUCCESS',source:'BUTTON'},
  {commandId:command.commandId,result:'SUCCESS',portion:'L'}
 ]) {
  const r=run('state',{event:'FEED',...ack});assert(eventOf(r,'ACK_IGNORED'));
  assert.equal(JSON.stringify(data.get('pendingFeed')),JSON.stringify(before));assert.equal(data.get('lastFeedSuccess'),last);
  assert(!(r[2] || []).some(m=>m.payload.event==='FEED'));
 }
});
scenario('STARTED duplicates and SUCCESS duplicates are idempotent',()=>{
 const command=pendingCommand(manual());
 run('state',{event:'FEED',...command,result:'STARTED'});const startedAt=data.get('pendingFeed').startedAt;
 now+=100;assert(eventOf(run('state',{event:'FEED',...command,result:'STARTED'}),'ACK_IGNORED'));
 assert.equal(data.get('pendingFeed').startedAt,startedAt);
 run('state',{event:'FEED',...command,result:'SUCCESS'});const completed=data.get('lastFeedSuccess');
 now+=100;assert(eventOf(run('state',{event:'FEED',...command,result:'SUCCESS'}),'ACK_IGNORED'));
 assert.equal(data.get('lastFeedSuccess'),completed);assert.equal(data.get('pendingFeed'),null);
 now+=10000;fresh();const next=pendingCommand(manual());
 run('state',{event:'FEED',...command,result:'SUCCESS'});
 assert.equal(data.get('pendingFeed').commandId,next.commandId);assert.equal(data.get('lastFeedSuccess'),completed);
});
scenario('All documented rejection states terminate only the matching command',()=>{
 for(const result of ['REJECTED_BUSY','REJECTED_TOO_SOON','REJECTED_SENSOR','REJECTED_EMPTY','REJECTED_INVALID_PORTION','REJECTED_INVALID_COMMAND']) {
  const command=pendingCommand(manual());
  const r=run('state',{event:'FEED',...command,result});
  assert.equal(data.get('pendingFeed'),null);assert.equal(data.get('lastFeedSuccess'),undefined);
  assert((r[2] || []).some(m=>m.payload.result===result && m.payload.event==='FEED'));
 }
});
scenario('Timeout is logged once, never retries feeding and accepts a late matching ACK',()=>{
 const command=pendingCommand(manual());now+=16000;fresh();
 let r=run('tick');assert(eventOf(r,'ACK_TIMEOUT'));assert.equal(feedCommands(r).length,0);
 now+=1000;fresh();r=run('tick');assert(!eventOf(r,'ACK_TIMEOUT'));assert.equal(feedCommands(r).length,0);
 assert.equal(data.get('pendingFeed').commandId,command.commandId);
 r=run('state',{event:'FEED',...command,result:'SUCCESS'});
 assert.equal(data.get('pendingFeed'),null);assert.equal(data.get('lastFeedSuccess'),now);
 assert((r[2] || []).some(m=>m.payload.event==='FEED' && m.payload.late===true));
});
scenario('An ACK after explicit unlock cannot change the cooldown baseline',()=>{
 const command=pendingCommand(manual());now+=16000;fresh();run('unlock');const unlocked=data.get('lastFeedSuccess');
 now+=1000;run('state',{event:'FEED',...command,result:'SUCCESS'});
 assert.equal(data.get('lastFeedSuccess'),unlocked);assert.equal(data.get('pendingFeed'),null);
});
scenario('Firmware rejection of a scheduled command emits SCHEDULE_SKIPPED once',()=>{
 run('schedule/3',[{time:'07:00',portion:'S'}]);const command=pendingCommand(run('tick'));
 const r=run('state',{event:'FEED',...command,result:'REJECTED_TOO_SOON'});
 const skipped=eventOf(r,'SCHEDULE_SKIPPED');assert.equal(skipped.event,'SCHEDULE_SKIPPED');
 assert.equal(skipped.slot,'2026-10-28|07:00');assert.equal(skipped.reason,'REJECTED_TOO_SOON');
 assert(!eventOf(run('state',{event:'FEED',...command,result:'REJECTED_TOO_SOON'}),'SCHEDULE_SKIPPED'));
 assert.equal(feedCommands(run('tick')).length,0);
});
for(const reason of ['EMPTY','NO_FRESH_TELEMETRY','CONFIG_NOT_CONFIRMED','DEVICE_BUSY','COMMAND_PENDING','TOO_SOON']) scenario('Skipped slot does not retry after '+reason,()=>{
 run('schedule/3',[{time:'07:00',portion:'S'}]);
 if(reason==='EMPTY') fresh({level:0});
 if(reason==='NO_FRESH_TELEMETRY') fresh({at:now-10001});
 if(reason==='CONFIG_NOT_CONFIRMED') fresh({cooldownSeconds:30});
 if(reason==='DEVICE_BUSY') fresh({busy:true});
 if(reason==='COMMAND_PENDING') data.set('pendingFeed',{commandId:'existing',at:now,origin:'MANUAL',portion:'S'});
 if(reason==='TOO_SOON') data.set('lastFeedSuccess',now);
 const r=run('tick');assert.equal(feedCommands(r).length,0);
 assert.equal(eventOf(r,'SCHEDULE_SKIPPED').reason,reason);
 data.delete('pendingFeed');data.delete('lastFeedSuccess');fresh();
 assert.equal(feedCommands(run('tick')).length,0);assert(!eventOf(run('tick'),'SCHEDULE_SKIPPED'));
 now+=60000;fresh();assert.equal(feedCommands(run('tick')).length,0);
});
scenario('Unsafe legacy config is reported and cannot silently run incompatible slots',()=>{
 data.set('feederConfig',{cooldownSeconds:21600,weeklySchedule:{'3':[{time:'07:00',portion:'S'},{time:'12:00',portion:'S'}]}});
 fresh({cooldownSeconds:21600});const r=run('tick');
 assert.equal(feedCommands(r).length,0);assert.equal(eventOf(r,'SCHEDULE_SKIPPED').reason,'SCHEDULE_COOLDOWN_CONFLICT');
 assert(run('inspect')[2][0].payload.scheduleConflict);
});
scenario('Configuration retries are throttled, stop on confirmation and resume after stale telemetry',()=>{
 fresh({cooldownSeconds:30});assert.equal(configCommands(run('tick')).length,1);
 for(let i=0;i<4;i++) {now+=1000;assert.equal(configCommands(run('tick')).length,0);}
 now+=1000;assert.equal(configCommands(run('tick')).length,1);
 fresh();let r=run('tick');assert.equal(configCommands(r).length,0);assert(eventOf(r,'CONFIG_SYNCED'));
 assert(!eventOf(run('tick'),'CONFIG_SYNCED'));
 now+=10001;r=run('tick');assert.equal(configCommands(r).length,1);assert(eventOf(r,'CONFIG_SYNC_PENDING'));
 assert.equal(configCommands(run('tick')).length,0);
 // A new target must not be delayed by a retry timer for the old target.
 assert.equal(configCommands(run('cooldown',31))[0].payload,'31');
});
scenario('Restart retains completed slots and config but discards selection and telemetry',()=>{
 run('cooldown',30);run('schedule/3',[{time:'07:00',portion:'M'}]);fresh({cooldownSeconds:30});
 const command=pendingCommand(run('tick'));run('state',{event:'FEED',...command,result:'SUCCESS'});run('select','L');
 const cfg=JSON.stringify(data.get('feederConfig')),completed=data.get('lastFeedSuccess');
 restart();assert.equal(local.get('selection'),null);assert.equal(data.get('lastStock'),null);
 assert.equal(JSON.stringify(data.get('feederConfig')),cfg);assert.equal(data.get('lastFeedSuccess'),completed);
 fresh({cooldownSeconds:30});assert.equal(feedCommands(run('tick')).length,0);
});
scenario('Restart keeps an unresolved command locked and never issues it again',()=>{
 const command=pendingCommand(manual());restart();now+=16000;
 assert.equal(data.get('pendingFeed').commandId,command.commandId);
 assert.equal(feedCommands(run('tick')).length,0);fresh();
 assert.equal(eventOf(manual(),'BLOCKED').reason,'COMMAND_PENDING');
 run('state',{event:'FEED',...command,result:'SUCCESS'});assert.equal(data.get('pendingFeed'),null);
});
scenario('Only correlated ACKs enter Feeding History; log files append',()=>{
 const controller=flows.find(n=>n.id==='1cadaa7215fb4a50');
 assert(controller.wires[2].includes('9aa4866e608e45c9'));
 assert(!flows.find(n=>n.id==='bcda8c62a16b48b2').wires[0].includes('9aa4866e608e45c9'));
 const normalize=new Function('msg','node',flows.find(n=>n.id==='9aa4866e608e45c9').func);
 const command=pendingCommand(manual());
 let r=run('state',{event:'FEED',...command,result:'SUCCESS'});
 const accepted=r[2].find(m=>m.payload.event==='FEED');
 assert.equal(normalize(accepted,{warn(){}})[0].payload.commandId,command.commandId);
 r=run('state',{event:'FEED',...command,result:'SUCCESS'});
 for(const notice of r[2]) assert.equal(normalize(notice,{warn(){}})[0],null);
 for(const id of ['78c6e6ac355a4cff','0deb1300249c4b6f']) assert.equal(flows.find(n=>n.id===id).overwriteFile,'false');
});
console.log(`PASS: ${scenarios} additional scenarios covering schedule/cooldown conflicts, manual priority, ACK correlation, late/duplicate ACKs, skipped slots, config retries, persisted-state recovery and Feeding History.`);
