"use strict";
// Market 2.0 C1: frame, banner and badge art of the set themes 17-24 (added in December 2026,
// from the approved drafts in docs/design/shop-sets-v2/). One module per set; each exports
// { key, palette, name, pieces: [{ category, rarity, price, name, desc, art }], extras } where
// `extras` holds the Turkish brief of the six effect pieces built in C2 / C3 / C4.
// c1-sets.js appends these pieces after the first 16 sets, so sort orders of older items never move.
// Every piece goes through the c1-slim size pass (same picture, fewer bytes).
const { slimSvg } = require("../c1-slim");

const KEYS = ["derin-isilti", "kapadokya-safagi", "kar-feneri", "kiraz-alacasi", "lale-cini", "neon-sahil", "piksel-kale", "saat-dislisi"];

const SETS = KEYS.map((key) => {
  const mod = require(`./${key}`);
  if (mod.key !== key) throw new Error(`c1-sets-v2: ${key} exports key ${mod.key}`);
  return {
    ...mod,
    pieces: mod.pieces.map((p) => ({ ...p, art: () => slimSvg(p.art(), p.category === "banner" ? 0 : 1) })),
  };
});

module.exports = { SETS, KEYS };
