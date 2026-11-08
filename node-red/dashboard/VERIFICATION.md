# SV3 verification / 2026-11-08

## Results

| Check | Result |
| --- | --- |
| controller.test.js | PASS, baseline plus 27 additional regression scenarios |
| persistence.test.js | PASS, actual isolated Node-RED restart/context/JSONL |
| dashboard/contracts.test.cjs | PASS, original nodes/wires unchanged + UI contracts, client ownership, freshness, history dedupe |
| dashboard/browser-test.cjs | PASS, actual FlowFuse UI, Chrome headless, desktop 1440x1000 and mobile 390x844 |
| firmware-logic.test.js | BLOCKED: spawnSync g++ ENOENT; compiler missing, firmware unchanged |
| Real ESP32/Wokwi/MQTT acceptance | NOT RUN; no hardware/simulator session connected |
| Team PR review | Pending human review |

Browser checks: initial offline/empty state; simulator telemetry marked SIMULATED;
S selection -> manual -> existing controller -> pending -> matched simulated
SUCCESS; history deduplication; Monday save; cooldown save; mobile all four
screens without document horizontal overflow; zero browser page errors.

## Evidence

- screenshots/desktop-offline.png
- screenshots/desktop-overview.png
- screenshots/desktop-schedule.png
- screenshots/desktop-history.png
- screenshots/desktop-settings.png
- screenshots/mobile-overview.png
- screenshots/mobile-schedule.png
- screenshots/mobile-history.png
- screenshots/mobile-settings.png

Screenshots with device data show a SIMULATED banner. The offline screenshot has
no fake device data. No original controller source, firmware, MQTT topic, broker,
ACK schema, logging path, existing debug node or build-flow script was changed.

## Device acceptance checklist (team)

1. Run one real middleware instance; confirm correct Dashboard package/userDir.
2. Start ESP32/Wokwi; compare displayed stock and config with device telemetry.
3. Select a fresh S/M/L; feed once; see awaiting ACK, STARTED, then SUCCESS.
4. Rapid double-click and offline/empty/sensor-invalid attempts must never bypass
   controller guards. Wait cooldown and verify selection must be renewed.
5. Save a conflicting schedule/cooldown and confirm old config is retained.
6. Run a scheduled meal in UTC+7; verify SCHEDULER source and commandId correlation.
7. Interrupt connection; verify stale/Offline and disabled feed. Test lost ACK
   with middleware owner: outcome unknown, no retry, existing manual unlock only.
8. Review full JSONL logs and test restart with existing persistent context.
9. Review PR and approve before merge; do not deploy a second scheduler on topics.
