const { chromium } = require("playwright");
const art = require("./art.json");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 900, height: 260 } });
  const u = (s) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s);
  const imgs = [art.WAVE.A, art.WAVE.B, art.WAVE.C, art.POKE].map((s) => `<img src="${u(s)}" style="width:200px;margin:10px">`).join("");
  await p.setContent(`<body style="margin:0;background:#2b2d3a">${imgs}</body>`);
  await p.waitForTimeout(200);
  await p.screenshot({ path: process.argv[2] || "check.png" });
  await b.close();
})();
