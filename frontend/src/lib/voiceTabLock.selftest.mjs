// One voice tab per browser (lib/voiceTabLock.js) + LiveKit worker timers (lib/workerTimers.js).
// Run from frontend/: node src/lib/voiceTabLock.selftest.mjs
import assert from "node:assert/strict";
import { createVoiceTabLock, startedSessions } from "./voiceTabLock.js";
import { createWorkerTimers, installCriticalTimers, __resetCriticalTimers } from "./workerTimers.js";

// A BroadcastChannel bus shared by "tabs" (a real channel never echoes to its sender).
function bus() {
  const members = new Set();
  return () => {
    const ch = {
      handlers: new Set(),
      addEventListener: (t, fn) => ch.handlers.add(fn),
      removeEventListener: (t, fn) => ch.handlers.delete(fn),
      postMessage(data) {
        for (const other of members) if (other !== ch) other.handlers.forEach((fn) => fn({ data: structuredClone(data) }));
      },
      close: () => members.delete(ch),
    };
    members.add(ch);
    return ch;
  };
}

// 1. Tab B starts voice → tab A is told; B does not react to its own claim.
{
  const channel = bus();
  const seenA = [];
  const seenB = [];
  const a = createVoiceTabLock({ channel: channel(), tabId: "A", onTakenOver: (e) => seenA.push(e.kind) });
  const b = createVoiceTabLock({ channel: channel(), tabId: "B", onTakenOver: (e) => seenB.push(e.kind) });
  assert.equal(b.claim("server"), true);
  assert.deepEqual(seenA, ["server"]);
  assert.deepEqual(seenB, []);
  a.dispose();
  b.claim("dm");
  assert.deepEqual(seenA, ["server"], "a closed tab hears nothing");
  b.dispose();
}

// 2. No BroadcastChannel (Safari < 15.4): the storage event carries the claim.
{
  const store = new Map();
  const winListeners = new Set();
  const win = { addEventListener: (t, fn) => winListeners.add(fn), removeEventListener: (t, fn) => winListeners.delete(fn) };
  const storage = {
    setItem(k, v) {
      store.set(k, v);
    },
  };
  const seen = [];
  const a = createVoiceTabLock({ channel: null, win, storage, tabId: "A", onTakenOver: (e) => seen.push(e.kind) });
  const b = createVoiceTabLock({ channel: null, win: { addEventListener() {}, removeEventListener() {} }, storage, tabId: "B" });
  b.claim("group");
  // The browser fires `storage` in the OTHER tabs only.
  winListeners.forEach((fn) => fn({ key: "descall:voice-tab-claim", newValue: store.get("descall:voice-tab-claim") }));
  assert.deepEqual(seen, ["group"]);
  a.dispose();
  assert.equal(winListeners.size, 0);
}

// 3. Which sessions started (claim only on a real start, not on every render).
{
  assert.deepEqual(startedSessions(null, { server: true, serverChannelId: "c1" }), ["server"]);
  assert.deepEqual(startedSessions({ server: true, serverChannelId: "c1" }, { server: true, serverChannelId: "c1" }), []);
  assert.deepEqual(startedSessions({ server: true, serverChannelId: "c1" }, { server: true, serverChannelId: "c2" }), ["server"], "moved channel");
  assert.deepEqual(startedSessions({ dm: false }, { dm: true, group: true }), ["dm", "group"]);
  assert.deepEqual(startedSessions({ dm: true }, { dm: false }), []);
}

// 4. Worker timers drive LiveKit's CriticalTimers; window timers stay when no Worker exists.
{
  const posted = [];
  const worker = { postMessage: (m) => posted.push(m), onmessage: null };
  const timers = createWorkerTimers({ makeWorker: () => worker });
  assert.equal(timers.worker, true);
  let fired = 0;
  const id = timers.setTimeout((x) => { fired += x; }, 5000, 2);
  assert.deepEqual(posted[0], { op: "set", id, ms: 5000, repeat: false });
  worker.onmessage({ data: { id } });
  worker.onmessage({ data: { id } });
  assert.equal(fired, 2, "a timeout fires once");
  const iv = timers.setInterval(() => { fired += 1; }, 1000);
  worker.onmessage({ data: { id: iv } });
  worker.onmessage({ data: { id: iv } });
  assert.equal(fired, 4, "an interval repeats");
  timers.clearInterval(iv);
  assert.deepEqual(posted.at(-1), { op: "clear", id: iv });
  worker.onmessage({ data: { id: iv } });
  assert.equal(fired, 4, "cleared");

  const CriticalTimers = { setTimeout: null, setInterval: null, clearTimeout: null, clearInterval: null };
  __resetCriticalTimers();
  assert.equal(installCriticalTimers(CriticalTimers, timers), true);
  assert.equal(CriticalTimers.setInterval, timers.setInterval);
  assert.equal(installCriticalTimers(CriticalTimers, timers), false, "installed once");

  const none = createWorkerTimers({ makeWorker: () => null });
  assert.equal(none.worker, false);
  __resetCriticalTimers();
  const Other = { setTimeout: "orig" };
  assert.equal(installCriticalTimers(Other, none), false, "no worker: LiveKit keeps its window timers");
  assert.equal(Other.setTimeout, "orig");
}

console.log("voiceTabLock selftest ok");
