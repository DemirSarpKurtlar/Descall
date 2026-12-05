"use strict";
// node docs/design/shop-sets-v2/build-contact.cjs [--html] -> docs/design/shop-sets-v2/built.png
// Contact sheet of the 8 new sets x 9 pieces, drawn in a browser with the app's own renderers
// (Shop2Art, the real cosmetic CSS, VoiceTileSkin) on the storefront card size. The join sound
// cell also shows the recipe's rendered waveform (renderRecipe + peaksOf). Run from the repo root.
// Needs playwright (PLAYWRIGHT_MODULE=<path to the playwright package> if it is not resolvable).
const path = require("path");
const fs = require("fs");
const os = require("os");

const ROOT = path.join(__dirname, "..", "..", "..");
const FE = path.join(ROOT, "frontend");
const { build } = require(path.join(FE, "node_modules", "esbuild"));
const { collectItems } = require(path.join(FE, "backend", "catalog", "shop2", "seed.js"));
const { themeNames } = require(path.join(FE, "backend", "i18n", "shop2.js"));

const KEYS = ["derin-isilti", "kapadokya-safagi", "kar-feneri", "kiraz-alacasi", "lale-cini", "neon-sahil", "piksel-kale", "saat-dislisi"];
const ORDER = ["avatar_frame", "banner", "profile_badge", "chat_bubble", "profile_color", "profile_aura", "avatar_effect", "voice_tile", "join_sound"];
const items = collectItems()
  .items.filter((it) => KEYS.includes(it.set_key))
  .map(({ __file, ...it }) => ({ ...it, id: it.sku }));
const data = { KEYS, ORDER, items, names: Object.fromEntries(KEYS.map((k) => [k, themeNames[k]])) };

const S = (p) => JSON.stringify(path.join(FE, "src", p));
const entry = `
import { createRoot } from "react-dom/client";
import { LocaleProvider } from ${S("context/LocaleContext.jsx")};
import Shop2Art from ${S("components/shop2/Shop2Art.jsx")};
import ProfileAuraPreview from ${S("components/shop/ProfileAuraPreview.jsx")};
import { renderRecipe, peaksOf } from ${S("lib/joinSoundEngine.js")};
import ${S("styles.css")};
import ${S("styles/shop2-ui.css")};
import ${S("styles/shop2-c1.css")};
import ${S("styles/shop2-c2.css")};
import ${S("styles/shop2-c3.css")};
import ${S("styles/shop2-c4.css")};
const D = ${JSON.stringify(data)};
const LABEL = { avatar_frame: "Çerçeve", banner: "Afiş", profile_badge: "Rozet", chat_bubble: "Balon", profile_color: "Kart rengi", profile_aura: "Aura", avatar_effect: "Profil efekti", voice_tile: "Ses kutucuğu", join_sound: "Katılma sesi" };
function Wave({ recipe }) {
  const ref = (el) => {
    if (!el || el.dataset.done) return;
    el.dataset.done = "1";
    renderRecipe(recipe, { OfflineCtx: window.OfflineAudioContext }).then((buf) => {
      const peaks = peaksOf(buf.getChannelData(0), 48);
      const max = Math.max(...peaks, 1e-6);
      el.innerHTML = peaks.map((p, i) => '<i style="left:' + (i * 100 / 48) + '%;height:' + Math.max(2, (p / max) * 100) + '%"></i>').join("");
      document.body.dataset.waves = String(Number(document.body.dataset.waves || 0) + 1);
    });
  };
  return <span className="cs-wave" ref={ref} />;
}
function Sheet() {
  return (
    <div className="cs">
      <div className="cs-head"><span />{D.ORDER.map((c) => <b key={c}>{LABEL[c]}</b>)}</div>
      {D.KEYS.map((key) => (
        <div className="cs-row" key={key}>
          <div className="cs-set"><b>{D.names[key].tr}</b><small>{D.names[key].en}</small></div>
          {D.ORDER.map((c) => {
            const it = D.items.find((i) => i.set_key === key && i.category === c);
            return (
              <div className={"cs-cell is-" + c} key={c}>
                <div className="cs-art">{c === "profile_aura" ? <ProfileAuraPreview effectKey={it.effect_key} name="Descall" /> : <Shop2Art item={it} size="card" sample={c === "profile_color" ? "Descall" : undefined} />}</div>
                {c === "join_sound" ? <Wave recipe={it.recipe} /> : null}
                <div className="cs-name">{it.name.tr}<span>{it.rarity} · {it.price_descoin}</span></div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<LocaleProvider meLanguage="tr"><Sheet /></LocaleProvider>);
`;

const CSS = `
html,body{margin:0;background:#12141c}
#root{padding:18px 22px}
.cs{display:grid;gap:10px;font-family:Inter,system-ui,sans-serif;color:#e8eaf6}
.cs-head,.cs-row{display:grid;grid-template-columns:120px repeat(9,180px);gap:10px;align-items:stretch}
.cs-head b{font-size:12px;font-weight:600;color:#9aa3c7;text-align:center}
.cs-set{display:flex;flex-direction:column;justify-content:center;gap:4px}
.cs-set b{font-size:15px}.cs-set small{color:#9aa3c7;font-size:12px}
.cs-cell{position:relative;display:flex;flex-direction:column;gap:6px;background:#1b1e2a;border:1px solid #2a2f42;border-radius:14px;padding:8px}
.cs-art{position:relative;height:150px;border-radius:10px;overflow:hidden;display:grid;place-items:center;background:#161925}
.cs-art > .s2-art{width:100%;height:100%}
.cs-name{font-size:12px;line-height:1.3;text-align:center}
.cs-name span{display:block;color:#8b93b8;font-size:11px}
.cs-wave{position:absolute;left:14px;right:14px;bottom:44px;height:40px;pointer-events:none}
.cs-wave i{position:absolute;bottom:0;width:1.4%;background:#9fb3ff;border-radius:2px;opacity:.9}
`;

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s2sheet-"));
  await build({
    stdin: { contents: entry, resolveDir: path.join(FE, "src"), loader: "jsx" },
    bundle: true,
    platform: "browser",
    format: "iife",
    outfile: path.join(tmp, "app.js"),
    jsx: "automatic",
    logLevel: "error",
    plugins: [{
      name: "stubs",
      setup(b) {
        b.onResolve({ filter: /\?(url|raw|worker|inline|worker&url)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
        // Absolute URLs point into public/ at runtime; leave them as they are.
        b.onResolve({ filter: /^\// }, (args) => (args.kind === "url-token" || args.kind === "import-rule" ? { path: args.path, external: true } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export default 'stub';", loader: "js" }));
      },
    }],
    loader: { ".png": "file", ".svg": "file", ".mp3": "file", ".webp": "file", ".gif": "file", ".woff2": "file", ".woff": "file", ".ttf": "file", ".jpg": "file", ".wasm": "file", ".onnx": "file" },
    define: { "import.meta.env": JSON.stringify({ MODE: "production", DEV: false, PROD: true }), "process.env.NODE_ENV": '"production"' },
  });
  fs.writeFileSync(path.join(tmp, "index.html"), `<!doctype html><html lang="tr" class="glass-desktop theme-dark"><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"><style>${CSS}</style></head><body><div id="root"></div><script src="app.js"></script></body></html>`);
  if (process.argv.includes("--html")) {
    console.log(path.join(tmp, "index.html"));
    return;
  }
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("file://" + path.join(tmp, "index.html"));
  await page.waitForFunction(() => Number(document.body.dataset.waves || 0) >= 8, null, { timeout: 30000 }).catch(() => errors.push("waves did not render"));
  // Let the finite entry animations settle so every piece shows its resting look.
  await page.waitForTimeout(4500);
  const out = path.join(__dirname, "built.png");
  await page.locator(".cs").screenshot({ path: out });
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  if (errors.length) console.warn(errors.join("\n"));
  console.log(out);
})();
