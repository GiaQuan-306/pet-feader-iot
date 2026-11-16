// Read-only projection of middleware state. Never sends hardware commands.
const now = Date.now();
const p = msg.payload || {};
if (p.config && p.config.weeklySchedule) context.set('inspection', p);
if (p.event === 'FEED' && p.commandId && ['STARTED','SUCCESS','REJECTED_BUSY','REJECTED_TOO_SOON','REJECTED_SENSOR','REJECTED_EMPTY','REJECTED_INVALID_PORTION','REJECTED_INVALID_COMMAND'].includes(p.result)) {
  let history = context.get('history') || [];
  const row = { ...p, timestamp: p.timestamp || new Date(now).toISOString() };
  const i = history.findIndex(h => h.commandId === p.commandId);
  if (i >= 0) history[i] = row; else history.unshift(row);
  context.set('history', history.slice(0, 100));
}
if (p.result && !['CONFIG_SYNC_PENDING','CONFIG_SYNCED'].includes(p.result)) context.set('notice', {...p, at: now});
const inspection = context.get('inspection') || {};
if (p.result === 'PORTION_SELECTED') inspection.selected = p.portion;
if (['COMMAND_ISSUED','BLOCKED','UNLOCKED_WAIT_COOLDOWN'].includes(p.result)) inspection.selected = null;
context.set('inspection', inspection);
const config = flow.get('feederConfig');
const stock = flow.get('lastStock');
const fresh = !!stock && Number.isFinite(stock.at) && now >= stock.at && now-stock.at <= 10000;
const pending = flow.get('pendingFeed') || null;
const cooldown = config ? Math.max(0, Math.ceil(((flow.get('lastFeedSuccess') || 0) + config.cooldownSeconds*1000-now)/1000)) : 0;
const valid = fresh && stock.sensorValid === true && Number.isInteger(stock.level) && stock.level >= 0 && stock.level <= 100;
const sync = fresh && config && stock.cooldownSeconds === config.cooldownSeconds;
let state = !fresh ? 'Offline' : !valid ? 'Sensor error' : pending?.timeoutReported ? 'ACK timeout' : pending?.startedAt ? 'Feeding' : pending ? 'Awaiting ACK' : stock.busy !== false ? 'Feeding' : cooldown ? 'Cooldown' : !sync ? 'Syncing config' : stock.level === 0 ? 'Empty' : 'Ready';
const history = context.get('history') || [];
const slots = [];
const local = new Date(now + 7*3600000);
const day = local.getUTCDay() || 7;
const weekStart = now - ((day-1)*86400000 + local.getUTCHours()*3600000 + local.getUTCMinutes()*60000 + local.getUTCSeconds()*1000 + local.getUTCMilliseconds());
for (const [d,list] of Object.entries(config?.weeklySchedule || {})) for (const s of list) {
  const [h,m] = s.time.split(':').map(Number);
  let at = weekStart+(Number(d)-1)*86400000+(h*60+m)*60000;
  if (at <= now) at += 7*86400000;
  slots.push({...s,day:Number(d),at});
}
slots.sort((a,b)=>a.at-b.at);
return {topic:'dashboard/snapshot',payload:{mode:flow.get('dashboardMode') || 'LIVE',at:now,online:fresh,stock:stock || null,state,cooldown,config:config || null,selected:inspection.selected || null,pending,synced:!!sync,canFeed:state==='Ready',history,lastFeed:history.find(h=>h.result==='SUCCESS') || null,nextSchedule:slots[0] || null,notice:context.get('notice') || null,broker:flow.get('mqttBrokerStatus') || 'unknown'}};
