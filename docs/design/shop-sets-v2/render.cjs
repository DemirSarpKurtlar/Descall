"use strict";
// node docs/design/shop-sets-v2/render.cjs <key> -> drafts/<key>.png (with an existing set for comparison)
const path = require("path");
const fs = require("fs");
const key = process.argv[2];
const L = require("../../../frontend/backend/catalog/shop2/c1-lib");
const { SET_PIECES } = require("../../../frontend/backend/catalog/shop2/c1-sets");
const draft = require(path.join(__dirname, "drafts", `${key}.js`));
const uri = (svg) => L.dataUri(svg);
const row = (title, pieces) => {
  const by = (c) => pieces.find((p) => p.category === c);
  const fr = by("avatar_frame"), bn = by("banner"), bd = by("profile_badge");
  return `<h3>${title}</h3><div class="row">
  <div class="fr"><div class="av"></div><img src="${uri(fr.art())}"></div>
  <img class="bn" src="${uri(bn.art())}">
  <img class="bd" src="${uri(bd.art())}">
  <div class="names"><b>${fr.name.tr}</b><br>${bn.name.tr}<br>${bd.name.tr}</div></div>`;
};
const ref = SET_PIECES.filter((p) => p.set_key === "gece-limani");
const html = `<html><head><style>body{background:#111320;color:#e8eaf6;font-family:Inter,sans-serif;padding:20px;width:1240px}
.row{display:flex;gap:20px;align-items:center}.fr{position:relative;width:200px;height:200px}
.fr img{position:absolute;inset:0;width:200px}.av{position:absolute;left:28px;top:28px;width:144px;height:144px;border-radius:50%;background:linear-gradient(135deg,#6b7bd6,#2a2f55)}
.bn{width:600px;border-radius:14px}.bd{width:110px}.names{font-size:13px;line-height:1.6}</style></head><body>
${row(`Taslak: ${draft.name.tr}`, draft.pieces)}${row("Referans: Gece Limanı", ref)}</body></html>`;
const out = path.join(__dirname, "drafts", `${key}.png`);
const tmp = path.join(__dirname, "drafts", `.${key}.html`);
fs.writeFileSync(tmp, html);
(async () => {
  const { chromium } = require("playwright");
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 600 } });
  await p.goto("file://" + tmp);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: out, fullPage: true });
  await b.close();
  fs.unlinkSync(tmp);
  console.log(out);
})();
