// Server emoji and stickers, draft C: picker sections, ladder, drop to create, wiring.
// Run: node frontend/src/lib/serverExpressionsPanel.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CHAT_IMAGE_MIME,
  OPEN_PANEL_EVENT,
  chatImageDragData,
  errorKey,
  foldSearch,
  isFavorite,
  ladderView,
  matchesQuery,
  mergeRecent,
  pickerSections,
  readChatImageDrag,
  serverInitials,
  slotSummary,
  stickerPacks,
  suggestExpressionName,
} from "./serverExpressionsPanel.js";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, rel), "utf8");
const ID = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

// Turkish-insensitive search.
assert.equal(foldSearch("Gece_Kuşu"), "gecekusu");
assert.equal(foldSearch("İSTEK"), "istek");
assert.ok(matchesQuery("gecekusu", "Kuşu"));
assert.ok(matchesQuery("tac", ""));
assert.ok(!matchesQuery("tac", "pizza"));

// Ladder (draft C: 50 Ücretsiz, 100 / 2, 150 / 5, 250 + 60 / 10).
const ladder = [
  { level: 0, boosts: 0, emojiSlots: 50, stickerSlots: 0, reached: true, current: false },
  { level: 1, boosts: 2, emojiSlots: 100, stickerSlots: 0, reached: true, current: false },
  { level: 2, boosts: 5, emojiSlots: 150, stickerSlots: 0, reached: true, current: false },
  { level: 3, boosts: 10, emojiSlots: 250, stickerSlots: 60, reached: true, current: true },
];
const view = ladderView({ ladder });
assert.deepEqual(view.map((s) => s.slotsLabel), ["50", "100", "150", "250 + 60"]);
assert.equal(view[0].free, true);
assert.equal(view.filter((s) => s.current).length, 1);
assert.equal(ladderView({ emojiSlots: 50 }).length, 1, "no ladder = the free step");
const sum = slotSummary({ slots: 250, used: 241, level: 3, boostCount: 11, ladder, stickersUnlocked: true }, { slots: 60, used: 18 });
assert.equal(sum.emojiLeft, 9);
assert.equal(sum.stickerUsed, 18);
assert.equal(sum.stickerSlots, 60);
assert.equal(sum.nextBoosts, null);
assert.equal(sum.stickerBoosts, 10);
const sum2 = slotSummary({ slots: 50, used: 50, level: 0, boostCount: 1, ladder: ladder.map((s, i) => ({ ...s, reached: i === 0, current: i === 0 })) });
assert.equal(sum2.emojiLeft, 0);
assert.equal(sum2.nextBoosts, 2);

// Recent rows: both kinds, newest first.
const recent = mergeRecent(
  [{ id: ID(1), name: "tac", createdAt: "2026-12-06T10:00:00Z" }, { id: ID(2), name: "geri_sayim", createdAt: "2026-12-03T10:00:00Z" }],
  [{ id: ID(3), name: "gg_kupa", createdAt: "2026-12-05T10:00:00Z" }],
);
assert.deepEqual(recent.map((r) => `${r.kind}:${r.name}`), ["emoji:tac", "sticker:gg_kupa", "emoji:geri_sayim"]);
assert.equal(mergeRecent([{ id: ID(1) }, { id: ID(2) }], [{ id: ID(3) }, { id: ID(4) }], 0).length, 4, "0 = all");

// Drop to create: names and the chat drag payload.
assert.equal(suggestExpressionName("Kahve Vakti.png"), "Kahve_Vakti");
assert.equal(suggestExpressionName("çay-saati.gif"), "cay_saati");
assert.equal(suggestExpressionName("x.png"), "", "one letter is not a valid name");
assert.equal(suggestExpressionName(""), "");
const dt = { data: {}, setData(k, v) { this.data[k] = v; }, getData(k) { return this.data[k] || ""; } };
dt.setData(CHAT_IMAGE_MIME, chatImageDragData({ serverId: "s1", channelId: "c1", messageId: "m1", url: "https://x/y.png", name: "y.png" }));
assert.deepEqual(readChatImageDrag(dt), { serverId: "s1", channelId: "c1", messageId: "m1", url: "https://x/y.png", name: "y.png" });
assert.equal(readChatImageDrag({ getData: () => "{bad" }), null);
assert.equal(readChatImageDrag({ getData: () => JSON.stringify({ messageId: 1 }) }), null);
assert.equal(readChatImageDrag(null), null);

// Error keys.
assert.equal(errorKey("slots_full"), "sxp.err.slots_full");
assert.equal(errorKey("weird"), "sxp.err.generic");
assert.equal(errorKey(undefined), "sxp.err.generic");
assert.equal(errorKey("MEDIA_BLOCKED"), "media.blocked", "the safety check refusal has its own message");

// Picker sections: Favoriler, this server, other servers (locked without Descall+).
const local = [{ id: ID(1), name: "gecekusu", url: "u1" }, { id: ID(2), name: "tac", url: "u2", animated: true }];
const mine = [
  { id: "s2", name: "Piksel Atölye", emojis: [{ id: ID(5), name: "elmas", url: "u5" }], stickers: [{ id: ID(6), name: "selam", url: "u6" }] },
  { id: "s1", name: "Same server, skipped", emojis: [{ id: ID(9), name: "dup", url: "u9" }] },
];
const favorites = [{ kind: "emoji", id: ID(2) }, { kind: "emoji", id: ID(5) }, { kind: "sticker", id: ID(6) }];
let secs = pickerSections({ kind: "emoji", serverId: "s1", serverName: "Gece Kuşları", local, mine, favorites, plus: false });
assert.deepEqual(secs.map((s) => s.type), ["fav", "server", "other"]);
assert.deepEqual(secs[0].items.map((i) => i.name), ["tac", "elmas"]);
assert.equal(secs[0].items[1].locked, true, "a favourite of another server stays locked without Descall+");
assert.equal(secs[1].count, 2);
assert.equal(secs[1].items[1].token, `<a:tac:${ID(2)}>`);
assert.equal(secs[2].locked, true);
assert.equal(secs[2].title, "Piksel Atölye");
secs = pickerSections({ kind: "emoji", serverId: "s1", local, mine, favorites, plus: true });
assert.equal(secs[2].locked, false);
assert.equal(secs[2].items[0].token, `<:elmas:${ID(5)}>`);
// Search filters every section; an empty own section disappears while searching.
secs = pickerSections({ kind: "emoji", serverId: "s1", local, mine, favorites: [], plus: true, query: "elm" });
assert.deepEqual(secs.map((s) => s.type), ["other"]);
// DMs and groups: no own server section.
secs = pickerSections({ kind: "emoji", serverId: null, local: [], mine, favorites, plus: true });
assert.deepEqual(secs.map((s) => s.type), ["fav", "other", "other"]);
assert.ok(!secs.some((s) => s.type === "server"));
// Stickers.
secs = pickerSections({ kind: "sticker", serverId: "s1", local: [{ id: ID(7), name: "gg_kupa", url: "u7" }], mine, favorites, plus: true });
assert.equal(secs[0].type, "fav");
assert.equal(secs[0].items[0].token, `<sticker:selam:${ID(6)}>`);
const packs = stickerPacks(secs, { builtinCount: 8 });
assert.deepEqual(packs.map((p) => p.type), ["fav", "server", "other", "descall"]);
assert.equal(packs.at(-1).count, 8);
assert.equal(stickerPacks([], {})[0].count, 0, "Favoriler chip is always first");

assert.equal(serverInitials("Gece Kuşları"), "GK");
assert.equal(serverInitials("pixel"), "PI", "one word = two letters");
assert.equal(serverInitials(""), "?");
assert.ok(isFavorite(favorites, "emoji", ID(2).toUpperCase()));
assert.ok(!isFavorite(favorites, "sticker", ID(2)));

// Wiring.
const composer = read("../components/chat/MessageComposer.jsx");
assert.ok(composer.includes("<ExpressionTabs") && composer.includes("<ServerEmojiSections") && composer.includes("<StickerPacks") && composer.includes("<PickerFooter"), "composer picker uses the draft C parts");
assert.ok(composer.includes('data-testid="ds-picker"'), "the Descall logo emoji / stickers stay in the Emoji tab");
const chatPanel = read("../components/layout/ChatPanel.jsx");
assert.ok(chatPanel.includes('data-testid="sxp-open"') && chatPanel.includes("<ServerExpressionsPanel") && chatPanel.includes("<ServerExpressionsSheet"), "header button, dock and phone sheet");
assert.ok(chatPanel.includes("window.addEventListener(OPEN_PANEL_EVENT"), "Server Settings opens the panel through the window event");
assert.equal(OPEN_PANEL_EVENT, "descall:open-server-expressions");
const hub = read("../components/servers/hub/pagesHub.jsx");
// Server menu v2: the row comes from the settings nav model (page "ex", action "expressions").
const nav = read("./serverSettingsNav.js");
assert.ok(/id: "ex"[\s\S]{0,400}action: "expressions"/.test(nav), "Server Settings page ex opens the panel");
assert.ok(hub.includes("useOpenExpressions") && hub.includes("requestOpenPanel(sid)"), "Server Settings row");
const sidebar = read("../components/servers/ServersSidebar.jsx");
assert.ok(sidebar.includes("requestOpenPanel(sid)") && sidebar.includes("hasPendingOpen(sid)"), "desktop Server Settings opens the panel too");
// Phone (Dec 2026 audit): the row is tapped from the channel list where no chat is mounted;
// the request waits, the hub opens the first text channel and the chat takes it.
assert.ok(hub.includes("hasPendingOpen(sid)") && hub.includes("isTextLikeChannel(c)"), "hub falls back to the first text channel");
assert.ok(chatPanel.includes("takePendingOpen(activeServer?.id)"), "chat takes a waiting request");
const list = read("../components/chat/MessageList.jsx");
assert.ok(list.includes("CHAT_IMAGE_MIME") && list.includes("resolveStickerAnywhere"), "chat images drag to the panel; stickers of other servers draw");
assert.ok(list.includes("emojiServerId={emojiServerId}"), "reactions know the server");
const reactions = read("../components/chat/MessageReactions.jsx");
assert.ok(reactions.includes("<ReactionEmoji value={emoji}"), "reaction chips draw server emoji tokens");
// A deleted emoji is read through the remote route (fails); after "Geri al" the same element must
// draw its own image again, so the fallback remembers the failed URL, never a plain flag.
for (const f of ["../components/chat/MessageContent.jsx", "../components/chat/expressions/ReactionEmoji.jsx"]) {
  assert.ok(read(f).includes("setFailedUrl(emoji.url)"), `${f}: image fallback keyed on the URL`);
}
const sheet = read("../components/servers/expressions/ServerExpressionsPanel.jsx");
assert.ok(sheet.includes("<OverlayPortal>") && sheet.includes('className="sxp-scrim"') && sheet.includes('className="sxp-sheet"') && sheet.includes('aria-modal="true"') && sheet.includes("useModalFocus("), "phone sheet: portal, scrim, focus trap");
const frost = read("../styles/frost.css");
assert.equal((frost.match(/\.sxp-sheet\b/g) || []).length, 4, ".sxp-sheet in all 4 frost lists");
const overlay = read("../styles/overlay.css");
assert.ok((overlay.match(/\.sxp-scrim\b/g) || []).length >= 4, ".sxp-scrim in the overlay lists");
const css = read("../styles/server-expressions.css");
assert.ok(!/font-size:\s*\d/.test(css), "type scale tokens only");
for (const f of ["../components/chat/expressions/ExpressionPicker.jsx", "../components/servers/expressions/ServerExpressionsPanel.jsx", "../components/chat/expressions/ReactionEmoji.jsx"]) {
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(read(f)), `${f}: no emoji characters in the UI`);
}

console.log("serverExpressionsPanel selftest ok");

{
  const { requestOpenPanel, takePendingOpen, hasPendingOpen } = await import("./serverExpressionsPanel.js");
  requestOpenPanel("s1", 1000);
  assert.equal(hasPendingOpen("s1", 1500), true);
  assert.equal(takePendingOpen("s2", 1500), false, "other server");
  assert.equal(takePendingOpen("s1", 1500), true);
  assert.equal(takePendingOpen("s1", 1600), false, "taken once");
  requestOpenPanel("s1", 1000);
  assert.equal(takePendingOpen("s1", 20000), false, "expired");
}
