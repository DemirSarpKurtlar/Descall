// SPEECH=/path/to/speech.(wav|ogg) node e2e/voice-crackle/quiet.mjs — local only.
// Renders real speech through the voice chain (offline, Chromium) at several
// mic levels and prints how much speech leaves each stage. Needs `playwright`
// (PLAYWRIGHT_MODULE=/path/to/node_modules/playwright) with Chromium installed.
// CASES='[{"dbfs":-48},{"dbfs":-48,"noiseDbfs":-62}]' overrides the default set.
// Case options: noiseDbfs + noiseColor (pink | white | brown), clicks, speechOff,
// music, gate, preGain; `latency: true` = suppressor delay in samples (GTCRN
// 1530, RNNoise 992); `ripple: true` = comb check of the suppressor stage;
// dryDb + dryDelay ("auto" | samples) = the attenuation-limit experiment.
// JSON=1 prints one JSON line per case, incl. pause levels per stage and the
// noisy-reference metric the live harness used to report.
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
if (!process.env.SPEECH) {
  console.error("SPEECH=<speech audio file> is required (any file Chromium decodes: wav, ogg, mp3).");
  process.exit(2);
}
const speech = readFileSync(process.env.SPEECH);
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const server = await createServer({ root, configFile: false, cacheDir: "/tmp/vite-quiet-cache", logLevel: "error", server: { port: 5197, strictPort: false } });
await server.listen();
const browser = await pw.chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("console", (m) => { if (process.env.VERBOSE) console.log(`[page] ${m.text()}`); });
page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
await page.route("**/__speech", (route) => route.fulfill({ status: 200, body: speech, contentType: "application/octet-stream" }));
await page.goto(`http://localhost:${server.config.server.port}/e2e/voice-crackle/quiet.html`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });

const engines = (process.env.ENGINES || "gtcrn,rnnoise").split(",");
const modes = (process.env.MODES || "current").split(",");
const defaults = [
  { dbfs: -26 },
  { dbfs: -38 },
  { dbfs: -48 },
  { dbfs: -54 },
  { dbfs: -48, noiseDbfs: -62 },
  { dbfs: -26, noiseDbfs: -50 },
  { dbfs: -48, clicks: true },
];
const cases = process.env.CASES ? JSON.parse(process.env.CASES) : defaults;
for (const mode of modes) for (const engine of engines) for (const c of cases) {
  const r = await page.evaluate((o) => window.__run(o), { ...c, engine, mode, seconds: process.env.SECONDS ? Number(process.env.SECONDS) : null });
  const line = (s) => `${String(s.medianGainDb).padStart(6)} ${String(s.p10GainDb).padStart(6)} ${String(s.cut20Pct).padStart(5)}% ${String(s.cut40Pct).padStart(5)}%`;
  if (process.env.FRAMES) console.log("   frame dBFS p0/p10/p50/p90", JSON.stringify(r.framesDb));
  if (process.env.JSON) { console.log(JSON.stringify({ case: c, engine, latency: r.latency, ripple: r.ripple, pauses: r.pauses, noisyRef: r.noisyRef, supp: r.suppressed, gate: r.gated, out: r.out, outSpeechDbfs: r.outSpeechDbfs, lagMs: r.lagMs, watchdogNow: r.watchdogNow })); continue; }
  console.log(`${c.gate ? JSON.stringify(c.gate) : ""} ${mode.padEnd(9)} ${engine.padEnd(7)} speech ${String(r.dbfs).padStart(4)} noise ${String(r.noiseDbfs ?? "-").padStart(4)}${r.noiseDbfs != null ? (r.noiseColor || "pink")[0] : " "}${r.clicks ? " clicks" : "       "}${r.music != null ? ` music${r.music}` : ""}${r.speechOff ? " nospeech" : ""} | out ${String(r.outSpeechDbfs).padStart(6)} dBFS | supp ${line(r.suppressed)} | gate ${line(r.gated)} | out ${line(r.out)} | lag ${r.lagMs} warm ${r.warmupMs} | failsafe before ${r.watchdog} now ${r.watchdogNow}`);
}
console.log("columns per stage: median gain dB, p10 gain dB, speech frames cut > 20 dB, cut > 40 dB");
await browser.close();
await server.close();
