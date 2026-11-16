// UI allowlist only: exact existing controller contracts, no MQTT output.
const t = msg.topic, p = msg.payload;
const client = msg._client?.socketId;
const owner = context.get('selectionOwner');
if (t === 'select' && ['S','M','L'].includes(p)) {
  context.set('selectionOwner', client || null);
} else if (t === 'manual' && p === '') {
  // Prevent one browser from consuming another browser's UI selection.
  if (!client || client !== owner) return null;
  context.set('selectionOwner', null);
} else if (t === 'cooldown' && Number.isInteger(p) && p>=1 && p<=86400) {
  // The controller performs schedule conflict checks and device sync.
} else if (/^schedule\/[1-7]$/.test(t || '') && Array.isArray(p) && p.length<=48 && p.every(s=>s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) && ['S','M','L'].includes(s.portion)) && new Set(p.map(s=>s.time)).size===p.length) {
  msg.payload = p.map(s=>({time:s.time,portion:s.portion}));
} else if (t === 'inspect') {
  msg.payload = '';
} else return null;
return {topic:t,payload:msg.payload};
