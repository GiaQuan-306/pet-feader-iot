// Real Node-RED processes with isolated localfilesystem context and JSONL files.
// The test flow has NO MQTT nodes; all outbound commands are discarded.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const cp = require("node:child_process"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runtimePath() {
  if (process.env.NODE_RED_HOME)
    return require.resolve(process.env.NODE_RED_HOME);
  try {
    return require.resolve("node-red");
  } catch {}
  return require.resolve("node-red", {
    paths: [
      path.join(process.env.APPDATA || os.homedir(), "npm", "node_modules"),
      "/usr/local/lib/node_modules",
      "/usr/lib/node_modules",
    ],
  });
}
async function phase(dir, number) {
  const RED = require(runtimePath());
  const server = http.createServer();
  RED.init(server, {
    ...require(path.join(root, "settings.example.js")),
    userDir: dir,
    flowFile: path.join(dir, "flows.json"),
    httpAdminRoot: false,
    httpNodeRoot: false,
    logging: { console: { level: "off" } },
    functionGlobalContext: {},
    editorTheme: { projects: { enabled: false } },
    externalModules: { autoInstall: false },
  });
  const captured = [];
  RED.nodes.registerType("test-capture", function (config) {
    RED.nodes.createNode(this, config);
    this.on("input", (msg) => captured.push(msg.payload));
  });
  try {
    await RED.start();
    const until = Date.now() + 10000;
    while (!RED.nodes.getNode("1cadaa7215fb4a50") && Date.now() < until)
      await delay(25);
    const controller = RED.nodes.getNode("1cadaa7215fb4a50");
    assert(controller, "Controller must start");
    const flow = controller.context().flow,
      local = controller.context();
    const fresh = () =>
      flow.set("lastStock", {
        at: Date.now(),
        level: 80,
        cooldownSeconds: 30,
        busy: false,
        sensorValid: true,
      });
    async function send(topic, payload) {
      const start = captured.length;
      controller.receive({ topic, payload });
      // Function-node delivery and downstream file writes are asynchronous.
      const deadline = Date.now() + 3000;
      while (captured.length === start && Date.now() < deadline)
        await delay(10);
      assert(captured.length > start, "No controller response for " + topic);
      return captured.slice(start);
    }
    if (number === "1") {
      await send("cooldown", 30);
      const localNow = new Date(Date.now() + 7 * 3600000),
        day = String(localNow.getUTCDay() || 7);
      const time = localNow.toISOString().slice(11, 16);
      await send("schedule/" + day, [{ time, portion: "S" }]);
      fresh();
      await send("tick");
      const completed = flow.get("pendingFeed");
      assert(completed);
      await send("state", {
        event: "FEED",
        commandId: completed.commandId,
        result: "STARTED",
      });
      await send("state", {
        event: "FEED",
        commandId: completed.commandId,
        result: "SUCCESS",
      });
      // Set up a second unresolved command, after its prior cooldown, without moving the host clock.
      flow.set("lastFeedSuccess", Date.now() - 31000);
      fresh();
      await send("select", "M");
      await send("manual");
      const pending = flow.get("pendingFeed");
      assert(pending);
      await send("select", "L");
      const expected = {
        config: flow.get("feederConfig"),
        seen: flow.get("scheduleSeen"),
        pending,
        lastFeedSuccess: flow.get("lastFeedSuccess"),
      };
      fs.writeFileSync(
        path.join(dir, "expected.json"),
        JSON.stringify(expected),
      );
      await delay(1200);
    } else {
      const expected = JSON.parse(
        fs.readFileSync(path.join(dir, "expected.json"), "utf8"),
      );
      assert.deepEqual(flow.get("feederConfig"), expected.config);
      assert.deepEqual(flow.get("scheduleSeen"), expected.seen);
      assert.deepEqual(flow.get("pendingFeed"), expected.pending);
      assert.equal(flow.get("lastFeedSuccess"), expected.lastFeedSuccess);
      assert.equal(local.get("selection"), null);
      assert.equal(flow.get("lastStock"), null);
      await send("tick");
      fresh();
      await send("select", "L");
      const blocked = await send("manual");
      assert(blocked.some((p) => p.reason === "COMMAND_PENDING"));
      assert(!captured.some((p) => p.result === "COMMAND_ISSUED"));
      await send("state", {
        event: "FEED",
        commandId: expected.pending.commandId,
        result: "SUCCESS",
      });
      assert.equal(flow.get("pendingFeed"), null);
      const completedAt = flow.get("lastFeedSuccess");
      await send("state", {
        event: "FEED",
        commandId: expected.pending.commandId,
        result: "SUCCESS",
      });
      assert.equal(flow.get("lastFeedSuccess"), completedAt);
      await delay(150);
    }
  } finally {
    await RED.stop();
    server.close();
  }
}
async function main() {
  if (process.argv[2] === "--phase")
    return phase(process.argv[3], process.argv[4]);
  runtimePath(); // Fail clearly before creating any temporary files if Node-RED is missing.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petfeeder-runtime-"));
  try {
    const flows = JSON.parse(
      fs.readFileSync(path.join(root, "flows.json"), "utf8"),
    );
    const wanted = new Set([
      "1cadaa7215fb4a50",
      "9aa4866e608e45c9",
      "646f6a1df6044ef1",
      "78c6e6ac355a4cff",
      "54414551b74c4845",
      "0deb1300249c4b6f",
    ]);
    const fixture = flows.filter((n) => wanted.has(n.id));
    const controller = fixture.find((n) => n.id === "1cadaa7215fb4a50");
    fixture.push({
      id: controller.z,
      type: "tab",
      label: "Isolated persistence test",
    });
    fixture.push({
      id: "capture",
      type: "test-capture",
      z: controller.z,
      wires: [],
    });
    controller.wires = [
      [],
      ["54414551b74c4845"],
      ["capture", "9aa4866e608e45c9"],
    ];
    fixture.find((n) => n.id === "9aa4866e608e45c9").wires = [
      ["646f6a1df6044ef1"],
      ["54414551b74c4845"],
    ];
    assert(!fixture.some((n) => n.type.startsWith("mqtt")));
    fs.writeFileSync(path.join(dir, "flows.json"), JSON.stringify(fixture));
    let historyBefore, eventsBefore;
    for (const number of ["1", "2"]) {
      const child = cp.spawnSync(
        process.execPath,
        [__filename, "--phase", dir, number],
        {
          encoding: "utf8",
          timeout: 25000,
          env: { ...process.env, PETFEEDER_LOG_DIR: dir },
        },
      );
      assert.equal(
        child.status,
        0,
        child.error?.message || child.stderr || child.stdout,
      );
      const history = fs.readFileSync(
        path.join(dir, "feeding-history.jsonl"),
        "utf8",
      );
      const events = fs.readFileSync(path.join(dir, "events.jsonl"), "utf8");
      const rows = history
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      if (number === "1") {
        assert.deepEqual(
          rows.map((p) => p.result),
          ["STARTED", "SUCCESS"],
        );
        historyBefore = history;
        eventsBefore = events;
      } else {
        assert(history.startsWith(historyBefore));
        assert(events.startsWith(eventsBefore));
        assert.deepEqual(
          rows.map((p) => p.result),
          ["STARTED", "SUCCESS", "SUCCESS"],
        );
        assert.equal(
          events
            .trim()
            .split(/\r?\n/)
            .map(JSON.parse)
            .filter((p) => p.result === "COMMAND_ISSUED").length,
          2,
        );
      }
    }
    console.log(
      "PASS: real Node-RED restart preserves config, slots and pending lock; requires new telemetry; JSONL logs append and duplicate ACKs are excluded. No MQTT commands sent.",
    );
  } finally {
    const resolved = path.resolve(dir),
      tempRoot = path.resolve(os.tmpdir()) + path.sep;
    assert(
      resolved.startsWith(tempRoot) &&
        path.basename(resolved).startsWith("petfeeder-runtime-"),
    );
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
