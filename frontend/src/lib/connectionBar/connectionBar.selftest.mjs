// Run: node frontend/src/lib/connectionBar/connectionBar.selftest.mjs
import assert from "node:assert/strict";
import * as m from "./model.js";
import { createConnectionBarStore } from "./store.js";

// Levels -> bars / tones (draft legend: 4 Mükemmel, 3 İyi, 2 Orta, 1 Zayıf, 0 Ölçülüyor).
assert.equal(m.barsFor("excellent"), 4);
assert.equal(m.barsFor("good"), 3);
assert.equal(m.barsFor("fair"), 2);
assert.equal(m.barsFor("poor"), 1);
assert.equal(m.barsFor("measuring"), 0);
assert.equal(m.toneFor("good"), "ok");
assert.equal(m.toneFor("fair"), "fair");
assert.equal(m.toneFor("poor"), "bad");
assert.equal(m.toneFor("measuring"), "muted");
// Thresholds = classifyConnectionQuality (draft: <120 Mükemmel, 120-220 İyi, 220-400 / 3 % Orta, 400+ / 8 % Zayıf).
assert.equal(m.levelFromStats({ rttMs: 38, packetLossPct: 0 }), "excellent");
assert.equal(m.levelFromStats({ rttMs: 150 }), "good");
assert.equal(m.levelFromStats({ rttMs: 236 }), "fair");
assert.equal(m.levelFromStats({ rttMs: 100, packetLossPct: 3.5 }), "fair");
assert.equal(m.levelFromStats({ rttMs: 412 }), "poor");
assert.equal(m.levelFromStats({ rttMs: 60, packetLossPct: 9.2 }), "poor");
assert.equal(m.levelFromStats({}), null);
assert.equal(m.showMsInTag("fair") && m.showMsInTag("poor") && !m.showMsInTag("good") && !m.showMsInTag("excellent"), true);
assert.equal(m.levelFromLiveKit("lost"), "poor");
assert.equal(m.levelFromLiveKit("poor"), "fair");
assert.equal(m.levelFromLiveKit("unknown"), null);
assert.equal(m.metricTone("rtt", 412), "bad");
assert.equal(m.metricTone("loss", 9.2), "bad");
assert.equal(m.metricTone("jitter", 48), "fair");
assert.equal(m.audioQualityKey("fair").key, "cbar.audio.choppy");

// Wire round trip, same shape as backend sanitizeQuality.
const wire = m.encodeWire({ level: "poor", rtt: 412.4, loss: 9.2, jitter: 48, relay: true });
assert.deepEqual(wire, { l: 1, r: 412, p: 92, j: 48, d: 1 });
assert.deepEqual(m.decodeWire(wire), { level: "poor", rtt: 412, loss: 9.2, jitter: 48, relay: true });
assert.equal(m.decodeWire({ l: 7 }), null);
assert.equal(m.decodeWire({ l: 0 }).level, null, "0 = not measured yet");
const { createRequire } = await import("node:module");
const require = createRequire(import.meta.url);
const back = require("../../../backend/lib/connectionBar/model.js");
for (const e of [{ level: "excellent", rtt: 38, loss: 0, relay: false }, { level: "fair", rtt: 236, loss: 2 }, { level: "good" }]) {
  const w = m.encodeWire(e);
  assert.deepEqual(back.sanitizeQuality(w), w, "server keeps what the client sends");
}

// Tooltip parts: loss when >= 1 %, else the path.
assert.deepEqual(m.tipParts({ state: "excellent", rtt: 38, loss: 0, relay: false }), { rtt: 38, path: "direct" });
assert.deepEqual(m.tipParts({ state: "fair", rtt: 236, loss: 2, relay: false }), { rtt: 236, loss: 2 });
assert.equal(m.tipParts({ state: "measuring" }), null);

// History keeps 60 s, sparkline spans the width.
let h = [];
const t0 = 1_000_000;
for (let i = 0; i < 40; i += 1) h = m.pushHistory(h, { rtt: 100 + i * 10 }, t0 + i * 2000);
assert.ok(h.every((x) => t0 + 39 * 2000 - x.at <= m.HISTORY_MS));
const g = m.sparkGeometry(h, { width: 300, height: 46, now: t0 + 39 * 2000 });
assert.ok(g && g.line.startsWith("0,") && g.line.includes("300,"), "full window: 0..300");
assert.equal(g.line.split(" ").length, m.SPARK_POINTS);
assert.ok(g.area.endsWith(",46"));
assert.equal(m.sparkGeometry([], {}), null);

// Self = median link.
const agg = m.aggregateSelf([
  { level: "excellent", rtt: 30, relay: false },
  { level: "poor", rtt: 412, relay: true },
  { level: "good", rtt: 140, relay: false },
]);
assert.equal(agg.level, "good");
assert.equal(agg.rtt, 140);
assert.equal(agg.relay, true);

// Store.
let clock = 5_000_000;
const s = createConnectionBarStore({ now: () => clock });
let calls = 0;
s.subscribe(() => (calls += 1));
assert.equal(s.view("u2"), null, "no session: nothing");
s.begin("server", "ch-1", "me");
assert.equal(s.view("u2").state, "measuring", "in the call without data: measuring");
s.noteReport("u2", { l: 2, r: 236, p: 20 });
assert.equal(s.view("u2").state, "fair");
assert.equal(s.view("u2").source, "report");
s.noteLink("u2", s.fromStats({ quality: "poor", rttMs: 412, packetLossPct: 9.2, jitterMs: 48, relay: true, jitterQuality: "fair" }));
const v = s.view("u2");
assert.equal(v.state, "poor");
assert.equal(v.source, "link", "my measured link wins over their summary");
assert.equal(v.relay, true);
assert.equal(v.audio, "fair");
s.noteReport("me", { l: 4 });
assert.equal(s.view("me").state, "measuring", "my own echo is ignored");
s.setReconnecting("u2", true);
assert.equal(s.view("u2").state, "reconnecting");
s.setReconnecting("u2", false);
clock += 20_000;
assert.equal(s.view("u2").source, "report", "an old link falls back to their summary");
clock += 20_000;
assert.equal(s.view("u2").state, "measuring", "old link and old report expire");
// Self: socket ping when nothing measures me; mesh median otherwise.
assert.equal(s.selfMeasured(), false);
s.noteSocketRtt(28);
assert.equal(s.selfView().state, "excellent");
assert.equal(s.selfView().rtt, 28);
const first = s.shareDue();
assert.deepEqual(first, { l: 4, r: 28 });
assert.equal(s.shareDue(), null, "no change, no heartbeat yet: nothing to send");
clock += 10_001;
s.noteSocketRtt(30);
assert.ok(s.shareDue(), "heartbeat");
s.noteLink("u3", { rtt: 500 });
assert.equal(s.selfView().state, "poor");
assert.ok(s.shareDue(), "level change goes out at once");
// Refresh + card.
let refreshed = null;
const off = s.registerRefresh((id) => (refreshed = id));
assert.equal(s.refresh("u3"), true);
assert.equal(refreshed, "u3");
off();
assert.equal(s.canRefresh(), false);
s.openCard({ userId: "u3", name: "Mert" });
assert.equal(s.card().name, "Mert");
// DM screen share stream info (the old CallQualityHud popup rows) rides on the detail card.
const v0 = s.version();
s.setScreenStats("u3", { out: "VP9 · 1920×1080 · 30 fps", in: "" });
assert.deepEqual(s.screenStats("u3"), { out: "VP9 · 1920×1080 · 30 fps", in: "" });
assert.equal(s.screenStats("u4"), null, "only the person of that DM call");
const v1 = s.version();
assert.ok(v1 > v0);
s.setScreenStats("u3", { out: "VP9 · 1920×1080 · 30 fps", in: "" });
assert.equal(s.version(), v1, "same text = no re-render");
s.setScreenStats("u3", null);
assert.equal(s.screenStats("u3"), null);
s.setScreenStats("u3", { in: "H264 · 1280×720 · 24 fps" });
const before = calls;
s.end("group", "x");
assert.ok(s.session(), "end of another session is ignored");
s.end("server", "ch-1");
assert.equal(s.session(), null);
assert.equal(s.card(), null);
assert.equal(s.view("u3"), null);
assert.equal(s.screenStats("u3"), null, "end() drops the screen share info");
assert.ok(calls > before);
// CallOverlay feeds the DM screen share stats; the card shows them.
{
  const { readFileSync } = await import("node:fs");
  const here = new URL(".", import.meta.url);
  const overlay = readFileSync(new URL("../../components/CallOverlay.jsx", here), "utf8");
  assert.match(overlay, /connectionBarStore\.setScreenStats\(/, "CallOverlay feeds the DM screen share stats");
  assert.match(overlay, /formatScreenStats\(call\?\.screenStats\?\.out\)/);
  const host = readFileSync(new URL("../../components/connectionBar/ConnectionCardHost.jsx", here), "utf8");
  assert.match(host, /t\("Your screen"\)/);
  assert.match(host, /t\("Screen share"\)/);
}
console.log("connectionBar selftest: ok");
