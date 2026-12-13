// Desktop Store (desk-store draft A) rules: current offer only, today's 4 cards, night, hero,
// price / discount / balance math, search, keyboard, purchase plans, wiring.
// Run: node src/lib/deskStore.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  STORE_HIDDEN_CATEGORIES,
  balanceAfter,
  buildHero,
  buildNightCards,
  buildOffer,
  buildToday,
  foldStore,
  heroStep,
  isEquipped,
  markOwned,
  nightSummary,
  priceParts,
  purchasePlan,
  searchOffer,
  searchSuggestions,
  shelfKey,
  sortShelf,
  timeLeft,
  wearing,
} from "./deskStore.js";
import { deskNavHomeRow } from "./deskNav.js";
import { appPathForView, isAuthenticatedAppPath, parseAppRoute } from "./appRoutes.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const read = (p) => readFileSync(join(src, p), "utf8");

const NOW = Date.UTC(2026, 11, 13, 18, 41);
const item = (id, category, price, extra = {}) => ({ id, category, price_descoin: price, rarity: "rare", name: { tr: `Ürün ${id}`, en: `Item ${id}` }, ...extra });

const storefront = {
  resetsAt: NOW + 5 * 3600_000 + 19 * 60_000,
  balance: 4280,
  earnedToday: 60,
  slots: [
    { index: 1, item: item("a", "banner", 880), price: 660, basePrice: 880, owned: false, available: true, badges: [] },
    { index: 2, item: item("b", "avatar_effect", 400), price: 400, basePrice: 400, owned: false, available: true, badges: ["new_item"] },
    { index: 3, item: item("c", "theme", 600), price: 600, basePrice: 600, owned: true, available: true, badges: [] },
    { index: 4, item: item("bdg", "profile_badge", 250, { sku: "s2-profile_badge-x" }), price: 250, basePrice: 250, owned: false, available: true, badges: [] },
  ],
};
const rotation = { endsAt: NOW + 6 * 86400_000 + 4 * 3600_000, period: 1, periods: 4 };
const sets = [{ key: "kar", name: { tr: "Kar Feneri", en: "Snow Lantern" }, inRotation: true, onSale: true, sum: 6250, setPrice: 4690, discountPct: 25, pieceCount: 3, palette: ["#B8862A", "#4A2F1A"] }];
const setDetails = {
  kar: {
    key: "kar",
    name: sets[0].name,
    sum: 1900,
    setPrice: 1420,
    yourPrice: 1420,
    discountPct: 25,
    endsAt: rotation.endsAt,
    cover: item("p1", "banner", 900, { set_key: "kar" }),
    pieces: [
      { item: item("p1", "banner", 900, { set_key: "kar" }), owned: false, priceNow: null },
      { item: item("p2", "chat_bubble", 500, { set_key: "kar" }), owned: true, priceNow: null },
      { item: item("p3", "profile_badge", 500, { set_key: "kar" }), owned: false, priceNow: null },
      // The same item as storefront card "b" at a higher price: the cheaper storefront card wins.
      { item: item("b", "avatar_effect", 400, { set_key: "kar" }), owned: false, priceNow: 450 },
    ],
  },
};
const night = {
  open: true,
  closesAt: NOW + 2 * 3600_000,
  cards: [
    { index: 0, flipped: true, item: item("n1", "profile_aura", 1400), price: 1050, basePrice: 1400, bought: false },
    { index: 1, flipped: false, item: null, price: 0, basePrice: 0 },
    { index: 2, flipped: true, item: item("n2", "profile_aura", 300), price: 200, basePrice: 300, bought: true },
  ],
};
const me = { id: "u1", equippedTheme: { id: "c", category: "theme" }, equippedBanner: { id: "old", category: "banner", name: "Sisli Rıhtım" } };

// ── offer: only what is on sale now ──
const offer = buildOffer({ storefront, sets, setDetails, night, rotation, me });
const ids = offer.map((e) => e.id).sort();
assert.deepEqual(ids, ["a", "b", "bdg", "c", "n1", "n2", "p1", "p2", "p3"], "storefront + rotation set pieces + turned night cards");
for (const h of ["profile_background", "profile_title", "countries", "sound_pack"]) assert.ok(STORE_HIDDEN_CATEGORIES.includes(h), `${h} hidden`);
// Market 2.0 sells s2 badges (storefront + set pieces), like Ayarlar > Mağaza: never hidden here.
assert.ok(!STORE_HIDDEN_CATEGORIES.includes("profile_badge"), "Market 2.0 badges are shown");
const withClosed = buildOffer({ storefront: { slots: [{ index: 1, item: item("flag", "countries", 250), price: 250, basePrice: 250, available: true }] }, sets, setDetails: { kar: { ...setDetails.kar, pieces: [{ item: item("tt", "profile_title", 100, { set_key: "kar" }), owned: false }] } } });
assert.deepEqual(withClosed.map((e) => e.id), ["flag"], "a dealt storefront card is always shown; closed set pieces are not");
const byId = Object.fromEntries(offer.map((e) => [e.id, e]));
assert.equal(byId.b.source, "storefront", "duplicate keeps the cheaper storefront card");
assert.equal(byId.b.price, 400);
assert.equal(byId.b.isNew, true, "new_item badge");
assert.equal(byId.a.discountPct, 25, "storefront discount = list vs today's price");
assert.equal(byId.a.off, 220);
assert.equal(byId.c.owned && byId.c.equipped, true, "owned + worn = equipped");
assert.equal(byId.p2.owned && !byId.p2.equipped, true, "owned set piece not worn");
assert.equal(byId.p1.setKey, "kar");
assert.equal(byId.p1.endsAt, rotation.endsAt, "set pieces end with the rotation period");
assert.equal(byId.n1.source, "night");
assert.equal(byId.n1.cardIndex, 0);
assert.equal(byId.n1.discountPct, 25);
assert.equal(byId.n2.owned, true, "a bought night card is owned");
assert.equal(byId.a.endsAt, storefront.resetsAt, "storefront cards end at the reset");

// Nothing without data; a closed night adds nothing; off-rotation sets add nothing.
assert.deepEqual(buildOffer({}), []);
assert.equal(buildOffer({ night: { ...night, open: false } }).length, 0);
assert.equal(buildOffer({ sets: [{ ...sets[0], inRotation: false }], setDetails }).length, 0, "off-rotation set is not sold");
assert.equal(buildOffer({ storefront: { slots: [{ ...storefront.slots[0], available: false }] } }).length, 0, "unavailable card");

// ── today: the 4 storefront cards in slot order, whatever the category, owned kept ──
const todays = buildToday(offer, storefront);
assert.deepEqual(todays.map((e) => e.id), ["a", "b", "c", "bdg"], "slot order, all 4 cards");
assert.equal(todays[2].owned, true, "an owned card stays on the Vitrin (Sende)");
assert.equal(todays[3].category, "profile_badge", "a badge card is not dropped");
assert.deepEqual(buildToday(offer, { slots: [...storefront.slots].reverse() }).map((e) => e.id), ["a", "b", "c", "bdg"], "sorted by slot index");
assert.deepEqual(buildToday(offer, { slots: [{ ...storefront.slots[0], available: false }, storefront.slots[1]] }).map((e) => e.id), ["b"], "unavailable card left out");
assert.deepEqual(buildToday(offer, null), []);
const five = { slots: [...storefront.slots, { index: 5, item: item("n1", "profile_aura", 1400), price: 1, basePrice: 1, available: true }] };
assert.equal(buildToday(offer, five).length, 4, "never more than 4");
// Set pieces never come back as category shelves: the page has no shelf, chip or catalog view.

// ── night market ──
assert.deepEqual(buildNightCards(offer, night).map((e) => e.id), ["n1", "n2"], "turned cards in card order");
assert.deepEqual(buildNightCards(offer, { ...night, open: false }), []);
assert.deepEqual(nightSummary(night), { total: 3, turned: 2, flipsLeft: null, closesAt: night.closesAt, eligible: true });
assert.equal(nightSummary({ open: false }), null);
assert.deepEqual(sortShelf([{ id: "x", owned: false, discountPct: 0, price: 500 }, { id: "y", owned: false, discountPct: 10, price: 900 }]).map((e) => e.id), ["y", "x"], "on sale first");

// ── hero ──
const hero = buildHero({ sets, setDetails, rotation });
assert.equal(hero.length, 1);
assert.equal(hero[0].pay, 1420, "your price from the set detail");
assert.equal(hero[0].sum, 1900);
assert.equal(hero[0].discountPct, 25);
assert.equal(hero[0].ownedCount, 1);
assert.equal(hero[0].complete, false);
assert.equal(hero[0].visiblePieces.length, 4, "every piece, badge included, in the try-on");
assert.equal(hero[0].endsAt, rotation.endsAt);
assert.equal(buildHero({ sets: [{ ...sets[0], inRotation: false }] }).length, 0);
assert.deepEqual(
  buildHero({ sets: [{ ...sets[0], tagline: null, cover: { id: "cv", category: "banner", description: { tr: "Kapak" } } }] })[0].tagline,
  { tr: "Kapak" },
  "no set tagline: the cover banner's description",
);
assert.equal(buildHero({ sets: [{ ...sets[0], tagline: "Set", cover: { description: "x" } }] })[0].tagline, "Set");
assert.equal(heroStep(0, 3, 1), 1);
assert.equal(heroStep(0, 3, -1), 2);
assert.equal(heroStep(2, 3, 1), 0);
assert.equal(heroStep(0, 0, 1), 0);

// ── price / balance ──
assert.deepEqual(priceParts(660, 880), { price: 660, base: 880, off: 220, pct: 25 });
assert.deepEqual(priceParts(500, 400), { price: 500, base: 500, off: 0, pct: 0 }, "never a negative discount");
assert.deepEqual(balanceAfter(4280, 660), { before: 4280, after: 3620, enough: true, short: 0 });
assert.deepEqual(balanceAfter(300, 660), { before: 300, after: -360, enough: false, short: 360 });
assert.deepEqual(balanceAfter(660, 660), { before: 660, after: 0, enough: true, short: 0 }, "exact balance is enough");
assert.equal(balanceAfter(null, 10).enough, true, "unknown balance: the server decides");

// ── search (offer only, Turkish folding) ──
assert.equal(foldStore("Kış IŞIĞI Şövalye"), "kis isigi sovalye");
const nameOf = (it) => it?.name?.tr || "";
const searched = searchOffer([...offer, { id: "zz", category: "banner", item: { id: "zz", name: { tr: "Kış Işığı" } }, owned: false, discountPct: 0, price: 1 }], "kis isigi", { nameOf });
assert.deepEqual(searched.map((e) => e.id), ["zz"]);
assert.deepEqual(searchOffer(offer, "   ", { nameOf }), []);
assert.equal(searchOffer(offer, "banner", { nameOf, categoryOf: (c) => c }).every((e) => e.category === "banner"), true, "category label matches");
assert.equal(searchOffer(offer, "snow", { nameOf, setNameOf: (n) => n?.en || "" }).length, 3, "set name matches its pieces (badge piece included)");
const sug = searchSuggestions(offer, "mor kedi", { nameOf });
assert.ok(sug.length > 0 && sug.length <= 3, "suggestions come from the offer");
assert.ok(sug.every((n) => offer.some((e) => nameOf(e.item) === n)));

// ── time, keys, plans, optimistic ──
assert.deepEqual(timeLeft(NOW + (6 * 1440 + 4 * 60) * 60_000, NOW), { days: 6, hours: 4, minutes: 0, ms: (6 * 1440 + 4 * 60) * 60_000 });
assert.equal(timeLeft(NOW - 1, NOW), null);
assert.equal(timeLeft(null, NOW), null);
assert.equal(shelfKey(0, 5, "ArrowRight"), 1);
assert.equal(shelfKey(4, 5, "ArrowRight"), 4);
assert.equal(shelfKey(0, 5, "ArrowLeft"), 0);
assert.equal(shelfKey(2, 5, "End"), 4);
assert.equal(shelfKey(2, 5, "Home"), 0);
assert.equal(shelfKey(2, 5, "a"), null);
assert.deepEqual(purchasePlan(byId.a), { kind: "item", source: "storefront" });
assert.deepEqual(purchasePlan(byId.p1), { kind: "item", source: "set" });
assert.deepEqual(purchasePlan(byId.n1), { kind: "night", cardIndex: 0 });
assert.deepEqual(purchasePlan({ kind: "set", setKey: "kar" }), { kind: "set", setKey: "kar" });
const after = markOwned(offer, ["a"], { equip: true });
assert.equal(after.find((e) => e.id === "a").owned, true);
assert.equal(after.find((e) => e.id === "a").equipped, true);
assert.equal(offer.find((e) => e.id === "a").owned, false, "markOwned does not mutate (rollback keeps the old list)");
const worn = wearing(me, "banner", byId.a.item);
assert.equal(isEquipped(worn, byId.a.item), true);
assert.equal(isEquipped(me, byId.a.item), false);
assert.equal(wearing(me, "banner", null).equippedBanner, null);

// ── navigation wiring ──
assert.equal(deskNavHomeRow({ activeView: "store" }), "store", "Mağaza row is highlighted on /store");
assert.deepEqual(parseAppRoute("/store"), { view: "store", settingsTab: null });
assert.equal(appPathForView("store"), "/store");
assert.equal(isAuthenticatedAppPath("/store"), true);
const app = read("App.jsx");
assert.match(app, /requestedRoute\.view === "store" && !deskNavOn\)[\s\S]{0,80}navigate\("\/settings\/shop", \{ replace: true \}\)/, "web desktop / phones keep /settings/shop");
assert.match(app, /requestedRoute\.view !== "store" \|\| deskNavOn/, "Settings never returns to a /store the layout cannot show");
const layout = read("components/layout/AppLayout.jsx");
assert.match(layout, /onOpenShop: \(\) => handleViewChange\("store"\)/, "the column's Mağaza row opens the store page");
const panel = read("components/layout/ChatPanel.jsx");
assert.match(panel, /lazy\(\(\) => import\("\.\.\/store\/DeskStorePage\.jsx"\)\)/, "store chunk is lazy");
assert.match(panel, /activeView === "store" && deskNav && deskStore/, "desk nav only");
const page = read("components/store/DeskStorePage.jsx");
assert.doesNotMatch(page, /getShopCatalog|shop2Api\.catalog\(/, "the store never lists the whole catalog");
assert.match(page, /buildOffer\(/);
assert.match(page, /buildToday\(/, "home = today's 4 cards");
assert.doesNotMatch(page, /buildShelves|offerCategories|data-store-shelf|kind: "cats"|kind: "cat"/, "no category shelves, chips or Kategoriler (owner rule 13 Dec)");
assert.match(page, /marketOnly=\{only\}/, "Envanter / Gece pazarı = the Ayarlar > Mağaza tab itself, in place");
assert.match(page, /openInventory = useCallback\(\(\) => go\(\{ kind: "inventory" \}\)/, "Envanter opens in the store, not Settings");
const market = read("components/shop2/Shop2Market.jsx");
assert.match(market, /only = null,/);
// Ayarlar > Mağaza is the same store (owner rule 13 Dec): no "Tüm ürünler" tab, no catalog search.
assert.doesNotMatch(market, /id: "all", icon/, "no Tüm ürünler tab in Ayarlar > Mağaza");
assert.doesNotMatch(market, /allProducts/, "the classic catalog is not passed to the market");
assert.doesNotMatch(read("components/settings/ShopPanel.jsx"), /allProducts=/);
assert.doesNotMatch(read("components/shop2/Shop2Search.jsx"), /shop2Api\.catalog\(/, "market search never lists the whole catalog");
assert.match(read("components/settings/ShopPanel.jsx"), /only=\{marketOnly\}/);
const dialog = read("components/store/DeskStoreDialog.jsx");
assert.match(dialog, /OverlayPortal/);
assert.match(dialog, /useModalFocus\(/);
for (const f of ["components/store/DeskStorePage.jsx", "components/store/DeskStoreParts.jsx", "components/store/DeskStoreDialog.jsx"]) {
  assert.doesNotMatch(read(f), /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, `${f}: no emoji`);
}
const css = read("styles/desk-store.css").replace(/\/\*[\s\S]*?\*\//g, "");
assert.doesNotMatch(css, /animation:[^;]*infinite/, "no infinite animation");
for (const m of css.matchAll(/transition:\s*([^;]+);/g)) {
  for (const part of m[1].split(/,(?![^(]*\))/)) assert.match(part.trim(), /^(transform|opacity)\b/, `transition only on transform / opacity: ${part}`);
}
assert.match(css, /prefers-reduced-transparency/);
assert.match(css, /html\.a11y-solid/);
assert.match(read("styles/overlay.css"), /\.dst-scrim/, "scrim in the overlay.css lists");
assert.equal((read("styles/frost.css").match(/\.dst-dlg/g) || []).length, 4, "dialog in all 4 frost.css lists");

console.log("deskStore selftest ok");
