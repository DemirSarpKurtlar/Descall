# Market 2.0: 5 new sets (drafts)

Goal: candidate set themes in EXACTLY the design language and quality of the 16 existing sets
in `frontend/backend/catalog/shop2/c1-sets.js` (art) and `lib/shop2/themes.js` (palettes).
The owner picks 5 of the candidates; the chosen code is later pasted into c1-sets.js, so write it
in the same style.

## Your output: one file `docs/design/shop-sets-v2/drafts/<key>.js`

```js
"use strict";
const L = require("../../../../frontend/backend/catalog/shop2/c1-lib");
const { N } = require("../../../../frontend/backend/catalog/shop2/c1-frames");
const { badge: badgeArt } = require("../../../../frontend/backend/catalog/shop2/c1-badges");
// destructure the same helpers c1-sets.js uses
module.exports = {
  key: "<kebab-key>",
  palette: ["<deep>", "<mid>", "<bright>", "<light>"],
  name: N(tr, en, de, es, fr, pt, ru),          // theme name, 7 languages
  pitch: "<one Turkish sentence: the mood of the set>",
  pieces: [
    { category: "avatar_frame", rarity, price, name: N(...), desc: N(...), art: () => frameDoc(...) },
    { category: "banner",       rarity, price, name: N(...), desc: N(...), art: () => bannerDoc(...) },
    { category: "profile_badge",rarity, price, name: N(...), desc: N(...), art: () => badgeArt(...) },
  ],
  // the 6 effect pieces, Turkish name + one-line Turkish description each (built later):
  extras: {
    chat_bubble:  { name, desc, gradient: ["<c1>", "<c2>"], ink: "<text colour>", edge: "<rgba>" },
    profile_color:{ name, desc, stops: ["<c1>", "<c2>"], angle: <deg>, accent: "<c>" },
    profile_aura: { name, desc },
    avatar_effect:{ name, desc },
    voice_tile:   { name, desc },
    join_sound:   { name, desc },
  },
};
```

## Art rules (same as the existing sets)
- Read c1-sets.js first (at least sets 1, 2, 9, 16) and c1-lib.js; reuse its helpers
  (lg, rg, lgU, rgU, blur, metalGrad, pol, arc, band, circ, at, sparkle, star5, ridge, hills,
  waveLine, stars, twinkles, scatter, frameDoc, bannerDoc, badgeDoc, pulse, spin, ...).
- Frame: 200x200, avatar sits inside, keep radius < ~74 around (100,100) clear; ring around
  r 76-96, one signature object of the theme on the ring (like the lighthouse, the lantern).
- Banner: 600x200 illustrated scene with depth (sky gradient, 3+ layers, glow, small details),
  finish passed to bannerDoc like the others.
- Badge: badgeArt(shape, [light, mid, deep], null, "#fff", { ring, glyphSvg }) with a
  hand-drawn glyph in the 24x24 box, like "Pusula" / "Yıldız Kümesi". Shapes: see SHAPES in c1-badges.js.
- Animation: only FINITE (repeatCount 1-3, `fill='freeze'` where needed); never `indefinite`.
- No text, letters, digits, emoji, logos or brand marks in the art. Original art only.
- Palette must not repeat an existing theme (see themes.js).
- Prices/rarities in the same range as existing sets (frame 820-1000 legendary/mythic, banner
  640-800 epic/legendary, badge 240-320 rare/epic).
- Names/descriptions in 7 languages, natural, short, same tone as existing ones.

## Check your work
Render your three pieces to PNG and look at them; iterate until they match the existing sets.
`node docs/design/shop-sets-v2/render.cjs <key>` writes
`docs/design/shop-sets-v2/drafts/<key>.png` (frame on a sample avatar, banner, badge, next to
an existing set for comparison). Run from the repo root.
