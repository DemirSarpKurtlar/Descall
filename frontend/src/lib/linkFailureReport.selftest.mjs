// Per-link failure reasons for call:telemetry, no personal data.
// Run from frontend/: node src/lib/linkFailureReport.selftest.mjs
import assert from "node:assert/strict";
import {
  LINK_FAIL_REASONS,
  classifyLinkFailure,
  configHasTurn,
  countCandidates,
  createLinkFailureReporter,
  linkPlatformTag,
} from "./linkFailureReport.js";
import { sanitizeCallTelemetry } from "./callTelemetry.js";

const stats = (list) => new Map(list.map((s, i) => [`id${i}`, s]));
const report = stats([
  { type: "local-candidate", candidateType: "host", address: "192.168.1.5", port: 5000 },
  { type: "local-candidate", candidateType: "srflx", address: "203.0.113.9" },
  { type: "local-candidate", candidateType: "relay", address: "198.51.100.2" },
  { type: "remote-candidate", candidateType: "host" },
  { type: "remote-candidate", candidateType: "relay" },
  { type: "candidate-pair", state: "failed" },
]);
assert.deepEqual(countCandidates(report), { localCands: 3, localRelay: 1, localSrflx: 1, remoteCands: 2, remoteRelay: 1 });
assert.deepEqual(countCandidates([{ type: "local-candidate", candidateType: "host" }]).localCands, 1, "arrays work too");
assert.equal(countCandidates(null).localCands, 0);

// Reasons, most specific first.
const full = { localCands: 3, localRelay: 1, remoteCands: 2, remoteRelay: 1 };
assert.equal(classifyLinkFailure({ trigger: "answer-timeout", turnConfigured: true, counts: full }), "answer-timeout");
assert.equal(classifyLinkFailure({ turnConfigured: true, counts: { ...full, remoteCands: 0 } }), "no-remote-cands");
assert.equal(classifyLinkFailure({ turnConfigured: false, counts: full }), "no-turn");
assert.equal(classifyLinkFailure({ turnConfigured: true, counts: { ...full, localRelay: 0 } }), "no-relay");
assert.equal(classifyLinkFailure({ turnConfigured: true, counts: { ...full, remoteRelay: 0 } }), "remote-no-relay");
assert.equal(classifyLinkFailure({ trigger: "connect-timeout", turnConfigured: true, counts: full }), "connect-timeout");
assert.equal(classifyLinkFailure({ turnConfigured: true, counts: full }), "ice-failed");
for (const r of LINK_FAIL_REASONS) assert.ok(sanitizeCallTelemetry({ linkFail: r }).linkFail === r, `${r} passes the telemetry whitelist`);

assert.equal(configHasTurn({ iceServers: [{ urls: "stun:s:3478" }, { urls: ["turns:t:443?transport=tcp"] }] }), true);
assert.equal(configHasTurn({ iceServers: [{ urls: "stun:s:3478" }] }), false);
assert.equal(configHasTurn(null), false);

assert.equal(linkPlatformTag({ Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" } }), "android-app");
assert.equal(linkPlatformTag({ Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios" } }), "ios-app");
assert.equal(linkPlatformTag({ __TAURI__: {} }), "tauri");
assert.equal(linkPlatformTag({ navigator: { userAgent: "Mozilla/5.0 Electron/33" } }), "electron");
assert.equal(linkPlatformTag({ navigator: { userAgent: "Mozilla/5.0" } }), "web");

// Reporter: once per link episode, re-armed on connect, bounded per session.
{
  const sent = [];
  let t = 50_000;
  const rep = createLinkFailureReporter({ send: (s) => sent.push(s), kind: "server", platform: () => "web", maxPerSession: 3, now: () => t });
  const pc = {
    getStats: async () => stats([
      { type: "local-candidate", candidateType: "host", address: "10.0.0.2" },
      { type: "remote-candidate", candidateType: "srflx", address: "203.0.113.50" },
    ]),
    getConfiguration: () => ({ iceServers: [{ urls: "turn:t:3478?transport=udp", username: "1700000000:user-abc", credential: "secret" }] }),
  };
  const first = await rep.report("8d2e5c1a-0000-4000-8000-000000000001", pc, { trigger: "failed", since: 20_000 });
  assert.equal(first.linkFail, "no-relay");
  assert.equal(first.linkAgeS, 30);
  assert.equal(await rep.report("8d2e5c1a-0000-4000-8000-000000000001", pc), null, "once per episode");
  rep.connected("8d2e5c1a-0000-4000-8000-000000000001");
  assert.ok(await rep.report("8d2e5c1a-0000-4000-8000-000000000001", pc), "a new episode after it connected again");
  await rep.report("b", pc);
  assert.equal(await rep.report("c", pc), null, "session cap");
  assert.equal(sent.length, 3);
  // Nothing personal leaves the client: no address, no id, no credential.
  const wire = JSON.stringify(sent.map(sanitizeCallTelemetry));
  for (const bad of ["10.0.0.2", "203.0.113.50", "8d2e5c1a", "user-abc", "secret", "turn:t"]) assert.ok(!wire.includes(bad), `${bad} never sent`);
  const clean = sanitizeCallTelemetry(sent[0]);
  assert.deepEqual(clean, {
    kind: "server",
    result: "link-failed",
    linkFail: "no-relay",
    turn: true,
    localCands: 1,
    localRelay: 0,
    remoteCands: 1,
    remoteRelay: 0,
    linkAgeS: 30,
    platform: "web",
  });
  // A pc whose stats throw still reports (counts unknown).
  const broken = { getStats: async () => { throw new Error("closed"); }, getConfiguration: () => ({ iceServers: [] }) };
  rep.reset();
  const r2 = await rep.report("x", broken, { trigger: "answer-timeout" });
  assert.equal(r2.linkFail, "answer-timeout");
}

console.log("linkFailureReport.selftest ok");
