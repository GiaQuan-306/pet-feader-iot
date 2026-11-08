Adds a responsive FlowFuse Dashboard 2.0 to the existing Node-RED feeder flow. Overview, weekly schedule editing, bounded accepted-ACK history and cooldown settings send commands exclusively through the existing controller. Original nodes, wires, controller, firmware and MQTT contracts are preserved.

Includes offline/stale-state gating, explicit pending/error/completed labels, per-attempt portion selection, setup/integration documentation and desktop/mobile screenshots. Test device data is visibly SIMULATED; no live MQTT or hardware command was sent during development.

Validation: controller regressions, actual Node-RED persistence/restart, flow-preservation/contract tests and real FlowFuse browser interaction pass. Firmware test is blocked by missing g++; real ESP32/Wokwi acceptance and human review remain required before merge.

See node-red/dashboard/README.md and VERIFICATION.md for commands, evidence and limits.
