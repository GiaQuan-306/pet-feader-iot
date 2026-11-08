// Add dashboard nodes without replacing existing middleware or wiring.
const fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'..'), file=path.join(root,'flows.json');
const flow=JSON.parse(fs.readFileSync(file,'utf8'));
const tab='9b23ee9d4b484e86', controller='1cadaa7215fb4a50';
const existing=new Map(flow.map(n=>[n.id,n]));
function add(n){if(existing.has(n.id)){Object.assign(existing.get(n.id),n)}else{flow.push(n);existing.set(n.id,n)}}
function branch(id,output,destination){const n=existing.get(id);if(!n)throw Error('Missing middleware node '+id);if(!n.wires[output].includes(destination))n.wires[output].push(destination)}
add({id:'pf_ui_base',type:'ui-base',name:'Pet Feeder N05',path:'/dashboard',includeClientData:true,acceptsClientConfig:[],showPathInSidebar:false,headerContent:'page',navigationStyle:'none',titleBarStyle:'hidden',showReconnectNotification:true,notificationDisplayTime:5,allowInstall:false});
add({id:'pf_ui_theme',type:'ui-theme',name:'Pet care / sage',colors:{surface:'#ffffff',primary:'#27674f',bgPage:'#f6f8f3',groupBg:'#f6f8f3',groupOutline:'#f6f8f3'},sizes:{density:'default',pagePadding:'8px',groupGap:'0px',groupBorderRadius:'0px',widgetGap:'0px'}});
add({id:'pf_ui_page',type:'ui-page',name:'Pet Feeder',ui:'pf_ui_base',path:'/overview',icon:'pets',layout:'grid',theme:'pf_ui_theme',order:1,visible:true,disabled:false,breakpoints:[{name:'Default',px:0,cols:3},{name:'Tablet',px:576,cols:6},{name:'Desktop',px:1024,cols:12}]});
add({id:'pf_ui_group',type:'ui-group',name:'Pet care dashboard',page:'pf_ui_page',width:12,height:1,order:1,showTitle:false,className:'pf-shell',visible:true,disabled:false,groupType:'default'});
add({id:'pf_ui_template',type:'ui-template',z:tab,group:'pf_ui_group',page:'',ui:'',name:'Dashboard / Overview, Schedule, History, Settings',order:1,width:12,height:0,head:'',format:fs.readFileSync(path.join(__dirname,'dashboard.vue'),'utf8'),storeOutMessages:false,passthru:false,resendOnRefresh:true,templateScope:'local',className:'pf-widget',x:1600,y:1340,wires:[['pf_ui_gateway']]});
add({id:'pf_ui_gateway',type:'function',z:tab,name:'UI contract allowlist / no MQTT',func:fs.readFileSync(path.join(__dirname,'gateway.js'),'utf8'),outputs:1,noerr:0,initialize:"context.set('selectionOwner',null);",finalize:'',libs:[],x:650,y:1380,wires:[[controller]]});
add({id:'pf_ui_snapshot',type:'function',z:tab,name:'Read-only Dashboard projection / accepted ACK history',func:fs.readFileSync(path.join(__dirname,'snapshot.js'),'utf8'),outputs:1,noerr:0,initialize:"context.set('inspection',null); context.set('notice',null);",finalize:'',libs:[],x:1210,y:1340,wires:[['pf_ui_template']]});
add({id:'pf_ui_poll',type:'inject',z:tab,name:'UI read state / never tick or feed',props:[{p:'payload'},{p:'topic',vt:'str'}],repeat:'1',crontab:'',once:true,onceDelay:3,topic:'inspect',payload:'',payloadType:'str',x:270,y:1340,wires:[[controller]]});
add({id:'pf_ui_note',type:'comment',z:tab,name:'SV3 / UI -> allowlist -> controller; read-only state -> UI',info:'See dashboard/README.md. Original middleware nodes and wires retained.',x:460,y:1300,wires:[]});
branch(controller,2,'pf_ui_snapshot');
// Use only the normalized, controller-accepted history; never raw MQTT ACKs.
branch('9aa4866e608e45c9',0,'pf_ui_snapshot');
branch('f2535502317546e4',0,'pf_ui_snapshot');
fs.writeFileSync(file,JSON.stringify(flow,null,2)+'\n');
console.log('Dashboard nodes updated. Existing middleware preserved.');
