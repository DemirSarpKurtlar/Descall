"use strict";

/** node frontend/backend/lib/serverExpressions/model.selftest.cjs */

const assert = require("node:assert/strict");
const m = require("./model");

const A = "11111111-2222-4333-8444-555555555555";
const B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const C = "99999999-8888-4777-8666-555555555555";

let n = 0;
function t(name, fn) {
  fn();
  n += 1;
}

t("names", () => {
  assert.ok(m.isValidName("kedi"));
  assert.ok(m.isValidName("Kedi_Guluyor_2"));
  assert.ok(!m.isValidName("k"));
  assert.ok(!m.isValidName("a".repeat(33)));
  assert.ok(!m.isValidName("kedi-gul"));
  assert.ok(!m.isValidName("gülüş"));
  assert.ok(!m.isValidName(null));
});

t("suggestName folds Turkish and file names", () => {
  assert.equal(m.suggestName("Kedi Gülüyor.png"), "Kedi_Guluyor");
  assert.equal(m.suggestName("şaşkın-ördek.gif"), "saskin_ordek");
  assert.equal(m.suggestName("İyi GECE!!.webp"), "Iyi_GECE");
  assert.equal(m.suggestName("x.png"), "x_");
  assert.equal(m.suggestName("...png"), null);
  assert.equal(m.suggestName("a".repeat(40)).length, 32);
});

t("tokens parse", () => {
  const text = `selam <:kedi:${A}> ve <a:dans:${B.toUpperCase()}> <:x:${A}> <:bad name:${A}>`;
  const toks = m.parseEmojiTokens(text);
  assert.equal(toks.length, 2);
  assert.deepEqual(toks.map((x) => [x.name, x.id, x.animated]), [["kedi", A, false], ["dans", B, true]]);
  assert.deepEqual(m.referencedIds(text).emojiIds, [A, B]);
  assert.equal(m.emojiToken({ id: A, name: "kedi", animated: true }), `<a:kedi:${A}>`);
  assert.equal(m.stickerToken({ id: C, name: "selam" }), `<sticker:selam:${C}>`);
});

t("sticker is the whole message", () => {
  assert.deepEqual(m.stickerOfText(`  <sticker:selam:${C}> `), { name: "selam", id: C });
  assert.equal(m.stickerOfText(`hey <sticker:selam:${C}>`), null);
  assert.equal(m.stickerOfText(`<:selam:${C}>`), null);
  assert.equal(m.stickerOfText(null), null);
});

t("rewriteForServer keeps own, drops foreign", () => {
  const emojis = new Map([[A, { id: A, name: "kedi", animated: false }]]);
  const stickers = new Map([[C, { id: C, name: "selam", animated: false }]]);
  // Own emoji normalised (name and animated flag from the DB); foreign -> :name:
  const r = m.rewriteForServer(`<a:KEDI:${A}> <:dans:${B}>`, { emojis, stickers });
  assert.equal(r.text, `<:kedi:${A}> :dans:`);
  assert.equal(r.dropped, 1);
  // Whole-message own sticker kept
  assert.equal(m.rewriteForServer(`<sticker:eski:${C}>`, { emojis, stickers }).text, `<sticker:selam:${C}>`);
  // Sticker inside text is never a sticker
  assert.equal(m.rewriteForServer(`hey <sticker:selam:${C}>`, { emojis, stickers }).text, "hey :selam:");
  // Foreign sticker
  assert.equal(m.rewriteForServer(`<sticker:yok:${B}>`, { emojis, stickers }).text, ":yok:");
  // Nothing known (before the migration)
  assert.equal(m.rewriteForServer(`<:kedi:${A}>`).text, ":kedi:");
  // Plain text untouched
  const plain = m.rewriteForServer("a < b and <@&x>", { emojis, stickers });
  assert.equal(plain.changed, false);
});

t("plainText for previews", () => {
  assert.equal(m.plainText(`hi <a:dans:${B}> <sticker:selam:${C}>`), "hi :dans: :selam:");
  assert.equal(m.plainText(null), "");
});

t("slot limits from the plus levels", () => {
  const levels = [
    { boosts: 2, emojiSlots: 100 },
    { boosts: 5, emojiSlots: 150 },
    { boosts: 10, emojiSlots: 250, stickers: true },
  ];
  assert.deepEqual(m.slotLimits({ levels, boostCount: 0 }), { level: 0, boostCount: 0, emojiSlots: 50, stickerSlots: 0, stickers: false });
  assert.equal(m.slotLimits({ levels, boostCount: 2 }).emojiSlots, 100);
  assert.equal(m.slotLimits({ levels, boostCount: 7 }).emojiSlots, 150);
  const top = m.slotLimits({ levels, boostCount: 12 });
  assert.equal(top.level, 3);
  assert.equal(top.emojiSlots, 250);
  assert.equal(top.stickers, true);
  assert.equal(top.stickerSlots, m.DEFAULT_STICKER_SLOTS);
  assert.equal(m.slotLimits({ levels: [{ boosts: 1, stickers: true, stickerSlots: 15 }], boostCount: 1 }).stickerSlots, 15);
  assert.equal(m.slotLimits({ levels: [], boostCount: 99 }).emojiSlots, 50);
  assert.equal(m.slotsFor("sticker", top), top.stickerSlots);
  assert.equal(m.slotsFor("emoji", top), 250);
  // The shipped Descall+ config promises 100 / 150 / 250 and stickers at level 3.
  const cfg = require("../plus/config").DEFAULTS;
  assert.deepEqual([1, 2, 3].map((lv) => m.slotLimits({ levels: cfg.levels, boostCount: cfg.levels[lv - 1].boosts }).emojiSlots), [100, 150, 250]);
  assert.deepEqual([1, 2, 3].map((lv) => m.slotLimits({ levels: cfg.levels, boostCount: cfg.levels[lv - 1].boosts }).stickers), [false, false, true]);
});

t("sniffImage by bytes", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48]);
  assert.equal(m.sniffImage(png).mime, "image/png");
  assert.equal(m.sniffImage(Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00", "latin1")).mime, "image/gif");
  assert.equal(m.sniffImage(Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 ", "latin1")).mime, "image/webp");
  assert.equal(m.sniffImage(Buffer.from("<svg xmlns='x'></svg>")), null);
  assert.equal(m.sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), null, "JPEG is refused");
  assert.equal(m.sniffImage(Buffer.alloc(3)), null);
});

t("looksAnimated", () => {
  const gce = [0x21, 0xf9, 0x04, 0, 0, 0, 0, 0];
  const gif1 = Buffer.concat([Buffer.from("GIF89a", "latin1"), Buffer.alloc(7), Buffer.from(gce)]);
  const gif2 = Buffer.concat([gif1, Buffer.from(gce)]);
  assert.equal(m.looksAnimated(gif1, "image/gif"), false);
  assert.equal(m.looksAnimated(gif2, "image/gif"), true);
  assert.equal(m.looksAnimated(Buffer.from("RIFFxxxxWEBPVP8XxxxxANIM", "latin1"), "image/webp"), true);
  assert.equal(m.looksAnimated(Buffer.from("RIFFxxxxWEBPVP8 xxxx", "latin1"), "image/webp"), false);
  assert.equal(m.looksAnimated(Buffer.from("\x89PNG\r\n\x1a\nxxxxacTLxxxxIDAT", "latin1"), "image/png"), true);
  assert.equal(m.looksAnimated(Buffer.from("\x89PNG\r\n\x1a\nxxxxIDATxxxx", "latin1"), "image/png"), false);
});

t("cleanDescription", () => {
  assert.equal(m.cleanDescription("  merhaba\n dünya "), "merhaba dünya");
  assert.equal(m.cleanDescription(""), null);
  assert.equal(m.cleanDescription("x".repeat(300)).length, 100);
});

console.log(`serverExpressions model selftest: ${n} groups passed`);
