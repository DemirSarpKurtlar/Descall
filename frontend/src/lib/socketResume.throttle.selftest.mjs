// Background timer throttling vs the socket resume watchdog (lib/socketResume.js).
// Before: a hidden tab's throttled timers (Chrome 1 s / once a minute, Safari steps far
// past 4 s, Firefox budget) made the 1 s heartbeat look like a freeze, so coming back
// to a long voice session probed the socket, and a slow ack reconnected it (the voice
// seat was re-taken, a drop). Server pings handled inside the gap prove the page ran.
// A real freeze (no JS at all) still probes.
// Run from frontend/: node src/lib/socketResume.throttle.selftest.mjs
import assert from "node:assert/strict";

const listeners = {};
const target = () => ({
  addEventListener(ev, fn) { (listeners[ev] ||= new Set()).add(fn); },
  removeEventListener(ev, fn) { listeners[ev]?.delete(fn); },
});
globalThis.window = target();
globalThis.document = { ...target(), visibilityState: "visible" };
const fire = (ev) => [...(listeners[ev] || [])].forEach((fn) => fn({ type: ev }));

// Captured timers: the heartbeat interval is driven by hand.
let tickFn = null;
globalThis.setInterval = (fn, ms) => {
  if (ms === 1000) tickFn = fn;
  return 1;
};
globalThis.clearInterval = () => {};

const { installSocketResumeWatchdog } = await import("./socketResume.js");

function fakeSocket() {
  const engineHandlers = {};
  const s = {
    connected: true,
    active: true,
    disconnects: 0,
    pings: [],
    io: {
      engine: { readyState: "open", _pingInterval: 12000, on: (ev, fn) => { engineHandlers[ev] = fn; }, off() {} },
      on() {},
      off() {},
    },
    on() {},
    off() {},
    disconnect() { s.disconnects += 1; s.connected = false; },
    connect() {},
    timeout(ms) { return { emit: (ev, ack) => s.pings.push({ ev, ms, ack }) }; },
    packet: () => engineHandlers.packet?.(),
  };
  return s;
}

function run(script) {
  let t = 0;
  const socket = fakeSocket();
  const w = installSocketResumeWatchdog(socket, { now: () => t, log: () => {}, connection: null });
  document.visibilityState = "hidden";
  fire("visibilitychange");
  for (const [kind, at] of script) {
    t = at;
    if (kind === "tick") tickFn?.();
    else if (kind === "rx") socket.packet();
    else if (kind === "visible") {
      document.visibilityState = "visible";
      fire("visibilitychange");
    }
  }
  socket.dispose = () => w.dispose();
  return socket;
}

// 1. Throttled but alive: ticks every 10 s, a server ping (every 12 s) handled between them.
{
  const script = [];
  for (let i = 1; i <= 30; i++) {
    script.push(["rx", i * 10_000 - 5_000]);
    script.push(["tick", i * 10_000]);
  }
  script.push(["rx", 302_000]);
  script.push(["visible", 302_500]);
  const s = run(script);
  assert.equal(s.pings.length, 0, "no probe: the page ran the whole time (timers were only throttled)");
  assert.equal(s.disconnects, 0);
  s.dispose();
}

// 2. Real freeze (iOS suspended the page): no tick and no packet for 60 s, queued packets
//    land right at the end → still probed, and an unanswered probe reconnects.
{
  const s = run([
    ["tick", 1000],
    ["rx", 1500],
    ["tick", 2000],
    ["rx", 61_000],
    ["visible", 61_050],
  ]);
  assert.equal(s.pings.length, 1, "a frozen page is probed on return");
  s.pings[0].ack(new Error("timeout"));
  assert.equal(s.disconnects, 1, "the zombie socket is dropped");
  s.dispose();
}

// 3. Throttled gaps without any packet inside (quiet link between pings) still probe: no proof of life.
{
  const s = run([
    ["tick", 1000],
    ["tick", 9000],
    ["visible", 9100],
  ]);
  assert.equal(s.pings.length, 1);
  s.dispose();
}

console.log("socketResume throttle selftest ok");
process.exit(0);
