/* node backend/lib/interestServers/art.selftest.mjs */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { SHAPES, SERVER_ART, artSvg, gameArtSpec, hashOf, serverArtSpec } from "./art.mjs";

const require = createRequire(import.meta.url);
const { INTEREST_SERVERS } = require("../../content/interestServers.js");
const { GAMES, GENRES } = require("./model.js");

let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok ${n} ${name}`);
};

t("every shape renders a well-formed svg with no script, url or text", () => {
  for (const shape of SHAPES) {
    const svg = artSvg({ hue: 200, shape }, { size: 96, id: `t-${shape}` });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>.*<\/svg>$/s);
    assert.ok(!/<script|<text|href|https?:\/\/(?!www\.w3\.org)/i.test(svg), shape);
    assert.ok(!/NaN|undefined/.test(svg), shape);
  }
});

t("bleed icons have no clip path; ids are sanitized", () => {
  const svg = artSvg({ hue: 10, shape: "target" }, { size: 512, bleed: true, id: 'x"><script>' });
  assert.ok(!/clipPath/.test(svg));
  assert.ok(!/<script/.test(svg));
});

t("content servers use the same art as the client fallback", () => {
  for (const s of INTEREST_SERVERS) {
    assert.deepEqual(SERVER_ART[s.key], s.art, s.key);
    assert.ok(SHAPES.includes(s.art.shape), s.key);
  }
  assert.equal(serverArtSpec("unknown").shape, "orbit");
});

t("game tiles: stable spec per id, palette per genre", () => {
  for (const g of GAMES) {
    const a = gameArtSpec(g.id, g.genre);
    assert.deepEqual(a, gameArtSpec(g.id, g.genre));
    assert.ok(SHAPES.includes(a.shape));
    assert.ok(a.hue >= 0 && a.hue < 360);
  }
  assert.ok(GENRES.every((x) => gameArtSpec("x", x).hue >= 0));
  assert.equal(hashOf("cs2"), hashOf("cs2"));
});

console.log(`interestServers art: ${n} ok`);
