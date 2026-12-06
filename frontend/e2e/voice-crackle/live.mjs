// SPEECH=/path/to/speech.(wav|ogg) node e2e/voice-crackle/live.mjs — local only.
// Real-time run of acquireVoiceMicStream (shipped pipeline) with real speech as
// the fake mic. CASES='[{"dbfs":-48},{"dbfs":-48,"muteAt":"5,8"}]' (query params of live.html).
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
if (!process.env.SPEECH) {
  console.error("SPEECH=<speech audio file> is required.");
  process.exit(2);
}
const speech = readFileSync(process.env.SPEECH);
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const server = await createServer({ root, configFile: false, cacheDir: "/tmp/vite-live-cache", logLevel: "error", server: { port: 5196, strictPort: false } });
await server.listen();
const browser = await pw.chromium.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const cases = process.env.CASES ? JSON.parse(process.env.CASES) : [{ dbfs: -26 }, { dbfs: -48 }, { dbfs: -48, muteAt: "6,9" }];
for (const c of cases) {
  const page = await browser.newPage();
  page.on("console", (m) => { if (process.env.VERBOSE) console.log(`[page] ${m.text()}`); });
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  await page.route("**/__speech", (route) => route.fulfill({ status: 200, body: speech, contentType: "application/octet-stream" }));
  const qs = new URLSearchParams({ seconds: String(process.env.SECONDS || 20), ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])) });
  await page.goto(`http://localhost:${server.config.server.port}/e2e/voice-crackle/live.html?${qs}`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const r = await page.evaluate(() => window.__live());
  console.log(JSON.stringify({ case: c, ...r }));
  await page.close();
}
await browser.close();
await server.close();
