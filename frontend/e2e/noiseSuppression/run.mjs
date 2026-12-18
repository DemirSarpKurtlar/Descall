// node e2e/noiseSuppression/run.mjs  (PLAYWRIGHT_MODULE=<playwright or playwright-core>, CHROME_PATH optional)
//
// Proves which noise suppressor really runs in the shipped mic pipeline, in a real browser
// (Dec 2026, owner report "@demir hesabımda gürültü engelleme çalışmıyor, ses raw geliyor";
// prod: 323 of 630 suppressed sessions in two weeks ran "dsp" = no noise removal):
//   1. the descall.com CSP: without 'wasm-unsafe-eval' no WebAssembly compiles, so RNNoise /
//      Speex never load and every web session falls to "dsp"; with it, RNNoise runs.
//   2. the remembered engine cap: the old never-expiring "dsp" is dropped (RNNoise again),
//      a fresh dated cap still applies, an expired one does not.
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { SITE_CSP } from "../../public/security-policy.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const chromium = pw.chromium || pw.default?.chromium;
const liveCsp = SITE_CSP.replace(" 'wasm-unsafe-eval'", ""); // what descall.com sent before this fix
let csp = SITE_CSP;

const server = await createServer({
  root,
  configFile: false,
  cacheDir: "/tmp/vite-ns-engine-cache",
  logLevel: "error",
  server: { port: 5197, strictPort: false, hmr: false },
  plugins: [{
    name: "site-csp",
    configureServer(s) {
      s.middlewares.use((req, res, next) => {
        if (req.url?.startsWith("/e2e/noiseSuppression/engine.html")) res.setHeader("Content-Security-Policy", csp);
        next();
      });
    },
  }],
});
await server.listen();
const port = server.config.server.port;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});

const DAY = 24 * 60 * 60 * 1000;
const problems = [];
const check = (ok, msg) => { console.log(`[e2e-ns] ${ok ? "ok" : "FAIL"} - ${msg}`); if (!ok) problems.push(msg); };

async function run(name, { siteCsp, storage = {} }) {
  csp = siteCsp;
  const ctx = await browser.newContext({ permissions: ["microphone"] });
  await ctx.addInitScript((items) => {
    if (sessionStorage.getItem("__seeded")) return;
    sessionStorage.setItem("__seeded", "1");
    for (const [k, v] of Object.entries(items)) {
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, typeof v === "function" ? v() : v);
    }
  }, storage);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  page.on("console", (m) => { if (/NoiseSuppression|wasm|WebAssembly|Content Security/i.test(m.text())) console.log(`[page] ${m.text().slice(0, 240)}`); });
  await page.goto(`http://localhost:${port}/e2e/noiseSuppression/engine.html`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const r = await page.evaluate(() => window.__engine());
  console.log(`[e2e-ns] ${name}: ${JSON.stringify(r)}`);
  await ctx.close();
  return r;
}

const cap = (c, reason, ageMs) => JSON.stringify({ v: 2, cap: c, reason, at: Date.now() - ageMs });

// 1. CSP
const live = await run("live descall.com CSP", { siteCsp: liveCsp });
check(live.wasm !== "ok", `live CSP blocks WebAssembly (${live.wasm})`);
// The RNNoise worklet cannot compile its WebAssembly either: it outputs nothing, the dead-stage
// check replaces it. Until this fix that step wrote "dsp" to the device for good.
check(live.engine !== "rnnoise" && live.reason === "dead", `live CSP: RNNoise dies and is replaced (engine ${live.engine}, ${live.reason})`);
const fixed = await run("new CSP", { siteCsp: SITE_CSP });
check(fixed.wasm === "ok", "new CSP compiles WebAssembly");
check(fixed.engine === "rnnoise", `new CSP: RNNoise runs (engine ${fixed.engine})`);

// 2. remembered cap
const legacy = await run("old never-expiring cap", { siteCsp: SITE_CSP, storage: { "descall:noiseSuppressionEngineCap": "dsp" } });
check(legacy.engine === "rnnoise", `an old "dsp" cap no longer turns suppression off (engine ${legacy.engine})`);
check(legacy.legacyCap === null, "the old cap is removed");
const fresh = await run("fresh overload cap", { siteCsp: SITE_CSP, storage: { "descall:noiseSuppressionEngineCap.v2": cap("speex", "overload", 60 * 1000) } });
check(fresh.engine === "speex", `a fresh overload cap still applies (engine ${fresh.engine})`);
const expired = await run("expired overload cap", { siteCsp: SITE_CSP, storage: { "descall:noiseSuppressionEngineCap.v2": cap("dsp", "overload", 4 * DAY) } });
check(expired.engine === "rnnoise", `an expired cap gives RNNoise back (engine ${expired.engine})`);
check(expired.cap === null, "and is removed");

await browser.close();
await server.close();
if (problems.length) {
  console.log(`[e2e-ns] FAIL ${problems.length} problem(s)`);
  process.exit(1);
}
console.log("[e2e-ns] OK");
