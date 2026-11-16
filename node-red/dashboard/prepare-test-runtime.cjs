const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'), dir=path.join(root,'.runtime','dashboard-test');fs.mkdirSync(dir,{recursive:true});
let flow=JSON.parse(fs.readFileSync(path.join(root,'flows.json'),'utf8'));
const removed=new Set(flow.filter(n=>['mqtt in','mqtt out','mqtt-broker','status','file'].includes(n.type)).map(n=>n.id));
flow=flow.filter(n=>!removed.has(n.id));
for(const n of flow)if(n.wires)n.wires=n.wires.map(w=>w.filter(id=>!removed.has(id)));
const tab='9b23ee9d4b484e86',ctrl='1cadaa7215fb4a50';
function fn(id,func,wires){flow.push({id,type:'function',z:tab,name:'SIMULATED / '+id,func,outputs:1,libs:[],wires:[wires]})}
function inject(id,topic){flow.push({id,type:'inject',z:tab,name:'SIMULATED / '+id,props:[{p:'payload'},{p:'topic',vt:'str'}],repeat:'',once:false,topic,payload:'',payloadType:'str',wires:[['test_fixture']]})}
inject('test_online','online');inject('test_offline','offline');inject('test_success','success');inject('test_reject','reject');
fn('test_fixture',`flow.set('dashboardMode','SIMULATED');
if(msg.topic==='online') {flow.set('lastStock',{level:68,distanceCm:7,status:'NORMAL',at:Date.now(),cooldownSeconds:(flow.get('feederConfig') || {}).cooldownSeconds || 10,busy:false,sensorValid:true});return {topic:'inspect',payload:''};}
if(msg.topic==='offline') {flow.set('lastStock',null);return {topic:'inspect',payload:''};}
const p=flow.get('pendingFeed');if(!p)return null;return {topic:'state',payload:{event:'FEED',source:p.origin,portion:p.portion,commandId:p.commandId,result:msg.topic==='success'?'SUCCESS':'REJECTED_EMPTY'}};`,[ctrl]);
fs.writeFileSync(path.join(dir,'flows.json'),JSON.stringify(flow,null,2));
fs.writeFileSync(path.join(dir,'settings.cjs'),`module.exports={uiHost:'127.0.0.1',uiPort:1887,flowFile:${JSON.stringify(path.join(dir,'flows.json'))},userDir:${JSON.stringify(path.join(root,'.runtime'))},contextStorage:{default:{module:'memory'}},logging:{console:{level:'warn'}},editorTheme:{projects:{enabled:false}}};`);
console.log('Isolated fixture flow ready on 1887: MQTT/status/file nodes removed.');
