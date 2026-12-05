// DM serisi + Dürt screenshots: bundles entry.jsx with esbuild (real app CSS, no backend) and
// captures every surface at 1440x900 and 390x844, dark + light (+ a11y-solid), in a language.
// node e2e/dmStreak/capture.cjs [--out=/tmp/dms-shots] [--lang=tr] [--scenes=inline,card,...]
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const { chromium } = require("playwright");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const s = a.replace(/^--/, ""); const i = s.indexOf("="); return i < 0 ? [s, "1"] : [s.slice(0, i), s.slice(i + 1)]; }));
const OUT = args.out || "/tmp/dms-shots";
const here = __dirname;
const front = path.join(here, "../..");
const dist = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "dms-vis-"));

async function bundle() {
  const { build } = await import("esbuild");
  await build({
    entryPoints: [path.join(here, "entry.jsx")],
    bundle: true,
    outdir: dist,
    format: "esm",
    splitting: true,
    jsx: "automatic",
    loader: { ".png": "dataurl", ".svg": "dataurl", ".webp": "dataurl", ".gif": "dataurl", ".jpg": "dataurl", ".woff2": "empty", ".woff": "empty", ".ttf": "empty", ".mp3": "empty", ".webm": "empty", ".mp4": "empty", ".wasm": "empty", ".onnx": "empty" },
    external: ["/fonts/*", "/brand/*", "/assets/*"],
    define: { "import.meta.env": JSON.stringify({ MODE: "production", DEV: false, PROD: true }), "process.env.NODE_ENV": '"production"' },
    logLevel: "error",
  });
  fs.writeFileSync(path.join(dist, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/entry.css"></head><body><div id="root"></div><script type="module" src="/entry.js"></script></body></html>');
}

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const file = path.join(dist, p === "/" ? "index.html" : p);
      if (!file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end();
      const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html";
      res.writeHead(200, { "content-type": type }).end(fs.readFileSync(file));
    });
    srv.listen(0, () => resolve(srv));
  });
}

(async () => {
  await bundle();
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const lang = args.lang || "tr";
  const scenes = (args.scenes || "inline,card,cardbroken,restore,cel").split(",");
  const extra = args.query ? `&${args.query}` : "";
  const errors = [];
  for (const [vw, vh, tag] of [[1440, 900, "desk"], [390, 844, "phone"]]) {
    for (const theme of ["dark", "light"]) {
      const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
      page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag} ${theme}: ${m.text()}`); });
      page.on("pageerror", (e) => errors.push(`${tag} ${theme}: ${e.message}`));
      for (const scene of scenes) {
        const qs = `?scene=${scene}&lang=${lang}&theme=${theme}${tag === "phone" ? "&compact=1" : ""}${extra}`;
        await page.goto(base + qs);
        await page.waitForTimeout(1500);
        const file = path.join(OUT, `${lang}-${tag}-${theme}-${scene}${args.suffix || ""}.png`);
        await page.screenshot({ path: file, fullPage: scene === "inline" });
      }
      await page.close();
    }
  }
  await browser.close();
  srv.close();
  console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "no console errors");
  console.log(`shots in ${OUT}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
