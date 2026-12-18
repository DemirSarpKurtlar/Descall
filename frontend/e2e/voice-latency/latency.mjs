// Voice latency harness, local only (never prod, no server, no database).
//
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core CHROME_PATH=/usr/bin/google-chrome \
//     node e2e/voice-latency/latency.mjs
//
// OFFLINE=1 (default on) prints the algorithmic delay of every single stage
// (highpass, RNNoise, GTCRN, Speex, soft gate, compressor, limiter, HRTF panner).
// CASES='[{"mode":"raw"},{"mode":"ns"},{"mode":"ns","cap":"dsp"},{"mode":"raw","rx":"spatial"}]'
// picks the live runs (query params of latency.html: mode raw | ns, cap rnnoise | dsp,
// rx element | boost | spatial, quality good | fair | poor, jbt "120,null", seconds).
// JSON=1 prints the raw result objects.
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pwPath = process.env.PLAYWRIGHT_CORE || process.env.PLAYWRIGHT_MODULE || "playwright-core";
const pw = await import(pwPath.endsWith(".js") || !pwPath.startsWith("/") ? pwPath : path.join(pwPath, "index.js"));
const chromium = pw.chromium || pw.default?.chromium;
const server = await createServer({ root, configFile: false, cacheDir: "/tmp/vite-latency-cache", logLevel: "error", optimizeDeps: { entries: ["e2e/voice-latency/latency.html"] }, server: { port: 5198, strictPort: false } });
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const url = (qs) => `http://localhost:${server.config.server.port}/e2e/voice-latency/latency.html?${qs}`;

async function openPage(qs = "") {
  const page = await browser.newPage();
  page.on("console", (m) => { if (process.env.VERBOSE) console.log(`[page] ${m.text()}`); });
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  await page.goto(url(qs));
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  return page;
}

if (process.env.OFFLINE !== "0") {
  const page = await openPage();
  const stages = (process.env.STAGES || "highpass,rnnoise,gtcrn,speex,gate,compressor,limiter,panner").split(",");
  const res = await page.evaluate((s) => window.__offline(s), stages);
  console.log("offline stage delay (algorithmic):");
  for (const r of res) console.log(`  ${r.stage.padEnd(11)} ${String(r.xcorrSamples).padStart(5)} samples = ${String(r.xcorrMs).padStart(6)} ms   (burst onset ${r.onsetMs} ms)`);
  await page.close();
}

const cases = process.env.CASES ? JSON.parse(process.env.CASES) : [
  { mode: "raw" },
  { mode: "ns", cap: "dsp" },
  { mode: "ns" },
  { mode: "raw", rx: "boost" },
  { mode: "raw", rx: "spatial" },
  { mode: "raw", quality: "fair" },
  { mode: "raw", quality: "poor" },
];
for (const c of cases) {
  const qs = new URLSearchParams({ seconds: String(process.env.SECONDS || 20), ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])) });
  const page = await openPage(qs.toString());
  const r = await page.evaluate(() => window.__live());
  if (process.env.JSON) console.log(JSON.stringify({ case: c, ...r }));
  const m = (k) => (r.lags[k] ? `${r.lags[k].median}` : "-");
  const last = r.timeline[r.timeline.length - 1] || {};
  console.log(
    `live ${JSON.stringify(c)} engine=${r.engine} codec=${r.codec}\n` +
    `  arrival lag (ms, median): mic ${m("mic")} | sent ${m("sent")} | remote ${m("remote")} | ${r.lags.breakout ? `breakout ${m("breakout")}` : `rxGraph ${m("rxGraph")}`} | extraCtxHop ${m("extraCtxHop")}\n` +
    `  remote first/last third: ${r.lags.remote?.firstThird} / ${r.lags.remote?.lastThird}   stats: jb ${last.jbMs} ms, target ${last.jbTargetMs}, min ${last.jbMinMs}, proc ${last.procMs}, playout ${last.playoutMs}, receiver.jitterBufferTarget ${last.receiverTarget}\n` +
    `  ctx latency: ${JSON.stringify(r.ctx)}`,
  );
  if (r.autoLog?.length) console.log(`  stats ticks (last): ${JSON.stringify(r.autoLog)}`);
  if (c.stall) {
    const series = c.stallCtx === "rec" ? r.sentSeries : c.stallCtx === "prod" ? r.rxSeries : r.hopSeries;
    const label = c.stallCtx === "rec" ? "sent" : c.stallCtx === "prod" ? "rxGraph" : "extraCtxHop";
    console.log(`  ${label} lag per burst: ${series.join(" ")}${r.sourceDrains != null ? `   (NS source drains: ${r.sourceDrains})` : ""}`);
  }
  if (c.jbt) console.log(`  remote lag per burst: ${r.remoteSeries.join(" ")}`);
  await page.close();
}
await browser.close();
await server.close();
