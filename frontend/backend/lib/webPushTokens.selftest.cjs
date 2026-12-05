"use strict";
// Chat tokens never reach a push raw (badge cards and stickers are rendered by the app only).
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder";
const assert = require("assert");
const { withTokenPreview } = require("./webPush");

const badge = withTokenPreview({ body: ":ds-badge-ekim29-12:", text: ":ds-badge-ekim29-12:", rawText: ":ds-badge-ekim29-12:", from: "deniz" });
assert.strictEqual(badge.body, "");
assert.strictEqual(badge.rawText, "");
assert.deepStrictEqual(badge.i18n.body, { key: "push.badgeCardPlain" });
assert.ok(!/:ds-/.test(badge.text));

const sticker = withTokenPreview({ body: ":ds-sticker-wave:" });
assert.deepStrictEqual(sticker.i18n.body, { key: "push.stickerPlain" });

const mixed = withTokenPreview({ body: "selam :ds-logo: nasilsin", text: "selam :ds-logo: nasilsin" });
assert.strictEqual(mixed.body, "selam nasilsin");
assert.strictEqual(mixed.i18n, undefined);

const plain = { body: "merhaba" };
assert.strictEqual(withTokenPreview(plain), plain, "plain text untouched");
// the global regex keeps no state between calls
assert.strictEqual(withTokenPreview({ body: ":ds-badge-yil1-3:" }).body, "");
assert.strictEqual(withTokenPreview({ body: ":ds-badge-yil1-3:" }).body, "");
console.log("webPush token preview selftest ok");
