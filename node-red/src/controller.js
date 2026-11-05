// Embedded into flows.json by scripts/build-flow.js. Three outputs: MQTT, event, UI/debug.
const now = Date.now();
const cfg = flow.get("feederConfig") || { cooldownSeconds: 10, schedule: [] };
// ISO weekdays: 1=Monday ... 7=Sunday. Preserve existing daily schedules on upgrade.
if (!cfg.weeklySchedule) {
  cfg.weeklySchedule = Object.fromEntries(
    Array.from({ length: 7 }, (_, i) => [
      String(i + 1),
      (cfg.schedule || []).map((s) => ({ time: s.time, portion: s.portion })),
    ]),
  );
  delete cfg.schedule;
  flow.set("feederConfig", cfg);
}
const commands = [],
  events = [],
  notices = [];
const DAY_MS = 86400000,
  WEEK_MS = 7 * DAY_MS,
  CONFIG_RETRY_MS = 5000;
const SAFETY_MARGIN_MS = 2000; // Scheduler tick and MQTT allowance, in addition to servo time.
const rejectedResults = [
  "REJECTED_BUSY",
  "REJECTED_TOO_SOON",
  "REJECTED_SENSOR",
  "REJECTED_EMPTY",
  "REJECTED_INVALID_PORTION",
  "REJECTED_INVALID_COMMAND",
];
function event(result, detail = {}) {
  const p = {
    timestamp: new Date(now).toISOString(),
    event: "CONTROL",
    result,
    ...detail,
  };
  events.push({ payload: p });
  notices.push({ payload: p });
}
function save() {
  flow.set("feederConfig", cfg);
}
function freshStock(stock) {
  return (
    stock &&
    Number.isFinite(stock.at) &&
    now >= stock.at &&
    now - stock.at <= 10000
  );
}
function requiredGap(portion, cooldown = cfg.cooldownSeconds) {
  return (
    cooldown * 1000 +
    ({ S: 500, M: 1000, L: 1500 }[portion] || 1500) +
    300 +
    SAFETY_MARGIN_MS
  );
}
function entries(weeklySchedule) {
  const slots = [];
  for (let day = 1; day <= 7; day++)
    for (const s of weeklySchedule[String(day)] || []) {
      const [hour, minute] = s.time.split(":").map(Number);
      slots.push({
        day: String(day),
        time: s.time,
        portion: s.portion,
        at: (day - 1) * DAY_MS + (hour * 60 + minute) * 60000,
      });
    }
  return slots.sort((a, b) => a.at - b.at);
}
function scheduleConflict(weeklySchedule, cooldown) {
  const slots = entries(weeklySchedule);
  for (let i = 0; i < slots.length; i++) {
    const previous = slots[i],
      next = slots[(i + 1) % slots.length];
    const gapMs =
      next.at - previous.at + (i === slots.length - 1 ? WEEK_MS : 0);
    const requiredMs = requiredGap(previous.portion, cooldown);
    if (gapMs < requiredMs)
      return {
        previous: {
          day: previous.day,
          time: previous.time,
          portion: previous.portion,
        },
        next: { day: next.day, time: next.time, portion: next.portion },
        gapSeconds: gapMs / 1000,
        requiredSeconds: requiredMs / 1000,
      };
  }
  return null;
}
function localClock() {
  const local = new Date(now + 7 * 3600000); // Fixed Vietnam time, independent of host timezone.
  return {
    date: local.toISOString().slice(0, 10),
    time: local.toISOString().slice(11, 16),
    day: String(local.getUTCDay() || 7),
    local,
  };
}
function nextSchedule() {
  const { day, local } = localClock();
  const weekStart =
    now -
    ((Number(day) - 1) * DAY_MS +
      local.getUTCHours() * 3600000 +
      local.getUTCMinutes() * 60000 +
      local.getUTCSeconds() * 1000 +
      local.getUTCMilliseconds());
  const seen = flow.get("scheduleSeen") || {};
  let next = null;
  for (const s of entries(cfg.weeklySchedule)) {
    let at = weekStart + s.at;
    let slot =
      new Date(at + 7 * 3600000).toISOString().slice(0, 10) + "|" + s.time;
    // An unprocessed slot in the current minute still has priority over manual feeding.
    if (
      seen[slot] ||
      (at < now && Math.floor(at / 60000) !== Math.floor(now / 60000))
    )
      at += WEEK_MS;
    slot = new Date(at + 7 * 3600000).toISOString().slice(0, 10) + "|" + s.time;
    if (!next || at < next.at)
      next = { day: s.day, time: s.time, portion: s.portion, at, slot };
  }
  return next;
}
function sendConfig() {
  const stock = flow.get("lastStock");
  let sync = context.get("configSync");
  if (!sync || sync.cooldownSeconds !== cfg.cooldownSeconds)
    sync = { cooldownSeconds: cfg.cooldownSeconds };
  if (freshStock(stock) && stock.cooldownSeconds === cfg.cooldownSeconds) {
    if (sync.confirmed !== true)
      event("CONFIG_SYNCED", { cooldownSeconds: cfg.cooldownSeconds });
    sync.confirmed = true;
    context.set("configSync", sync);
    return;
  }
  sync.confirmed = false;
  if (
    sync.sentAt !== undefined &&
    now >= sync.sentAt &&
    now - sync.sentAt < CONFIG_RETRY_MS
  ) {
    context.set("configSync", sync);
    return;
  }
  sync.sentAt = now;
  context.set("configSync", sync);
  commands.push({
    topic: "iot/n05/petfeeder/cmd/config",
    payload: String(cfg.cooldownSeconds),
    qos: "0",
    retain: false,
  });
  event("CONFIG_SYNC_PENDING", {
    cooldownSeconds: cfg.cooldownSeconds,
    reason: freshStock(stock) ? "VALUE_MISMATCH" : "NO_FRESH_TELEMETRY",
    retrySeconds: CONFIG_RETRY_MS / 1000,
  });
}
function skipped(detail) {
  event("SCHEDULE_SKIPPED", { event: "SCHEDULE_SKIPPED", ...detail });
}
function feed(portion, origin, slot = "") {
  const stock = flow.get("lastStock");
  let reason = "";
  if (!["S", "M", "L"].includes(portion)) reason = "SELECT_PORTION_FIRST";
  else if (
    !freshStock(stock) ||
    stock.sensorValid !== true ||
    !Number.isInteger(stock.level) ||
    stock.level < 0 ||
    stock.level > 100
  )
    reason = "NO_FRESH_TELEMETRY";
  else if (stock.level === 0) reason = "EMPTY";
  else if (stock.cooldownSeconds !== cfg.cooldownSeconds)
    reason = "CONFIG_NOT_CONFIRMED";
  else if (flow.get("pendingFeed")) reason = "COMMAND_PENDING";
  else if (stock.busy !== false) reason = "DEVICE_BUSY";
  else if (
    now - (flow.get("lastFeedSuccess") || 0) <
    cfg.cooldownSeconds * 1000
  )
    reason = "TOO_SOON";
  let upcoming = null;
  if (!reason && origin !== "SCHEDULER") {
    upcoming = nextSchedule();
    if (upcoming && upcoming.at - now < requiredGap(portion))
      reason = "UPCOMING_SCHEDULE_CONFLICT";
  }
  if (reason) {
    const detail = { reason, portion, origin, slot };
    if (reason === "UPCOMING_SCHEDULE_CONFLICT")
      detail.nextSchedule = {
        ...upcoming,
        at: new Date(upcoming.at).toISOString(),
      };
    if (origin === "SCHEDULER") skipped(detail);
    else event("BLOCKED", detail);
    return;
  }
  const commandId =
    now.toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  // Reserve synchronously BEFORE publishing. A lost ACK requires explicit unlock, never auto-retry.
  flow.set("pendingFeed", { commandId, at: now, portion, origin, slot });
  commands.push({
    topic: "iot/n05/petfeeder/cmd/feed",
    payload: JSON.stringify({ commandId, portion, source: origin }),
    qos: "0",
    retain: false,
  });
  event("COMMAND_ISSUED", { commandId, portion, origin, slot });
}
const action = msg.topic;
if (action === "select") {
  if (["S", "M", "L"].includes(msg.payload)) {
    context.set("selection", msg.payload);
    event("PORTION_SELECTED", { portion: msg.payload });
  } else event("BLOCKED", { reason: "INVALID_PORTION" });
} else if (action === "manual") {
  const portion = context.get("selection");
  context.set("selection", null); // Every attempt needs a new explicit selection.
  feed(portion, "MANUAL");
} else if (action === "cooldown") {
  const value = msg.payload;
  if (!Number.isInteger(value) || value < 1 || value > 86400)
    event("BLOCKED", { reason: "COOLDOWN_MUST_BE_INTEGER_1_86400" });
  else {
    const conflict = scheduleConflict(cfg.weeklySchedule, value);
    if (conflict)
      event("BLOCKED", { reason: "SCHEDULE_COOLDOWN_CONFLICT", ...conflict });
    else {
      cfg.cooldownSeconds = value;
      save();
      event("CONFIG_SAVED", { cooldownSeconds: value });
      sendConfig();
    }
  }
} else if (action === "schedule" || /^schedule\/[1-7]$/.test(action)) {
  const list = msg.payload;
  if (
    !Array.isArray(list) ||
    list.length > 48 ||
    list.some(
      (s) =>
        !s ||
        typeof s.time !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ||
        !["S", "M", "L"].includes(s.portion),
    ) ||
    new Set(list.map((s) => s.time)).size !== list.length
  ) {
    event("BLOCKED", { reason: "INVALID_SCHEDULE" });
  } else {
    // Legacy 'schedule' updates all seven days; new controls update exactly one day.
    const days =
      action === "schedule"
        ? ["1", "2", "3", "4", "5", "6", "7"]
        : [action.split("/")[1]];
    const candidate = { ...cfg.weeklySchedule };
    for (const day of days)
      candidate[day] = list
        .map((s) => ({ time: s.time, portion: s.portion }))
        .sort((a, b) => a.time.localeCompare(b.time));
    const conflict = scheduleConflict(candidate, cfg.cooldownSeconds);
    if (conflict)
      event("BLOCKED", { reason: "SCHEDULE_COOLDOWN_CONFLICT", ...conflict });
    else {
      cfg.weeklySchedule = candidate;
      save();
      event("SCHEDULE_SAVED", { days, weeklySchedule: cfg.weeklySchedule });
    }
  }
} else if (action === "state") {
  const p = msg.payload;
  if (p && p.event === "MANUAL_REQUEST") {
    const portion = context.get("selection");
    context.set("selection", null);
    feed(portion, "BUTTON");
  } else if (p && p.event === "FEED") {
    const pending = flow.get("pendingFeed");
    let reason = "";
    if (
      !pending ||
      typeof p.commandId !== "string" ||
      p.commandId !== pending.commandId
    )
      reason = "COMMAND_ID_MISMATCH_OR_COMPLETED";
    else if (
      p.result !== "STARTED" &&
      p.result !== "SUCCESS" &&
      !rejectedResults.includes(p.result)
    )
      reason = "INVALID_ACK_RESULT";
    else if (
      (p.source !== undefined && p.source !== pending.origin) ||
      (p.portion !== undefined && p.portion !== pending.portion)
    )
      reason = "ACK_PAYLOAD_MISMATCH";
    else if (p.result === "STARTED" && pending.startedAt !== undefined)
      reason = "DUPLICATE_STARTED";
    if (reason)
      event("ACK_IGNORED", {
        reason,
        commandId: p.commandId || null,
        ackResult: p.result,
      });
    else {
      if (p.result === "STARTED")
        flow.set("pendingFeed", { ...pending, startedAt: now });
      else {
        if (p.result === "SUCCESS") flow.set("lastFeedSuccess", now);
        flow.set("pendingFeed", null);
        if (
          pending.origin === "SCHEDULER" &&
          rejectedResults.includes(p.result)
        )
          skipped({
            reason: p.result,
            commandId: p.commandId,
            portion: pending.portion,
            origin: pending.origin,
            slot: pending.slot,
          });
      }
      node.status({
        fill:
          p.result === "SUCCESS"
            ? "green"
            : p.result === "STARTED"
              ? "blue"
              : "yellow",
        shape: "dot",
        text: p.result,
      });
      notices.push({
        payload: {
          ...p,
          source: pending.origin,
          portion: pending.portion,
          slot: pending.slot,
          late: now - pending.at > 15000,
        },
      });
    }
  }
} else if (action === "unlock") {
  const stock = flow.get("lastStock");
  if (!freshStock(stock) || stock.busy !== false)
    event("BLOCKED", { reason: "DEVICE_MUST_BE_ONLINE_AND_IDLE" });
  else {
    const pending = flow.get("pendingFeed");
    flow.set("pendingFeed", null);
    flow.set("lastFeedSuccess", now);
    event("UNLOCKED_WAIT_COOLDOWN", {
      commandId: pending ? pending.commandId : null,
    });
  }
} else if (action === "tick") {
  sendConfig();
  const pending = flow.get("pendingFeed");
  if (pending && now - pending.at > 15000) {
    node.status({
      fill: "red",
      shape: "ring",
      text: "ACK timeout: inspect device, then unlock",
    });
    if (!pending.timeoutReported) {
      flow.set("pendingFeed", { ...pending, timeoutReported: true });
      event("ACK_TIMEOUT", {
        commandId: pending.commandId,
        origin: pending.origin,
        slot: pending.slot,
        reason: "OUTCOME_UNKNOWN_MANUAL_VERIFICATION_REQUIRED",
      });
    }
  }
  const { date, time, day } = localClock();
  const seen = flow.get("scheduleSeen") || {};
  for (const key of Object.keys(seen))
    if (!key.startsWith(date + "|")) delete seen[key];
  for (const s of cfg.weeklySchedule[day] || []) {
    const key = date + "|" + s.time;
    if (s.time === time && !seen[key]) {
      seen[key] = true;
      flow.set("scheduleSeen", seen);
      const conflict = scheduleConflict(
        cfg.weeklySchedule,
        cfg.cooldownSeconds,
      );
      if (conflict)
        skipped({
          reason: "SCHEDULE_COOLDOWN_CONFLICT",
          portion: s.portion,
          origin: "SCHEDULER",
          slot: key,
          ...conflict,
        });
      else feed(s.portion, "SCHEDULER", key); // Never queue blocked slots for surprise feeding.
    }
  }
  flow.set("scheduleSeen", seen);
} else if (action === "inspect") {
  notices.push({
    payload: {
      config: cfg,
      scheduleConflict: scheduleConflict(
        cfg.weeklySchedule,
        cfg.cooldownSeconds,
      ),
      selected: context.get("selection") || null,
      pending: flow.get("pendingFeed") || null,
      stock: flow.get("lastStock") || null,
    },
  });
}
return [
  commands.length ? commands : null,
  events.length ? events : null,
  notices.length ? notices : null,
];
