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
  localGatheringFailed,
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

// Local gathering failed (Dec 2026): no srflx and no relay gathered. Chrome
// lists candidates in getStats() only in pairs, so such links read as
// "no-remote-cands" before; the onicecandidate log tells them apart.
{
  assert.ok(LINK_FAIL_REASONS.includes("no-local-cands"));
  assert.equal(localGatheringFailed(null), false, "unknown is never a failure");
  assert.equal(localGatheringFailed({ total: 0, host: 0, srflx: 0, prflx: 0, relay: 0 }), true);
  assert.equal(localGatheringFailed({ total: 2, host: 2, srflx: 0, prflx: 0, relay: 0 }), true, "host only");
  assert.equal(localGatheringFailed({ total: 3, host: 2, srflx: 1, prflx: 0, relay: 0 }), false);
  assert.equal(localGatheringFailed({ total: 1, host: 0, srflx: 0, prflx: 0, relay: 1 }), false);
  const hostOnly = { total: 2, host: 2, srflx: 0, prflx: 0, relay: 0 };
  assert.equal(classifyLinkFailure({ trigger: "connect-timeout", turnConfigured: true, counts: {}, gathered: hostOnly }), "no-local-cands");
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: false, counts: { remoteCands: 3 }, gathered: hostOnly }), "no-local-cands");
  assert.equal(classifyLinkFailure({ trigger: "answer-timeout", gathered: hostOnly }), "answer-timeout", "signaling loss stays first");
  // getStats() still lists a relay / srflx candidate of this side (the log only
  // covers the ICE session after a restart): gathering did not fail.
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: true, counts: { localCands: 8, localRelay: 3, remoteCands: 4, remoteRelay: 3 }, gathered: { total: 14, host: 14, srflx: 0, prflx: 0, relay: 0 } }), "ice-failed");
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: true, counts: { localSrflx: 1, remoteCands: 2, remoteRelay: 1 }, gathered: hostOnly }), "no-relay");
  // With srflx gathered, the old reasons are unchanged.
  const ok = { total: 4, host: 2, srflx: 1, prflx: 0, relay: 1 };
  assert.equal(classifyLinkFailure({ trigger: "connect-timeout", turnConfigured: true, counts: {}, gathered: ok }), "no-remote-cands");
  assert.equal(classifyLinkFailure({ trigger: "connect-timeout", turnConfigured: true, counts: {} }), "no-remote-cands", "no log = old rule");

  const sent = [];
  const rep = createLinkFailureReporter({ send: (s) => sent.push(s), kind: "dm", platform: () => "web" });
  const pc = { getStats: async () => stats([]), getConfiguration: () => ({ iceServers: [{ urls: "turn:t.example:3478" }] }) };
  const r = await rep.report("dm", pc, { trigger: "connect-timeout", gathered: { total: 1, host: 1, srflx: 0, prflx: 0, relay: 0 } });
  assert.equal(r.linkFail, "no-local-cands");
  assert.equal(r.localGathered, 1);
  const clean = sanitizeCallTelemetry(r);
  assert.equal(clean.linkFail, "no-local-cands", "token passes the whitelist");
  assert.equal(clean.localGathered, 1, "localGathered is whitelisted");
  // Without `gathered` the field is left out.
  rep.reset();
  const r2 = await rep.report("dm", pc, { trigger: "connect-timeout" });
  assert.equal("localGathered" in r2, false);

  // useCall: both report sites pass the log, and refresh TURN once per call before restarting.
  const { readFileSync } = await import("node:fs");
  const hook = readFileSync(new URL("../hooks/useCall.js", import.meta.url), "utf8");
  assert.match(hook, /gathered = localIceLogRef\.current\?\.gathered\(pc\)/);
  assert.match(hook, /reportLinkFailure\("failed"\)/);
  assert.match(hook, /reportLinkFailure\("connect-timeout"\)/);
  assert.match(hook, /gatherRefreshTriedRef\.current = true;\s*refreshIceServers\(\)/);
  assert.ok(!/linkReporterRef\.current\?\.report\("dm", pc, \{ trigger: "/.test(hook), "no report without the local log");
}

// Dec 2026: Chrome drops every candidate pair (and with them the
// remote-candidate stats) once a connection failed, so a failed or timed out
// mesh link always read remoteCands 0 and was reported as "no-remote-cands".
// Measured in Chromium: a link with one remote candidate listed rr=1 pairs=1
// until ~13 s, then rr=0 pairs=0 once it went "failed". Mesh links pass what
// this side really added (meshRemoteIce) and gathered (meshIceReplay).
{
  const pruned = { localCands: 0, localRelay: 0, localSrflx: 0, remoteCands: 0, remoteRelay: 0 };
  const gathered = { total: 5, host: 2, srflx: 1, prflx: 0, relay: 2 };
  const remote = { total: 4, host: 2, srflx: 1, prflx: 0, relay: 1 };
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: true, counts: pruned }), "no-remote-cands", "stats alone: the old label");
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: true, counts: pruned, gathered, remote }), "ice-failed");
  assert.equal(classifyLinkFailure({ trigger: "connect-timeout", turnConfigured: true, counts: pruned, gathered, remote }), "connect-timeout");
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: true, counts: pruned, gathered, remote: { ...remote, relay: 0 } }), "remote-no-relay");
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: true, counts: pruned, gathered: { ...gathered, relay: 0 }, remote }), "no-relay");
  assert.equal(classifyLinkFailure({ trigger: "failed", turnConfigured: false, counts: pruned, gathered, remote }), "no-turn");
  // Nothing of the other side reached the ICE agent: still "no-remote-cands".
  const none = { total: 0, host: 0, srflx: 0, prflx: 0, relay: 0 };
  assert.equal(classifyLinkFailure({ trigger: "connect-timeout", turnConfigured: true, counts: pruned, gathered, remote: none }), "no-remote-cands");

  const sent = [];
  const rep = createLinkFailureReporter({ send: (s) => sent.push(s), kind: "group", platform: () => "electron" });
  const pc = { getStats: async () => stats([]), getConfiguration: () => ({ iceServers: [{ urls: "turn:t.example:3478" }] }) };
  const r = await rep.report("peer", pc, { trigger: "failed", gathered, remote });
  assert.equal(r.linkFail, "ice-failed");
  assert.equal(r.remoteAdded, 4);
  assert.equal(sanitizeCallTelemetry(r).remoteAdded, 4, "remoteAdded is whitelisted");
  rep.reset();
  const r2 = await rep.report("peer", pc, { trigger: "failed" });
  assert.equal("remoteAdded" in r2, false, "left out without a tally");

  // Both mesh hooks pass this side's evidence on every report.
  const { readFileSync } = await import("node:fs");
  for (const file of ["useGroupCall.js", "useServerVoice.js"]) {
    const src = readFileSync(new URL(`../hooks/${file}`, import.meta.url), "utf8");
    const calls = src.match(/linkReporterRef\.current\?\.report\([^;]*;/g) || [];
    assert.ok(calls.length >= 2, `${file}: report sites found`);
    for (const call of calls) assert.match(call, /\.\.\.linkEvidence\(/, `${file}: every report passes gathered + remote`);
    assert.match(src, /gathered: meshIceLogRef\.current\?\.gathered\(/, `${file}: gathered from the mesh log`);
    assert.match(src, /remote: remoteIceTallyRef\.current\?\.counts\(/, `${file}: remote from the tally`);
  }
}

console.log("linkFailureReport.selftest ok");
