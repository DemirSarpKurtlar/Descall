// iPhone friends list (glass-ui): the first section header under the invite board
// ("GÖNDERİLEN, 3", owner report Dec 2026) touched the card. .ib-card (InviteBoard.jsx,
// styles/invite-board.css) has no margin and `.g-friends .g-sect:first-of-type` puts every
// header at margin-top 0, so the board needs its own bottom gap: 16 px, the gap a header
// gets under a friend row (12 px row padding + 4 px .friend-category margin).
// Rendered check (WebKit, 375 / 390 px, dark + light): card -> header 0 px before, 16 px after.
//   node src/styles/friendsInviteGap.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const social = read("./glass/social.css");
const board = read("./invite-board.css");
const layout = read("./app-layout.css");

function block(source, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`).exec(source);
  return m ? m[1] : null;
}
function prop(body, name) {
  const m = new RegExp(`(?:^|[;\\s{])${name}\\s*:\\s*([^;]+);`).exec(body || "");
  return m ? m[1].trim() : null;
}
const px = (v) => Number.parseFloat(String(v || "").replace("px", ""));

// The gap the other sections get: row padding-bottom + category margin-bottom.
const row = block(social, "html.glass-ui .g-friend-row");
assert.ok(row, ".g-friend-row rule");
const rowPadBottom = px(String(prop(row, "padding")).split(/\s+/)[0]);
const catMargin = px(prop(block(layout, ".friend-category"), "margin-bottom"));
const sectionGap = rowPadBottom + catMargin;
assert.equal(sectionGap, 16, "gap above a header after a friend row");

// The board itself still carries no outer margin (other hosts lay it out themselves).
assert.equal(prop(block(board, ".ib-card"), "margin"), null, ".ib-card keeps no global margin");

// Glass phone rule: scoped, and the bottom margin matches the section gap.
const sel = "html.glass-ui .app-root.g-shell .g-friends .section-content > .ib-card";
const rule = block(social, sel);
assert.ok(rule, `${sel} rule`);
const parts = String(prop(rule, "margin")).split(/\s+/).map(px);
const bottom = parts.length === 1 ? parts[0] : parts.length <= 3 ? parts[2] ?? parts[0] : parts[2];
assert.equal(bottom, sectionGap, "invite board bottom gap = section gap");
assert.equal(parts[0], 0, "no top margin (the list starts right under the header)");

console.log("friendsInviteGap selftest: OK");
