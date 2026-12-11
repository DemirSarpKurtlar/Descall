// Market 2.0 user side: pure rules (pricing, storefront, night market, gifts, action log,
// try-on), the docs/shop2-api.md shapes the normalisers read, the shop2.* catalogs in all 7
// languages (same keys, same placeholders, no emoji, no banned words) and the type scale of
// styles/shop2-ui.css. Run: node src/lib/shop2Logic.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canRecall,
  celebrationParticles,
  composeTryOnUser,
  countdownParts,
  currentLook,
  filterRecipients,
  giftWhen,
  isRetiredItem,
  markWishlist,
  messageCount,
  mmss,
  nightSummary,
  normalizeGift,
  normalizeHistory,
  normalizeNightMarket,
  normalizeRecipient,
  normalizeSet,
  normalizeStorefront,
  outfitDiff,
  paletteMatch,
  priceHistoryStats,
  refreshPlan,
  setPricing,
  setProgress,
  setTryOn,
  sparkPath,
  stepPath,
  toggleLock,
  undoLeft,
  windowLeft,
  windowProgress,
  SET_PIECE_ORDER,
  SHOP2_REFUND_MS,
  SHOP2_RECALL_MS,
  normalizeRotation,
  rotationDots,
} from "./shop2Logic.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const T0 = Date.parse("2026-11-15T20:00:00Z");

// ---------- storefront (docs/shop2-api.md GET /storefront) ----------
const item = (id, category, price, extra = {}) => ({ id, sku: `s2-${category}-${id}`, category, price_descoin: price, rarity: "rare", ...extra });
const sf = normalizeStorefront({
  day: "2026-11-15",
  resetsAt: "2026-11-15T21:00:00Z",
  slots: [
    { slot: 1, item: item("a", "banner", 480, { i18n: { name: { tr: "Kuzey Işığı", en: "Northern Light" } } }), price: 480, locked: false },
    { slot: 2, item: item("b", "profile_color", 260), price: 260 },
    { slot: 3, item: item("c", "chat_bubble", 190), price: 190, owned: true },
    { slot: 4, item: item("d", "avatar_effect", 780), price: 620 },
  ],
  lock: { itemId: "a", slot: 1 },
  refresh: { available: true, price: 120, free: null, used: 0, perDay: 1 },
  nightMarket: { open: true, startsAt: "2026-11-15T18:00:00Z", endsAt: "2026-11-15T21:12:00Z", cards: 6, flipsLeft: 2, keepMax: 2 },
  featuredSets: [{ key: "gece-mercani", name: { tr: "Gece Mercanı" }, palette: ["#0c0a1f", "#d6336c", "#ff8fab", "#7c5cff"], sum: 4620, setPrice: 3510, yourPrice: 2902, owned: 2, total: 8 }],
  yesterday: [{ slot: 1, item: item("y", "voice_tile", 560), owned: false }],
  wishlistHits: ["b"],
  balance: 2940,
});
assert.equal(sf.slots.length, 4);
assert.equal(sf.slots[0].index, 1, "slot number from the API");
assert.equal(sf.slots[0].locked, true, "lock.itemId marks the slot");
assert.equal(sf.lockedItemId, "a");
assert.deepEqual(sf.slots[0].item.name, { tr: "Kuzey Işığı", en: "Northern Light" }, "i18n names are read");
assert.equal(sf.slots[1].wishlisted, true, "wishlistHits flag the card");
assert.equal(sf.slots[3].discountPct, 21, "price under the list price is a discount");
assert.equal(sf.nightMarket.open, true);
assert.equal(sf.nightMarket.closesAt, Date.parse("2026-11-15T21:12:00Z"));
assert.equal(sf.featuredSets[0].ownedCount, 2, "setCard.owned is a count");
assert.equal(sf.featuredSets[0].yourPrice, 2902);
assert.equal(sf.yesterday[0].id, "y");
assert.equal(sf.balance, 2940);

// refresh confirm: locked card stays, cart warning for the cards that leave
const plan = refreshPlan(sf, { balance: 2940, cartIds: ["b", "zzz"] });
assert.equal(plan.changingCount, 3);
assert.equal(plan.kept[0].id, "a");
assert.deepEqual(plan.cartLosing.map((i) => i.id), ["b"]);
assert.equal(plan.balanceAfter, 2820);
assert.equal(plan.affordable, true);
assert.equal(refreshPlan({ ...sf, refresh: { ...sf.refresh, freeFromStreak: true } }, { balance: 0 }).price, 0, "a free refresh costs nothing");
// one lock: locking another card moves it, locking the same one again removes it
const moved = toggleLock(sf.slots, "b");
assert.deepEqual(moved.map((s) => s.locked), [false, true, false, false]);
assert.deepEqual(toggleLock(moved, "b").map((s) => s.locked), [false, false, false, false]);
assert.equal(markWishlist(sf.slots, [{ id: "d" }])[3].wishlisted, true);

// ---------- sets (GET /sets/:key) ----------
// 9 pieces (the profile aura is third); the name colour + badge (800) are owned.
assert.equal(SET_PIECE_ORDER.length, 9);
assert.equal(SET_PIECE_ORDER[2], "profile_aura", "every set carries a profile aura");
const pieces = SET_PIECE_ORDER.map((category, i) => ({ category, item: item(`p${i}`, category, [900, 720, 400, 380, 420, 840, 420, 240, 300][i]), owned: i === 3 || i === 4 }));
const raw = { key: "gece-limani", name: { tr: "Gece Limanı" }, palette: ["#0b1b3a", "#1e4b8f", "#35d0e0", "#e8f6ff"], pieces: [...pieces].reverse(), sum: 4620, setPrice: 3470, discountPct: 25, yourPrice: null, priceHistory30d: [{ day: "a", price: 3900 }, { day: "b", price: 3470 }], title: { name: { tr: "Liman Ustası" } }, lookingNow: 12, friendOwners: [{ id: 1 }] };
const set = normalizeSet(raw);
assert.deepEqual(set.pieces.map((p) => p.item.category), SET_PIECE_ORDER, "pieces in set order");
assert.equal(set.setRateClosed, true, "yourPrice: null = the set rate is closed");
assert.equal(set.viewersNow, 12);
assert.deepEqual(set.reward.title, { tr: "Liman Ustası" });
const pr = setPricing(set);
assert.equal(pr.sum, 4620);
assert.equal(pr.setPrice, 3470);
assert.equal(pr.ownedCount, 2);
assert.equal(pr.ownedDeduction, Math.round(800 * (3470 / 4620)), "owned pieces deducted at the set rate");
assert.equal(pr.yourPrice, 3470 - pr.ownedDeduction);
assert.equal(pr.missingCount, 7);
assert.equal(pr.missingSingles, 4620 - 800);
assert.ok(pr.savingVsSingles > 0, "the set beats buying the rest one by one");
assert.ok(pr.discountPct >= 20 && pr.discountPct <= 30, "set price 20-30 % below the pieces");
// the server's yourPrice wins when it sent one
const srv = setPricing(normalizeSet({ ...raw, yourPrice: 2870, ownedDeducted: 600 }));
assert.equal(srv.yourPrice, 2870);
assert.equal(srv.ownedDeduction, 600);
// chosen pieces: singles price, or the set rate inside the 7-day window
const two = setPricing(set, { selectedIds: ["p0", "p1"], now: T0 });
assert.equal(two.selectedCount, 2);
assert.equal(two.selectedTotal, 1620);
const partial = setPricing({ ...set, partialPriceUntil: T0 + 86400000 }, { selectedIds: ["p0", "p1"], now: T0 });
assert.equal(partial.partialActive, true);
assert.equal(partial.selectedTotal, Math.round((1620 * (3470 / 4620)) / 10) * 10, "partial price: list sum at the set rate, rounded to 10 like the server");
assert.equal(setPricing(set, { selectedIds: pieces.filter((p) => !p.owned).map((p) => p.item.id) }).selectedTotal, pr.yourPrice, "choosing every missing piece is the set price");
assert.deepEqual(setProgress(set), { owned: 2, total: 9, left: 7, pct: 2 / 9 });

// price history
const hs = priceHistoryStats([{ price: 3900 }, { price: 3600 }, { price: 3470 }], 3470);
assert.equal(hs.min, 3470);
assert.equal(hs.isLowest, true);
assert.equal(hs.previousLowest, 3600);
assert.equal(priceHistoryStats([432, 500], 297).pctBelowPrevLow, 31, "night deal vs. the previous low");
assert.match(sparkPath([1, 3, 2], 100, 30), /^M2\.0 /);
assert.match(stepPath([1, 3, 2], 100, 30), / H/);
assert.equal(sparkPath([1]), "");

// ---------- time ----------
const cd = countdownParts(T0 + 2 * 3600e3 + 17 * 60e3 + 42e3, T0);
assert.equal(cd.text, "02:17:42");
assert.equal(cd.urgent, false);
assert.equal(countdownParts(T0 + 9 * 60e3, T0).urgent, true, "last 10 minutes are urgent");
assert.equal(countdownParts(T0 - 1, T0).done, true);
// Night market opening days away: days + remaining hours for "2g 21s" (was "69:39:08").
const far = countdownParts(T0 + 69 * 3600e3 + 39 * 60e3 + 8e3, T0);
assert.equal(far.days, 2);
assert.equal(far.hoursLeft, 21);
assert.equal(cd.days, 0);
assert.equal(windowLeft(T0, SHOP2_REFUND_MS, T0 + 60e3), 540);
assert.equal(windowLeft(T0, SHOP2_RECALL_MS, T0 + 10 * 60e3), 0);
assert.equal(mmss(132), "02:12");
assert.equal(windowProgress(T0, T0 + 100, T0 + 25), 0.25);

// ---------- try-on ----------
const me = { id: "me", equippedBanner: { id: "old", category: "banner" }, equippedChatBubble: { id: "b1" } };
const tryOn = setTryOn(set, new Set(["p6"]));
assert.equal(Object.keys(tryOn).length, 8, "a hidden piece (eye off) is not tried on");
const user = composeTryOnUser(me, tryOn);
assert.equal(user.equippedBanner.id, "p1");
assert.equal(user.equippedAvatarFrame.id, "p0");
assert.equal(user.equippedVoiceTile.id, "p7");
assert.equal(user.equippedProfileAura.id, "p2", "the set aura is tried on with the rest");
assert.equal(user.equippedJoinSound.id, "p8");
assert.equal(user.equippedChatBubble.id, "b1", "slots the set does not touch keep what is worn");
assert.equal(me.equippedBanner.id, "old", "the real user object is not changed");
assert.deepEqual(currentLook(me), { banner: "old", chat_bubble: "b1" });
assert.deepEqual(outfitDiff(me, { banner: "p1", chat_bubble: "b1" }), [{ category: "banner", from: "old", to: "p1" }]);
const parts = celebrationParticles(set.palette);
assert.equal(parts.length, 40, "40 particles in the set colours");
assert.ok(parts.every((p) => set.palette.includes(p.color)));
const score = paletteMatch(set.palette, ["#33ccdd", "#ff00aa"]);
assert.ok(score > 40 && score < 90, `palette match ${score}`);
assert.equal(paletteMatch(set.palette, []), null);

// ---------- night market (GET /night-market) ----------
const nm = normalizeNightMarket({
  open: true,
  night: { id: "n1", startsAt: "2026-11-15T18:00:00Z", endsAt: "2026-11-15T21:00:00Z" },
  flips: { total: 3, used: 1, left: 2, coOpenBonus: 1 },
  keepMax: 2,
  cards: [
    { index: 0, flipped: false, hint: "banner" },
    { index: 1, flipped: true, hint: "banner", item: item("m", "banner", 540), rarity: "epic", discountPct: 45, listPrice: 540, price: 297, kept: true, bought: true },
  ],
  savings: 243,
  log: [{ at: "2026-11-15T19:00:00Z", cardIndex: 1, kind: "flip" }],
});
assert.equal(nm.flipsLeft, 2);
assert.equal(nm.coOpenBonus, 1);
assert.equal(nm.cards[1].basePrice, 540);
assert.equal(nm.cards[1].price, 297);
assert.equal(nm.log[0].item.id, "m", "log rows name the opened item");
assert.deepEqual(nightSummary(nm), { opened: 1, kept: 1, flipsLeft: 2, flipsTotal: 3, saved: 243, canKeepMore: true });
assert.equal(normalizeNightMarket({ open: false, next: { startsAt: "2026-11-16T18:00:00Z" } }).nextOpensAt, Date.parse("2026-11-16T18:00:00Z"));

// ---------- gifts ----------
const g = normalizeGift({ id: "g1", status: "delivered", to: { id: "f" }, items: [item("i", "banner", 480)], amount: 480, createdAt: "2026-11-15T19:58:00Z", anonymous: true, hidden: true, canRecall: true });
assert.equal(g.item.id, "i");
assert.equal(g.hideName, true);
assert.equal(g.hiddenItem, true);
assert.equal(g.price, 480);
assert.equal(canRecall(g), true);
assert.equal(canRecall({ ...g, canRecall: null, status: "opened" }), false, "opened gifts cannot be recalled");
assert.equal(canRecall({ ...g, canRecall: null, sentAt: T0 }, T0 + 4 * 60e3), true, "inside 5 minutes");
assert.equal(canRecall({ ...g, canRecall: null, sentAt: T0 }, T0 + 6 * 60e3), false);
const rec = [
  normalizeRecipient({ user: { id: 1, displayName: "Ece", status: "online" }, ownsAll: false, wishlisted: false, canReceive: true }),
  normalizeRecipient({ user: { id: 2, displayName: "Selin" }, ownsAll: true }),
  normalizeRecipient({ user: { id: 3, displayName: "Kaan" }, wishlisted: true, owned: 3, total: 8 }),
];
assert.equal(rec[2].ownedCount, 3);
assert.deepEqual(filterRecipients(rec, "all").map((f) => f.id), [3, 1, 2], "wishlist matches first, owners last");
assert.deepEqual(filterRecipients(rec, "notOwned").map((f) => f.id), [3, 1]);
assert.deepEqual(filterRecipients(rec, "online").map((f) => f.id), [1]);
assert.deepEqual(filterRecipients(rec, "all", "kaa").map((f) => f.id), [3]);
// "Deliver on their birthday" was removed: no birthday fields, no birthday filter, and a
// saved draft that still says "birthday" opens on "at a time" with no time picked.
const bdayRec = normalizeRecipient({ user: { id: 4, displayName: "Deniz" }, birthdayAt: "2026-12-01T00:00:00Z", birthdayInDays: 2 });
assert.equal(bdayRec.birthdayAt, undefined, "the normaliser no longer lifts birthdayAt");
assert.equal(bdayRec.birthdayInDays, undefined, "the normaliser no longer lifts birthdayInDays");
assert.deepEqual(filterRecipients(rec, "birthday").map((f) => f.id), filterRecipients(rec, "all").map((f) => f.id), "no birthday filter");
assert.equal(giftWhen(undefined), "now");
assert.equal(giftWhen(""), "now");
assert.equal(giftWhen("now"), "now");
assert.equal(giftWhen("at"), "at");
assert.equal(giftWhen("birthday"), "at", "old birthday drafts are never sent at once");
assert.equal(messageCount("İyi ki doğdun"), 13);

// ---------- action log (GET /history) ----------
const hist = normalizeHistory({ entries: [
  { id: "h1", kind: "purchase", at: new Date(T0).toISOString(), payload: { items: [item("c", "chat_bubble", 190)], amount: -190 }, undoable: true, undoUntil: new Date(T0 + 6 * 60e3).toISOString() },
  { id: "h2", kind: "gift_send", at: new Date(T0 - 1000).toISOString(), payload: { to: { displayName: "Mert" } } },
  { id: "h3", kind: "equip", at: new Date(T0 - 2000).toISOString(), undoable: true, undoneAt: new Date(T0).toISOString() },
] });
assert.equal(hist[0].item.id, "c");
assert.equal(hist[1].kind, "gift_sent");
assert.equal(hist[2].undoable, false, "already undone");
assert.equal(undoLeft(hist[0], T0 + 60e3), 300);
// Signed amounts: spent (server logs it positive) reads negative, a recall refund positive.
const signed = normalizeHistory({ entries: [
  { id: "a", kind: "purchase", at: new Date(T0).toISOString(), payload: { amount: 420 } },
  { id: "b", kind: "refresh", at: new Date(T0 - 1).toISOString(), payload: { paid: 150 } },
  { id: "c", kind: "gift_send", at: new Date(T0 - 2).toISOString(), payload: { amount: 460, to: "u-2" }, to: { id: "u-2", displayName: "Mert" } },
  { id: "d", kind: "gift_recall", at: new Date(T0 - 3).toISOString(), payload: { refunded: 460 } },
  { id: "e", kind: "refund", at: new Date(T0 - 4).toISOString(), payload: { amount: 420 } },
] });
assert.deepEqual(signed.map((x) => x.amount), [-420, -150, -460, 460, 420]);
assert.equal(signed[2].to.displayName, "Mert", "decorated recipient wins over the payload id");

// ---------- retired ----------
assert.equal(isRetiredItem({ sku: "banner-aurora", category: "banner" }), true);
assert.equal(isRetiredItem({ sku: "s2-banner-x", category: "banner" }), false);
assert.equal(isRetiredItem({ sku: "tr", category: "countries" }), false, "flags stay as they are");

// ---------- shop2.* catalogs: 7 languages ----------
const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
const vars = (s) => [...new Set([...String(s).matchAll(/\{(\w+)(?:,|\})/g)].map((m) => m[1]))].sort();
const catalogs = {};
for (const l of LOCALES) {
  const mod = await import(pathToFileURL(join(src, "i18n/locales", `shop2.${l}.js`)).href);
  const obj = Object.values(mod)[0];
  catalogs[l] = Object.fromEntries(flat(obj));
}
const enKeys = Object.keys(catalogs.en).sort();
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
for (const l of LOCALES) {
  assert.deepEqual(Object.keys(catalogs[l]).sort(), enKeys, `${l}: same keys as en`);
  for (const [k, v] of Object.entries(catalogs[l])) {
    assert.equal(typeof v, "string", `${l}.${k}: string`);
    assert.ok(v.trim(), `${l}.${k}: not empty`);
    assert.deepEqual(vars(v), vars(catalogs.en[k]), `${l}.${k}: placeholders match en`);
    assert.equal(EMOJI.test(v), false, `${l}.${k}: no emoji`);
    assert.equal(/valorant|tak[ıi]m bul/i.test(v), false, `${l}.${k}: banned word`);
  }
}

// ---------- action log: every kind the server logs reads as words ----------
// ActionLog prints t(`shop2.log.${kind}`); a kind without a string showed the raw key
// ("shop2.log.look_apply" after trying on a look in Envanter).
{
  const bk = join(src, "../backend/lib/shop2");
  const logged = new Set();
  for (const f of readdirSync(bk).filter((x) => /\.js$/.test(x) && !/selftest/.test(x))) {
    const s = readFileSync(join(bk, f), "utf8");
    for (const m of s.matchAll(/actions\.log\(\s*\w+\s*,\s*([^,]+),/g)) {
      for (const k of m[1].matchAll(/"([a-z_]+)"/g)) logged.add(k[1]);
    }
  }
  assert.ok(logged.has("look_apply") && logged.has("purchase") && logged.has("lock"), `scan found the logged kinds: ${[...logged]}`);
  for (const kind of logged) {
    const [e] = normalizeHistory({ entries: [{ id: "k", kind, at: new Date(T0).toISOString(), payload: {} }] });
    for (const l of LOCALES) assert.ok(catalogs[l][`log.${e.kind}`], `${l}: shop2.log.${e.kind} (server kind ${kind})`);
  }
}

// ---------- UI source: no emoji, every t("shop2.*") key exists ----------
const uiFiles = readdirSync(join(src, "components/shop2")).filter((f) => /\.jsx?$/.test(f) && !/selftest/.test(f));
const keys = new Set(enKeys.map((k) => `shop2.${k}`));
for (const f of uiFiles) {
  const s = readFileSync(join(src, "components/shop2", f), "utf8");
  assert.equal(EMOJI.test(s), false, `${f}: no emoji`);
  assert.equal(/valorant|tak[ıi]m bul/i.test(s), false, `${f}: banned word`);
  for (const m of s.matchAll(/t\(\s*"(shop2\.[\w.]+)"/g)) assert.ok(keys.has(m[1]), `${f}: missing string ${m[1]}`);
}

// ---------- type scale: only --fs-11/12/13/15/17/20/28 ----------
// Exception: container units (cqw). The gift preview phone (.s2-gphone) is a scaled
// picture of a phone screen, not app text; its sizes follow the phone's width.
const css = readFileSync(join(src, "styles/shop2-ui.css"), "utf8");
for (const m of css.matchAll(/font(?:-size)?\s*:\s*([^;]+);/g)) {
  const v = m[1];
  if (/\dcqw/.test(v) && !/px/.test(v)) continue;
  assert.equal(/\d+(\.\d+)?px/.test(v.replace(/\/\s*[\d.]+/, "")) && !/var\(--fs-/.test(v), false, `literal px font size: ${v}`);
  for (const t of v.matchAll(/--fs-(\d+)/g)) assert.ok(["11", "12", "13", "15", "17", "20", "28"].includes(t[1]), `off-scale token --fs-${t[1]}`);
}
assert.equal(/font-size:\s*\d(?![\d.]*cqw)/.test(css), false, "no literal font-size");
assert.equal([...css.matchAll(/^([^{}\n]+)\{[^}]*font(?:-size)?\s*:[^;]*\dcqw/gm)].every((m) => /\.s2-gphone|\.s2-gopened/.test(m[1])), true, "cqw font sizes only inside the gift preview phone");
assert.equal(EMOJI.test(css), false, "no emoji in the styles");
// iPhone landscape: sheets and full-screen windows keep their content out of the notch side,
// the item drawer out of the status bar and above the home indicator.
{
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
  };
  const sheetSafe = rule(".s2-layer.is-sheet .s2-layer-panel,\n.s2-layer.is-full .s2-layer-panel");
  assert.match(sheetSafe, /padding-left:\s*max\(16px, env\(safe-area-inset-left/, "sheet / full: left safe area");
  assert.match(sheetSafe, /padding-right:\s*max\(16px, env\(safe-area-inset-right/, "sheet / full: right safe area");
  const side = rule(".s2-layer.is-drawer .s2-layer-panel.s2-side");
  assert.match(side, /safe-area-inset-top/, "item drawer: status bar");
  assert.match(side, /safe-area-inset-bottom/, "item drawer: home indicator");
}

console.log(`shop2Logic.selftest ok (${enKeys.length} strings x ${LOCALES.length} languages, ${uiFiles.length} UI files)`);

// ---------- look links (backend lib/shop2/share.js) ----------
{
  const L = await import(pathToFileURL(join(src, "lib/shop2Look.js")).href);
  assert.deepEqual(L.parseLookText("Yeni görünüm\nhttps://descall.com/shop/look/set/gece-limani"), { kind: "set", ref: "gece-limani", note: "Yeni görünüm", link: "https://descall.com/shop/look/set/gece-limani" });
  assert.equal(L.parseLookText("https://descall.com/shop/look/item/abc-123").ref, "abc-123");
  assert.equal(L.parseLookText("https://descall.com/shop"), null);
  assert.equal(L.isLookText("bak: https://x.app/shop/look/item/9"), true);
  assert.equal(L.isLookText("https://x.app/shop/look/"), false);
  assert.deepEqual(L.parseLookPath("/shop/look/set/kuzey-isigi"), { kind: "set", ref: "kuzey-isigi" });
  assert.equal(L.parseLookPath("/shop/look/hat/x"), null);
  let went = null;
  assert.equal(L.handleShopLookPath("/shop/look/item/42", (p, o) => { went = [p, o]; }), true);
  assert.deepEqual(went, ["/settings/shop", { replace: true }]);
  assert.deepEqual({ kind: L.peekShop2Focus().kind, ref: L.peekShop2Focus().ref }, { kind: "item", ref: "42" });
  assert.equal(L.takeShop2Focus().ref, "42");
  assert.equal(L.takeShop2Focus(), null, "taken once");
  assert.equal(L.handleShopLookPath("/settings/shop", () => {}), false);
  const ml = readFileSync(join(src, "components/chat/MessageList.jsx"), "utf8");
  assert.match(ml, /isLookText\(message\.text\)/, "chat renders look cards");
  console.log("shop2Look ok");
}

// ---------- inventory "Stüdyo" (lib/shop2Inventory.js) ----------
{
  const V = await import(pathToFileURL(join(src, "lib/shop2Inventory.js")).href);
  const NOW = Date.parse("2026-11-22T21:00:00Z");
  const D = 86400000;
  const mk = (id, category, extra = {}) => ({ id, sku: `s2-${category}-${id}`, category, rarity: "epic", price_descoin: 500, name: { tr: id }, ...extra });
  const rows = [
    { itemId: "f1", item: mk("f1", "avatar_frame", { set_key: "mercan", rarity: "epic" }), acquiredVia: "purchase", acquiredAt: new Date(NOW - D).toISOString() },
    { itemId: "f2", item: mk("f2", "avatar_frame", { rarity: "rare", price_descoin: 640 }), acquiredVia: "purchase", acquiredAt: new Date(NOW - 12 * D).toISOString() },
    { itemId: "f3", item: mk("f3", "avatar_frame", { set_key: "galaksi", rarity: "legendary", price_descoin: 2400 }), acquiredVia: "gift", acquiredAt: new Date(NOW - 2 * D).toISOString() },
    { itemId: "b1", item: mk("b1", "banner", { set_key: "mercan" }), acquiredVia: "purchase", acquiredAt: new Date(NOW - 14 * D).toISOString() },
    { itemId: "e1", item: mk("e1", "avatar_effect", { set_key: "mercan" }), acquiredAt: new Date(NOW - 14 * D).toISOString() },
    { itemId: "e2", item: mk("e2", "avatar_effect", { set_key: "galaksi" }), acquiredAt: new Date(NOW - 3 * 3600e3).toISOString() },
    { itemId: "tr", item: { id: "tr", sku: "flag-tr", category: "countries", name: "Türkiye", price_descoin: 0 }, acquiredAt: new Date(NOW - 40 * D).toISOString() },
    { itemId: "old", item: { id: "old", sku: "banner-aurora", category: "banner", name: "Aurora", active: false, price_descoin: 300 }, acquiredAt: new Date(NOW - 200 * D).toISOString() },
    { itemId: "f1", item: mk("f1", "avatar_frame") }, // duplicate row counts once
  ];
  const inv = V.buildInventory(rows, { now: NOW, seen: new Set(["e2"]) });
  assert.equal(inv.total, 8, "every owned item counts once, country flags included");
  assert.deepEqual(inv.retired.map((e) => e.id), ["old"], "retired = no longer sold");
  assert.deepEqual(inv.retiredByCat.banner.map((e) => e.id), ["old"], "retired pieces are kept per slot");
  assert.ok(!inv.byCat.banner.some((e) => e.id === "old"), "a retired piece is not mixed into the slot's live list");
  const onlyOld = V.buildInventory([rows[7]], { now: NOW });
  assert.equal(onlyOld.retiredByCat.banner.length, 1, "a slot holding only retired pieces still has them");
  assert.deepEqual(inv.extras, ["countries"], "flag slot listed after the 9");
  assert.equal(inv.newCount, 2, "new: last 7 days, not seen yet (f1, f3)");
  assert.equal(inv.giftCount, 1);
  assert.equal(inv.value, 500 + 640 + 2400 + 500 + 500 + 500 + 0 + 300, "inventory value");

  // Pending changes: try, try back, take off, merge, prune, effective look.
  const worn = { avatar_frame: "f2", banner: "b1", avatar_effect: "e1" };
  let p = V.setPending({}, worn, "avatar_frame", "f1");
  p = V.setPending(p, worn, "avatar_effect", "e2");
  assert.deepEqual(V.pendingChanges(worn, p), [{ category: "avatar_frame", from: "f2", to: "f1" }, { category: "avatar_effect", from: "e1", to: "e2" }]);
  assert.deepEqual(V.setPending(p, worn, "avatar_frame", "f2"), { avatar_effect: "e2" }, "trying the worn item drops the change");
  assert.deepEqual(V.setPending({}, worn, "banner", null), { banner: null }, "take off is a change");
  assert.deepEqual(V.effectiveLook(worn, p), { avatar_frame: "f1", banner: "b1", avatar_effect: "e2" });
  assert.deepEqual(V.mergePending({}, worn, { avatar_frame: "f2", banner: "b1", avatar_effect: "e2" }), { avatar_effect: "e2" }, "merge keeps only real changes");
  assert.deepEqual(V.prunePending({ avatar_frame: "gone", banner: null, avatar_effect: "e2" }, new Set(["e2"])), { banner: null, avatar_effect: "e2" });
  // Undo stack ("Geri al") is the component's list of previous pending maps: popping restores.
  const stack = [{}, { avatar_frame: "f1" }];
  assert.deepEqual(stack.pop(), { avatar_frame: "f1" });

  // Filters, counts, sort, search.
  const frames = inv.byCat.avatar_frame;
  const counts = V.slotCounts(frames, { equippedId: "f2" });
  assert.deepEqual({ all: counts.all, new: counts.new, gift: counts.gift, eq: counts.equipped, epic: counts.rarity.epic, legendary: counts.rarity.legendary }, { all: 3, new: 2, gift: 1, eq: 1, epic: 1, legendary: 1 });
  const nameOf = (i) => (typeof i.name === "object" ? i.name.tr : i.name);
  const ids = (o) => V.filterSlotItems(frames, { nameOf, equippedId: "f2", ...o }).map((e) => e.id);
  assert.deepEqual(ids({}), ["f1", "f3", "f2"], "newest first");
  assert.deepEqual(ids({ sort: "rarity" }), ["f3", "f1", "f2"]);
  assert.deepEqual(ids({ sort: "value" }), ["f3", "f2", "f1"]);
  assert.deepEqual(ids({ sort: "name" }), ["f1", "f2", "f3"]);
  assert.deepEqual(ids({ filter: "new" }), ["f1", "f3"]);
  assert.deepEqual(ids({ filter: "gift" }), ["f3"]);
  assert.deepEqual(ids({ filter: "equipped" }), ["f2"]);
  assert.deepEqual(ids({ rarity: "rare" }), ["f2"]);
  assert.deepEqual(ids({ set: "none" }), ["f2"]);
  assert.deepEqual(ids({ set: "galaksi" }), ["f3"]);
  assert.deepEqual(ids({ query: "F3" }), ["f3"], "search ignores case");
  assert.deepEqual(V.filterSlotItems(frames, { nameOf, query: "kozmik", setNameOf: (k) => (k === "galaksi" ? "Kozmik Galaksi" : "") }).map((e) => e.id), ["f3"], "search matches the set name");
  assert.deepEqual(V.slotSets(frames), { keys: ["mercan", "galaksi"], none: true });

  // Palette score + "Uyumluya çevir".
  const sets = { mercan: { key: "mercan", palette: ["#ff6f91", "#ffb36b", "#ff7a5c", "#3a1a12"] }, galaksi: { key: "galaksi", palette: ["#587af5", "#c07bff", "#4b5cff", "#f3c8ff"] } };
  const byId = Object.fromEntries(inv.entries.map((e) => [e.id, e.item]));
  const lookItems = (look) => Object.fromEntries(Object.entries(look).map(([c, id]) => [c, byId[id]]));
  const ownedByCat = { avatar_frame: frames.map((e) => e.item), avatar_effect: inv.byCat.avatar_effect.map((e) => e.item), banner: [byId.b1] };
  const rep = V.paletteReport(lookItems({ avatar_frame: "f1", banner: "b1", avatar_effect: "e2" }), sets, ownedByCat);
  assert.equal(rep.setKey, "mercan", "dominant set = most worn pieces");
  assert.ok(rep.score < 100 && rep.score > 0, `mixed look scores below 100 (${rep.score})`);
  assert.equal(rep.weakest.category, "avatar_effect", "the galaxy effect is off the coral palette");
  assert.equal(rep.swatches.find((s) => s.off).category, "avatar_effect");
  assert.equal(rep.suggestion.item.id, "e1", "suggests the owned piece of the dominant set");
  assert.ok(rep.suggestion.score > rep.score);
  const full = V.paletteReport(lookItems({ avatar_frame: "f1", banner: "b1", avatar_effect: "e1" }), sets, ownedByCat);
  assert.equal(full.score, 100);
  assert.equal(full.weakest, null);
  assert.equal(V.paletteReport(lookItems({ avatar_frame: "f2" }), sets, ownedByCat), null, "no set colour: no score");

  // Random combo: locked slots stay, only owned items, deterministic with a seed, not the same look.
  const combo = V.randomCombo({ ownedByCat, current: worn, locks: ["banner"], rng: V.seededRandom(7) });
  assert.ok(!("banner" in combo), "locked slot untouched");
  for (const [c, id] of Object.entries(combo)) assert.ok(ownedByCat[c].some((i) => String(i.id) === id), `${c}: owned item`);
  assert.deepEqual(Object.keys(combo).sort(), ["avatar_effect", "avatar_frame"], "only slots with owned items");
  assert.deepEqual(combo, V.randomCombo({ ownedByCat, current: worn, locks: ["banner"], rng: V.seededRandom(7) }), "same seed, same combo");
  assert.ok(Object.entries(combo).some(([c, id]) => worn[c] !== id), "a different look");
  assert.deepEqual(V.randomCombo({ ownedByCat, locks: ["avatar_frame", "avatar_effect", "banner"] }), {}, "everything locked");
  // Never lands back on the worn look either (a shuffle there leaves nothing pending): many seeds.
  for (let seed = 1; seed <= 200; seed += 1) {
    const cur = V.randomCombo({ ownedByCat, current: worn, locks: ["banner"], rng: V.seededRandom(seed) });
    const next = V.randomCombo({ ownedByCat, current: cur, locks: ["banner"], avoid: [worn], rng: V.seededRandom(seed + 1000) });
    const same = (a, b) => ["avatar_frame", "avatar_effect"].every((c) => String(a[c] ?? "") === String(b[c] ?? ""));
    assert.ok(!same(next, cur) && !same(next, worn), `seed ${seed}: differs from the current and the worn look`);
  }

  // Set progress + missing piece hint ("vitrinde 450 D").
  const prog = V.setProgressList([{ key: "a", ownedCount: 8, pieceCount: 9 }, { key: "b", ownedCount: 0, pieceCount: 9 }, { key: "c", ownedCount: 9, pieceCount: 9 }, { key: "d", ownedCount: 4, pieceCount: 9 }]);
  assert.deepEqual(prog.map((s) => s.key), ["a", "d", "c"], "owned sets, most complete first, complete last");
  assert.equal(prog[0].left, 1);
  const detail = { key: "a", pieces: [{ item: { id: "x1", price_descoin: 500 }, owned: true }, { item: { id: "x2", price_descoin: 520 }, owned: false, priceNow: 480 }, { item: { id: "x3", price_descoin: 600 }, owned: false }] };
  assert.deepEqual(V.missingPiece(detail, [{ item: { id: "x3" }, price: 450 }]), { setKey: "a", left: 2, item: detail.pieces[2].item, price: 450, inStorefront: true }, "storefront price first");
  assert.equal(V.missingPiece(detail, []).price, 480, "else the set page price");
  assert.equal(V.missingPiece({ key: "c", pieces: [{ item: { id: "y" }, owned: true }] }), null);

  // Saved looks: one automatic look only (the duplicate "Önceki görünüm" bug), pins first, match.
  const looks = V.arrangeLooks([
    { id: "p1", kind: "previous", look: { avatar_frame: "f1" }, createdAt: new Date(NOW - 2 * D).toISOString() },
    { id: "s1", name: "Gece", look: { avatar_frame: "f2", banner: "b1" }, createdAt: new Date(NOW - 5 * D).toISOString() },
    { id: "p2", kind: "previous", look: { avatar_frame: "f3" }, createdAt: new Date(NOW - D).toISOString() },
    { id: "s2", name: "Mor", look: {}, pinned: true, createdAt: new Date(NOW - 9 * D).toISOString() },
    { id: "s3", name: "Yeni", look: {}, createdAt: new Date(NOW - 1 * D).toISOString() },
  ]);
  assert.deepEqual(looks.map((o) => o.id), ["s2", "s3", "s1", "p2"], "pinned first, newest saved, one automatic look (the newest)");
  assert.equal(looks.filter((o) => o.auto).length, 1);
  assert.deepEqual(V.arrangeLooks(looks, { pinnedFirst: false }).map((o) => o.id), ["s3", "s1", "s2", "p2"]);
  assert.equal(V.lookMatches({ avatar_frame: "f2", banner: "b1" }, worn), true);
  assert.equal(V.lookMatches({ avatar_frame: "f1" }, worn), false);
  assert.equal(V.lookMatches({}, worn), false, "an empty look is never 'worn'");
  assert.equal(V.lookPieceCount({ a: "1", b: null, c: "2" }), 2);

  // Equip history: rows, titles, "Geri dön" only with owned items.
  const hist = V.normalizeEquipHistory({ total: 3, entries: [
    { id: "h1", at: new Date(NOW - 60e3).toISOString(), kind: "look_apply", source: "single", changes: [{ category: "banner", from: "b0", to: "b1" }] },
    { id: "h2", at: new Date(NOW - 2 * D).toISOString(), kind: "outfit_apply", outfitName: "Gece", changes: [{ category: "avatar_frame", from: "f1", to: "f2" }, { category: "avatar_effect", from: null, to: "e1" }] },
    { id: "h3", at: new Date(NOW - D).toISOString(), kind: "look_apply", source: "random", changes: [] },
  ], items: { b1: { id: "b1" } } });
  assert.deepEqual(hist.entries.map((e) => e.id), ["h1", "h2"], "newest first, empty rows dropped");
  assert.equal(hist.items.get("b1").id, "b1");
  assert.equal(V.historyKind(hist.entries[0]), "slot");
  assert.equal(V.historyKind(hist.entries[1]), "outfit");
  assert.equal(V.historyKind({ kind: "look_apply", source: "random", changes: [1, 2] }), "random");
  assert.equal(V.historyKind({ kind: "equip", changes: [1] }), "set");
  assert.deepEqual(V.revertLook(hist.entries[1], new Set(["f1"])), { avatar_frame: "f1", avatar_effect: null }, "back to the old frame, the effect comes off");
  assert.deepEqual(V.revertLook(hist.entries[0], new Set()), {}, "an item no longer owned is not put back");

  // Keyboard: 1-9 switch slots, never while typing.
  assert.equal(V.slotForKey("1"), "avatar_frame");
  assert.equal(V.slotForKey("9"), "join_sound");
  assert.equal(V.slotForKey("0"), null);
  assert.equal(V.slotForKey("a"), null);
  assert.equal(V.isTypingTarget({ tagName: "INPUT" }), true);
  assert.equal(V.isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(V.isTypingTarget({ tagName: "BUTTON" }), false);
  assert.deepEqual(V.ageOf(NOW - 3 * D, NOW), { unit: "day", n: 3 });
  assert.deepEqual(V.ageOf(NOW - 14 * D, NOW), { unit: "week", n: 2 });
  console.log("shop2Inventory ok");
}

// ---------- set piece strip: one explicit tile size for every width ----------
{
  const { slotStripFit, SLOT_STAGE_PX } = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "shop2Logic.js")).href);
  const fits = (r, w, gap = 8) => r.scroll || r.cols * r.tile + (r.cols - 1) * gap <= w + 0.001;
  // Desktop banner: a fixed 3 x 3 square of 58 px tiles.
  assert.deepEqual(slotStripFit({ width: 190, cols: 3, fixed: 58 }), { tile: 58, k: 0.9063, cols: 3, rows: 3, scroll: false });
  // Stacked (iPad, narrow window): one row of 9, capped at the max size.
  const wide = slotStripFit({ width: 1300, cols: 9, fixed: 0, min: 44, max: 84, gap: 8 });
  assert.deepEqual([wide.tile, wide.cols, wide.rows, wide.scroll], [84, 9, 1, false]);
  for (const w of [1300, 1000, 760, 700, 640, 520, 470]) {
    const r = slotStripFit({ width: w, cols: 9, fixed: NaN, min: 44, max: 84, gap: 8 });
    assert.ok(r.tile >= 44 && r.tile <= 84 && fits(r, w), `9 columns at ${w}px: ${JSON.stringify(r)}`);
    assert.equal(r.k, Math.round((r.tile / SLOT_STAGE_PX) * 1e4) / 1e4);
  }
  // Too narrow for 9: two even rows (5 + 4), never 7 + 2.
  const two = slotStripFit({ width: 400, cols: 9, fixed: 0, min: 44, max: 84, gap: 8 });
  assert.deepEqual([two.cols, two.rows, two.scroll], [5, 2, false]);
  assert.ok(fits(two, 400));
  // Phone (5 columns): fits down to 5 x 44 + 4 x 8 = 252 px, then one row that scrolls (snap).
  const phone = slotStripFit({ width: 330, cols: 5, fixed: 0, min: 44, max: 72, gap: 8 });
  assert.deepEqual([phone.tile, phone.cols, phone.rows, phone.scroll], [59, 5, 2, false]);
  const tiny = slotStripFit({ width: 240, cols: 5, fixed: 0, min: 44, max: 72, gap: 8 });
  assert.deepEqual([tiny.tile, tiny.cols, tiny.rows, tiny.scroll], [44, 9, 1, true]);
  // Unmeasured (0 / NaN width) or junk settings: a safe minimum, never NaN.
  for (const bad of [{}, { width: 0 }, { width: NaN, cols: "x", min: -1, max: 0, gap: NaN }]) {
    const r = slotStripFit(bad);
    assert.ok(Number.isFinite(r.tile) && r.tile >= 44 && Number.isFinite(r.k) && r.cols >= 1, `safe default ${JSON.stringify(bad)}`);
  }
  console.log("slotStripFit ok");
}

// Setler rotation (2 sets every 3 weeks): the GET /api/shop2/sets `rotation` block.
{
  assert.equal(normalizeRotation(null), null);
  assert.equal(normalizeRotation({ period: 1 }), null, "no endsAt = no indicator");
  const r = normalizeRotation({ period: 3, periods: 12, endsAt: "2027-01-31T21:00:00.000Z", startsAt: "2027-01-10T21:00:00.000Z" });
  assert.deepEqual([r.period, r.periods, r.perPeriod, r.periodDays], [3, 12, 2, 21]);
  assert.equal(r.endsAt, Date.parse("2027-01-31T21:00:00.000Z"));
  assert.equal(normalizeRotation({ period: 99, periods: 4, endsAt: 1 }).period, 4, "period clamped to the cycle");
  assert.equal(normalizeRotation({ period: -2, periods: 0, endsAt: 1 }).period, 1);
  const dots = rotationDots(r);
  assert.equal(dots.length, 12);
  assert.deepEqual(dots.slice(0, 4).map((d) => d.state), ["past", "past", "now", "next"]);
  const long = rotationDots({ period: 20, periods: 30 }, 12);
  assert.equal(long.length, 12, "a long cycle shows a window");
  assert.ok(long.some((d) => d.state === "now" && d.index === 20));
  assert.ok(long[long.length - 1].index <= 30);
  assert.deepEqual(rotationDots(null), []);
  console.log("shop2 rotation ok");
}
