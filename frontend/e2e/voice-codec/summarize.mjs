// node e2e/voice-codec/summarize.mjs <file>: average bench.js JSON lines per case (all seeds together).
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2], "utf8").split("\n").filter((l) => l.startsWith("{"));
const groups = new Map();
for (const line of lines) {
  const r = JSON.parse(line);
  const { seed, ...params } = r.params;
  const key = JSON.stringify(params);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}
const avg = (xs) => Math.round((10 * xs.reduce((a, b) => a + b, 0)) / xs.length) / 10;
for (const [key, rs] of groups) {
  const mic = (r) => r.inbound.find((s) => s.mid === "0") || r.inbound[0];
  console.log(
    key,
    `n=${rs.length}`,
    JSON.stringify({
      kbps: avg(rs.map((r) => mic(r).kbps)),
      packets: avg(rs.map((r) => mic(r).packets)),
      concealedPct: avg(rs.map((r) => mic(r).concealedPct)),
      concealmentEvents: avg(rs.map((r) => mic(r).concealmentEvents)),
      accelMs: avg(rs.map((r) => mic(r).accelMs)),
      decelMs: avg(rs.map((r) => mic(r).decelMs)),
      jbMs: avg(rs.map((r) => mic(r).jbMs)),
      onsetDb: avg(rs.map((r) => r.onsetDb)),
      voicedAbsErrDb: avg(rs.map((r) => r.voicedAbsErrDb)),
      tailDb: avg(rs.map((r) => r.tailDb)),
      dropoutPct: avg(rs.map((r) => r.dropoutPct)),
      pauseDb: avg(rs.map((r) => r.pauseDb)),
    })
  );
}
