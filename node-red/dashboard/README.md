# Pet Feeder / SV3 FlowFuse Dashboard 2.0

Implemented on `feature/dashboard-ui` for the existing N05 Node-RED middleware.
No separate frontend/backend, legacy dashboard or Telegram bot is used.

## Install into the correct userDir

Tested: Node.js 24.15.0, Node-RED 5.0.9, @flowfuse/node-red-dashboard 1.36.0.

For an existing Node-RED instance, first inspect its startup log for **User directory**.
Install `@flowfuse/node-red-dashboard` using **Manage Palette > Install** in that
instance. Do not install into another userDir. Stop the previous instance before
starting a second instance on the same MQTT topics.

For the dedicated repo-local runtime, from `pet-feader-iot/node-red`:

```powershell
New-Item -ItemType Directory -Force .runtime/logs | Out-Null
npm.cmd install --prefix .runtime --save-exact node-red@5.0.9 @flowfuse/node-red-dashboard@1.36.0
$env:PETFEEDER_LOG_DIR = Join-Path $PWD '.runtime/logs'
node .runtime/node_modules/node-red/red.js --userDir .runtime --settings settings.example.js
```

Editor: http://127.0.0.1:1880
Dashboard: http://127.0.0.1:1880/dashboard/overview

The existing settings.example.js loads the repository flows.json and enables
persistent filesystem context. No import is needed for this dedicated runtime.
An existing userDir retains its own flow: merge the dashboard nodes and added
branches shown below into its CURRENT flow, preserving existing context/node IDs.
Never deploy two copies of the feeder controller/scheduler. No live instance was
restarted or hardware command sent during development.

`.runtime` is ignored; packages, credentials, context, local settings and test data
must not be committed. Do not expose this local unauthenticated editor/dashboard
to the Internet. Remote deployment must follow the team's Node-RED access controls.

## Screens and data sources

- **Overview:** ESP32 freshness, sensor stock, system status, selected S/M/L,
  manual feed, last observed successful command, next weekly meal.
- **Schedule:** Monday-Sunday, time/portion editor, add/edit/remove and save one
  day. Maximum 48 entries/day; valid HH:mm and S/M/L; controller validates spacing.
- **History:** latest 100 controller-accepted commands observed by this dashboard,
  matched by commandId. STARTED is replaced by its terminal ACK. Source, portion,
  local time, outcome, late ACK flag and filtering are shown.
- **Settings:** cooldown 1-86400 integer seconds, saved vs device value,
  synchronization, broker and telemetry timestamp. No unsupported hardware controls.

All time display is Asia/Ho_Chi_Minh. Online means validated stock <=10 seconds
old, not broker connectivity. Offline, sensor failure, empty, ready, feeding,
awaiting ACK, cooldown, config sync and ACK timeout have explicit text labels.
Stale dashboard snapshots (>5 seconds) disable controls. A manual attempt consumes
selection, requires a new explicit choice and is never automatically retried.
Pending is amber, rejected/error is red and confirmed completion is green.

S/M/L are 500/1000/1500 ms servo opening, **not grams**. SUCCESS confirms a servo
cycle, not actual food falling. Unknown ACK outcomes must be verified by an
operator; the existing maintenance unlock remains in Node-RED Editor.

## Nodes / integration map

Existing tab ID: `9b23ee9d4b484e86`.

| New ID | Type | Purpose / connections |
| --- | --- | --- |
| pf_ui_base | ui-base | /dashboard, custom page navigation, client metadata enabled |
| pf_ui_theme | ui-theme | Sage, ivory and white, consistent cards and spacing |
| pf_ui_page | ui-page | /overview, responsive 3/6/12-column grid |
| pf_ui_group | ui-group | Single responsive dashboard host |
| pf_ui_template | ui-template | Vue UI, no passthrough or outgoing message replay |
| pf_ui_gateway | function | Strict UI allowlist -> existing controller 1cadaa7215fb4a50 |
| pf_ui_poll | inject | Once/each second: inspect -> existing controller; never tick/feed |
| pf_ui_snapshot | function | Read-only projection, bounded ACK history -> ui-template |
| pf_ui_note | comment | Editor integration annotation |

Added branches only:

1. Existing controller output 3 -> pf_ui_snapshot (existing Debug/normalizer kept).
2. Normalized accepted feed-state output 1 -> pf_ui_snapshot (Debug/logger kept).
3. Validated stock output 1 -> pf_ui_snapshot (Debug kept).

No original node, wire, MQTT broker/topic or function body was removed/changed.
`src/controller.js`, `scripts/build-flow.js`, firmware and existing tests are unchanged.

UI command contracts:

| Action | topic | payload |
| --- | --- | --- |
| Select | select | S, M, L string |
| Manual feed | manual | empty string, same as existing Inject |
| Save cooldown | cooldown | integer seconds |
| Save one day | schedule/1 ... schedule/7 | [{time:"07:00",portion:"S"}] |
| Refresh projection | inspect | empty string |

UI commands can only reach controller input; no Dashboard-to-MQTT branch exists.
The gateway also prevents a browser from consuming another browser's UI selection.
The controller selection/configuration is shared with Editor/physical button:
operate with one responsible operator, and reselect immediately before a feed.

## Source maintenance

- `dashboard.vue`: template, component and scoped-prefix CSS.
- `gateway.js`: input contract validation / client selection ownership.
- `snapshot.js`: read projection; never modifies feeder state or sends commands.
- `install-flow.cjs`: idempotently embeds these three sources and adds only UI nodes
  and branches to the CURRENT flow. It does not run scripts/build-flow.js.

After changing dashboard source, from repo root:

```powershell
node node-red/dashboard/install-flow.cjs
node node-red/dashboard/contracts.test.cjs
```

## Automated verification

From repo root:

```powershell
node node-red/tests/controller.test.js
node node-red/tests/firmware-logic.test.js
$env:NODE_RED_HOME = Join-Path $PWD 'node-red/.runtime/node_modules/node-red'
node node-red/tests/persistence.test.js
node node-red/dashboard/contracts.test.cjs
```

Firmware logic requires g++ on PATH. Do not treat missing compiler as a passing test.

### Isolated real-FlowFuse browser test

This is a real Node-RED + FlowFuse runtime with the original controller. The fixture
removes ALL MQTT nodes, broker status nodes and file loggers; it does not control
hardware. A visible SIMULATED label is set on fixture telemetry.

```powershell
node node-red/dashboard/prepare-test-runtime.cjs
node node-red/.runtime/node_modules/node-red/red.js --userDir node-red/.runtime --settings node-red/.runtime/dashboard-test/settings.cjs
```

In another terminal, install Playwright into an ignored local folder, then run:

```powershell
npm.cmd install --prefix node-red/.runtime playwright
$env:PLAYWRIGHT_MODULE = Join-Path $PWD 'node-red/.runtime/node_modules/playwright'
$env:BROWSER_CHANNEL = 'chrome'
node node-red/dashboard/browser-test.cjs
```

Chrome must already be installed (or set a supported Playwright channel). The test
requires a freshly started test runtime because its fixture starts with empty
in-memory state. It tests offline gating, select/manual through controller,
matching SUCCESS, one history row, schedule save, cooldown save, no browser JS errors,
and 390px responsive rendering on all four screens. Screenshots are in screenshots/.
Stop only the test process with Ctrl+C afterwards. Never use its flows.json as a
production flow; the simulation injects exist only in ignored runtime data.

## Limits / remaining acceptance work

- **Real ESP32/Wokwi + MQTT end-to-end testing remains a team acceptance step.**
  Browser evidence is explicitly SIMULATED; no device success is claimed.
- Historical JSONL files pre-dating Dashboard are NOT loaded. This UI keeps a
  bounded recent window in context; persistent context is needed across restart.
  Original JSONL logging is untouched and remains the durable full history.
- No per-meal enable flag exists. A saved empty day [] is off; add/remove meals to
  change it. Do not invent enabled fields that the controller discards.
- No unsupported alert threshold or hardware settings are provided.
- Screens are in English; controller result codes are mapped into readable labels.
- Human review/merge is a group responsibility. This branch must not be merged
  before the required review and device acceptance.

See [verification report](VERIFICATION.md) and [screenshots](screenshots/).

Implementation reference: https://dashboard.flowfuse.com/nodes/widgets/ui-template.html
