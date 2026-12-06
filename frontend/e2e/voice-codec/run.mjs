// node e2e/voice-codec/run.mjs  - local only (never production). Needs `playwright`
// resolvable (PLAYWRIGHT_MODULE=/path/to/node_modules/playwright/index.js) with chromium.
// CASES env: JSON array of query objects for bench.js, e.g.
//   CASES='[{"dtx":"on"},{"dtx":"off"},{"dtx":"on","loss":0.1,"jitter":40}]'
// Query keys: seconds, loss (0..1), jitter (ms), dtx (on|off|app), plan (app|legacy),
// screen=1 (A also sends a stereo screen-audio m-line), maxbr (sender maxBitrate),
// reoffer=1 (B re-offers with an ICE restart before the measurement), boost=1
// (play the remote mic through voiceGain at 150 % and check the graph output).
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const chromium = pw.chromium || pw.default?.chromium;
const server = await createServer({ root, configFile: false, cacheDir: "/tmp/vite-codec-cache", logLevel: "error", server: { port: 5198, strictPort: false } });
await server.listen();
const base = `http://localhost:${server.config.server.port}/e2e/voice-codec/${process.env.PAGE || "bench.html"}`;
const cases = JSON.parse(process.env.CASES || '[{"dtx":"on"},{"dtx":"off"}]');
// HEADED=1 (under xvfb-run) uses the full browser; CHANNEL=chrome the installed Google Chrome.
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: process.env.CHANNEL || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
for (const c of cases) {
  const page = await browser.newPage();
  page.on("console", (m) => { if (process.env.VERBOSE) console.log(`[page] ${m.text()}`); });
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  await page.goto(`${base}?${new URLSearchParams(c)}`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await page.evaluate(() => window.__run());
  const r = await page.evaluate(() => window.__result);
  console.log(JSON.stringify(r));
  await page.close();
}
await browser.close();
await server.close();
