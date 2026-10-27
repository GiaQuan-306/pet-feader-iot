// Embedded into flows.json by scripts/build-flow.js. Three outputs: MQTT, event, UI/debug.
const now = Date.now();
const cfg = flow.get('feederConfig') || {cooldownSeconds:10, schedule:[]};
// ISO weekdays: 1=Monday ... 7=Sunday. Preserve existing daily schedules on upgrade.
if (!cfg.weeklySchedule) {
    cfg.weeklySchedule = Object.fromEntries(Array.from({length:7},(_,i)=>[
        String(i+1),(cfg.schedule || []).map(s=>({time:s.time,portion:s.portion}))
    ]));
    delete cfg.schedule;
    flow.set('feederConfig',cfg);
}
const commands = [], events = [], notices = [];
function event(result, detail={}) {
    const p = {timestamp:new Date(now).toISOString(),event:'CONTROL',result,...detail};
    events.push({payload:p}); notices.push({payload:p});
}
function save() { flow.set('feederConfig',cfg); }
function sendConfig() {
    commands.push({topic:'iot/n05/petfeeder/cmd/config',payload:String(cfg.cooldownSeconds),qos:'0',retain:false});
}
function feed(portion, origin, slot='') {
    const stock = flow.get('lastStock');
    let reason = '';
    if (!['S','M','L'].includes(portion)) reason='SELECT_PORTION_FIRST';
    else if (!stock || now-stock.at>10000 || stock.sensorValid === false) reason='NO_FRESH_TELEMETRY';
    else if (stock.level===0) reason='EMPTY';
    else if (stock.cooldownSeconds !== cfg.cooldownSeconds) reason='CONFIG_NOT_CONFIRMED';
    else if (flow.get('pendingFeed')) reason='COMMAND_PENDING';
    else if (stock.busy) reason='DEVICE_BUSY';
    else if (now-(flow.get('lastFeedSuccess') || 0)<cfg.cooldownSeconds*1000) reason='TOO_SOON';
    if (reason) { event('BLOCKED',{reason,portion,origin,slot}); return; }
    const commandId = now.toString(36)+'-'+Math.random().toString(36).slice(2,10);
    // Reserve synchronously BEFORE publishing. A lost ACK requires explicit unlock, never auto-retry.
    flow.set('pendingFeed',{commandId,at:now,portion,origin,slot});
    commands.push({topic:'iot/n05/petfeeder/cmd/feed',payload:JSON.stringify({commandId,portion,source:origin}),qos:'0',retain:false});
    event('COMMAND_ISSUED',{commandId,portion,origin,slot});
}
const action = msg.topic;
if (action==='select') {
    if (['S','M','L'].includes(msg.payload)) { context.set('selection',msg.payload); event('PORTION_SELECTED',{portion:msg.payload}); }
    else event('BLOCKED',{reason:'INVALID_PORTION'});
} else if (action==='manual') {
    const portion = context.get('selection');
    context.set('selection',null); // Every attempt needs a new explicit selection.
    feed(portion,'MANUAL');
} else if (action==='cooldown') {
    const value = msg.payload;
    if (!Number.isInteger(value) || value<1 || value>86400) event('BLOCKED',{reason:'COOLDOWN_MUST_BE_INTEGER_1_86400'});
    else { cfg.cooldownSeconds=value; save(); sendConfig(); event('CONFIG_SAVED',{cooldownSeconds:value}); }
} else if (action==='schedule' || /^schedule\/[1-7]$/.test(action)) {
    const list=msg.payload;
    if (!Array.isArray(list) || list.length>48 || list.some(s=>!s || typeof s.time!=='string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) || !['S','M','L'].includes(s.portion)) || new Set(list.map(s=>s.time)).size!==list.length) {
        event('BLOCKED',{reason:'INVALID_SCHEDULE'});
    } else {
        // Legacy 'schedule' updates all seven days; new controls update exactly one day.
        const days=action==='schedule' ? ['1','2','3','4','5','6','7'] : [action.split('/')[1]];
        for (const day of days) cfg.weeklySchedule[day]=list.map(s=>({time:s.time,portion:s.portion})).sort((a,b)=>a.time.localeCompare(b.time));
        save(); event('SCHEDULE_SAVED',{days,weeklySchedule:cfg.weeklySchedule});
    }
} else if (action==='state') {
    const p=msg.payload;
    if (p && p.event==='MANUAL_REQUEST') {
        const portion=context.get('selection'); context.set('selection',null); feed(portion,'BUTTON');
    } else if (p && p.event==='FEED') {
        const pending=flow.get('pendingFeed');
        if (p.result==='SUCCESS') flow.set('lastFeedSuccess',now);
        if (pending && p.commandId===pending.commandId && p.result!=='STARTED') flow.set('pendingFeed',null);
        if (!flow.get('pendingFeed')) node.status({fill:'green',shape:'dot',text:p.result});
        notices.push({payload:p});
    }
} else if (action==='unlock') {
    const stock=flow.get('lastStock');
    if (!stock || now-stock.at>10000 || stock.busy!==false) event('BLOCKED',{reason:'DEVICE_MUST_BE_ONLINE_AND_IDLE'});
    else { flow.set('pendingFeed',null); flow.set('lastFeedSuccess',now); event('UNLOCKED_WAIT_COOLDOWN'); }
} else if (action==='tick') {
    const stock=flow.get('lastStock');
    if (!stock || stock.cooldownSeconds!==cfg.cooldownSeconds) sendConfig();
    const pending=flow.get('pendingFeed');
    if (pending && now-pending.at>15000) node.status({fill:'red',shape:'ring',text:'ACK timeout: inspect device, then unlock'});
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));
    const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
    const date=`${v.year}-${v.month}-${v.day}`, time=`${v.hour}:${v.minute}`;
    const day={Mon:'1',Tue:'2',Wed:'3',Thu:'4',Fri:'5',Sat:'6',Sun:'7'}[v.weekday];
    const seen=flow.get('scheduleSeen') || {};
    for (const key of Object.keys(seen)) if (!key.startsWith(date+'|')) delete seen[key];
    for (const s of cfg.weeklySchedule[day] || []) {
        const key=date+'|'+s.time;
        if (s.time===time && !seen[key]) {
            seen[key]=true; flow.set('scheduleSeen',seen);
            feed(s.portion,'SCHEDULER',key); // Blocked slots are logged, never queued for surprise feeding.
        }
    }
    flow.set('scheduleSeen',seen);
} else if (action==='inspect') {
    notices.push({payload:{config:cfg,selected:context.get('selection') || null,pending:flow.get('pendingFeed') || null,stock:flow.get('lastStock') || null}});
}
return [commands.length?commands:null,events.length?events:null,notices.length?notices:null];
