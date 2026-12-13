// Wallet history rows: every ledger reason has its own label, its own Phosphor icon and a
// tone; icons are real components/ui/Icon.jsx exports the drawer imports; day sections; and
// the drawer CSS keeps the title-bar offset and never rings the drawer itself.
// Run: node src/lib/walletLedgerKinds.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WALLET_REASON_KINDS, WALLET_SHOP2_KINDS, WALLET_CALL_ICONS, walletRowKind, groupWalletDays, walletDayKey } from "./walletLedgerKinds.js";
import { formatRelativeDay } from "../i18n/format.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const read = (...p) => readFileSync(join(...p), "utf8");

// 1. Every reason the ledger can hold (CHECK list + backend *_REASON constants + the reasons
//    the old drawer listed) has an entry.
const mig = read(src, "../../supabase/migrations/20261125f_descoin_ledger_reasons.sql");
const reasons = new Set([...mig.slice(mig.indexOf("UNION SELECT unnest(ARRAY[")).split("])")[0].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : /\.c?js$/.test(f) && !/selftest|\.test\./.test(f) ? [p] : [];
});
for (const f of walk(join(src, "../backend/lib"))) {
  for (const m of readFileSync(f, "utf8").matchAll(/_REASON(?:_[A-Z]+)?\s*=\s*"([a-z_]+)"/g)) reasons.add(m[1]);
}
assert.ok(reasons.size >= 20, `reasons found: ${[...reasons]}`);
for (const r of reasons) assert.ok(WALLET_REASON_KINDS[r], `${r}: has an icon and tone`);

// 2. One icon per kind: reasons, Market 2.0 rows and the three call contexts never share.
const all = [
  ...Object.entries(WALLET_REASON_KINDS).map(([k, v]) => [k, v.icon]),
  ...Object.entries(WALLET_SHOP2_KINDS).map(([k, v]) => [`shop2:${k}`, v.icon]),
  ...Object.entries(WALLET_CALL_ICONS).map(([k, v]) => [`call:${k}`, v]),
  ["other", walletRowKind({ kind: "row", reason: "nope", amount: 1 }).icon],
];
const seen = new Map();
for (const [k, icon] of all) {
  assert.ok(!seen.has(icon), `${k} and ${seen.get(icon)} share the ${icon} icon`);
  seen.set(icon, k);
}
// The owner's list: chat bubble, gift, check-list, shopping bag, phone, crown, ticket.
assert.equal(WALLET_REASON_KINDS.message_activity.icon, "MessageCircle");
assert.equal(WALLET_REASON_KINDS.daily_claim.icon, "Gift");
assert.equal(WALLET_REASON_KINDS.reengage_task.icon, "ListChecks");
assert.equal(WALLET_REASON_KINDS.shop_purchase.icon, "ShoppingBag");
assert.equal(WALLET_CALL_ICONS.dm, "Phone");
assert.equal(WALLET_REASON_KINDS.premium_gift.icon, "Crown");
assert.equal(WALLET_REASON_KINDS.promo.icon, "Ticket");

// 3. Every icon is an Icon.jsx export and is in the drawer's ICONS map.
const iconJsx = read(src, "components/ui/Icon.jsx");
const drawer = read(src, "components/descoin/WalletHistoryDrawer.jsx");
const iconsBlock = drawer.slice(drawer.indexOf("const ICONS = {"), drawer.indexOf("};", drawer.indexOf("const ICONS = {")));
for (const [k, icon] of all) {
  assert.match(iconJsx, new RegExp(`export const ${icon} = make\\(`), `${k}: ${icon} is an Icon.jsx export`);
  assert.match(iconsBlock, new RegExp(`\\b${icon},`), `${k}: ${icon} is in the drawer's ICONS map`);
}
assert.doesNotMatch(drawer, /CcsIcon|"trend"/, "no more one-icon-for-everything");

// 4. Labels and tones.
const tones = new Set(["earn", "reward", "plus", "team", "back", "spend", "loss"]);
for (const [k, v] of Object.entries(WALLET_REASON_KINDS)) assert.ok(tones.has(v.tone), `${k}: tone ${v.tone}`);
assert.deepEqual(walletRowKind({ kind: "row", reason: "message_activity", amount: 1 }), { labelKey: "coinpop.wallet.reason.message_activity", icon: "MessageCircle", tone: "earn" });
assert.deepEqual(walletRowKind({ kind: "call", context: "server" }), { labelKey: "coinpop.wallet.call", icon: "Volume2", tone: "earn" });
assert.equal(walletRowKind({ kind: "call", context: null }).icon, "Phone");
assert.equal(walletRowKind({ kind: "row", reason: "shop_purchase", shop2: "gift", amount: -5 }).labelKey, "coinpop.wallet.shop2.gift");
assert.equal(walletRowKind({ kind: "row", reason: "toString", amount: 1 }).labelKey, "coinpop.wallet.reason.other", "prototype keys are not reasons");
assert.equal(walletRowKind({ kind: "row", reason: "x", amount: -3 }).tone, "spend", "unknown spending is neutral");
const coinpop = read(src, "i18n/locales/coinpop.tr.js");
for (const r of Object.keys(WALLET_REASON_KINDS)) assert.match(coinpop, new RegExp(`"${r}":`), `${r}: Turkish label`);

// 5. Day sections keep the ledger order.
const rows = [
  { id: 1, at: "2026-12-13T10:00:00" },
  { id: 2, at: "2026-12-13T01:00:00" },
  { id: 3, at: "2026-12-12T20:00:00" },
  { id: 4, at: null },
];
const days = groupWalletDays(rows);
assert.deepEqual(days.map((d) => [d.key, d.rows.map((r) => r.id)]), [["2026-12-13", [1, 2]], ["2026-12-12", [3]], ["", [4]]]);
assert.equal(walletDayKey("not a date"), "");
const now = new Date("2026-12-13T12:00:00");
assert.equal(formatRelativeDay("2026-12-13T01:00:00", "tr", { now }), "Bugün");
assert.equal(formatRelativeDay("2026-12-12T23:00:00", "tr", { now }), "Dün");
assert.equal(formatRelativeDay("2026-12-12T23:00:00", "en", { now }), "Yesterday");
assert.equal(formatRelativeDay("2026-12-01T10:00:00", "tr", { now }), "1 Aralık");
assert.match(formatRelativeDay("2025-12-01T10:00:00", "en", { now }), /^(1 December|December 1),? 2025$/, "another year shows the year");

// 6. Drawer CSS: below the desktop title bar, the scrim is a shared backdrop (dims the bar),
//    no focus ring on the drawer itself, themed and opaque fallbacks.
const css = read(src, "styles/call-coin-summary.css").replace(/\/\*[\s\S]*?\*\//g, "");
const scrim = css.match(/\.ccw-scrim\s*\{([^}]*)\}/)[1];
assert.match(scrim, /padding:\s*calc\(var\(--electron-titlebar-h, 0px\) \+ 8px\)/, "the drawer starts under the title bar");
assert.match(css, /html\.glass-desktop \.ccw-drawer:focus-visible\s*\{\s*outline:\s*none/, "the drawer never draws the glass focus ring");
assert.match(css, /\.ccw-drawer \{[^}]*--ccw-brand-rgb:\s*var\(--g-brand-rgb/, "theme brand wash");
assert.match(css, /--ccw-solid:\s*var\(--g-solid/, "theme solid");
assert.match(css, /html\.electron-app \.ccw-drawer\s*\{\s*background:[^;]*var\(--ccw-solid\);/, "opaque in the desktop apps");
assert.match(css, /html:is\(\.a11y-solid, \.user-solid, \.gd-lite, \.glass-lite\) \.ccw-drawer/, "opaque under a11y-solid / gd-lite");
assert.match(css, /prefers-reduced-transparency: reduce\)\s*\{\s*\.ccw-drawer/, "opaque under reduced transparency");
assert.match(css, /-webkit-line-clamp:\s*2/, "detail line wraps to two lines");
const overlay = read(src, "styles/overlay.css");
assert.equal((overlay.match(/\.ccw-scrim/g) || []).length, (overlay.match(/\.smv2-desk-scrim/g) || []).length, "the scrim is in every overlay.css list");
assert.match(drawer, /<OverlayPortal>/, "portaled");
assert.match(drawer, /useModalFocus\(open, drawerRef/, "focus trap");

console.log("walletLedgerKinds selftest ok");
