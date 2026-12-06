/**
 * node frontend/src/lib/serverEmojis.selftest.mjs
 * Server emoji / sticker tokens: parsing, scoping to the conversation's server, the
 * registry and parity with backend/lib/serverExpressions/model.js.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as se from "./serverEmojis.js";

const require = createRequire(import.meta.url);
const backend = require("../../backend/lib/serverExpressions/model.js");

const A = "11111111-2222-4333-8444-555555555555";
const B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const C = "99999999-8888-4777-8666-555555555555";
const S1 = "srv-1";
const S2 = "srv-2";
let n = 0;
const t = (name, fn) => { fn(); n += 1; };

t("parity with the backend model", () => {
  assert.equal(se.EMOJI_TOKEN_SRC, backend.EMOJI_TOKEN_SRC);
  assert.equal(se.STICKER_TOKEN_SRC, backend.STICKER_TOKEN_SRC);
  const vectors = [
    `selam <:kedi:${A}> <a:dans:${B.toUpperCase()}> <:k:${A}>`,
    `<sticker:selam:${C}>`,
    ` <sticker:selam:${C}>  `,
    `bak <sticker:selam:${C}> <:kedi:${A}>`,
    "a < b <@&x> <:no space:x>",
    "",
  ];
  for (const v of vectors) {
    assert.deepEqual(se.parseEmojiTokens(v), backend.parseEmojiTokens(v), v);
    assert.deepEqual(se.stickerOfText(v), backend.stickerOfText(v), v);
    assert.equal(se.plainExpressionText(v), backend.plainText(v), v);
  }
  for (const name of ["kedi", "k", "Kedi_2", "kötü", "a".repeat(32), "a".repeat(33)]) {
    assert.equal(se.isValidExpressionName(name), backend.isValidName(name), name);
  }
  const e = { id: A, name: "kedi", animated: true };
  assert.equal(se.emojiToken(e), backend.emojiToken(e));
  assert.equal(se.stickerToken({ id: C, name: "selam" }), backend.stickerToken({ id: C, name: "selam" }));
});

t("registry and server scope", () => {
  se.__resetServerExpressions();
  assert.equal(se.isServerExpressionsLoaded(S1, "emoji"), false);
  se.registerServerExpressions(S1, "emoji", [
    { id: A, serverId: S1, name: "kedi", url: "https://x/a.webp", animated: false },
    { id: "bad" },
  ]);
  se.registerServerExpressions(S2, "emoji", [{ id: B, serverId: S2, name: "dans", url: "https://x/b.webp", animated: true }]);
  se.registerServerExpressions(S1, "sticker", [{ id: C, serverId: S1, name: "selam", url: "https://x/c.webp" }]);
  assert.equal(se.isServerExpressionsLoaded(S1, "emoji"), true);
  assert.equal(se.resolveServerEmoji(A, S1).name, "kedi");
  assert.equal(se.resolveServerEmoji(A.toUpperCase(), S1).name, "kedi");
  assert.equal(se.resolveServerEmoji(A, S2), null, "another server's emoji does not resolve");
  assert.equal(se.resolveServerEmoji(A, null), null, "DM / group: never");
  assert.equal(se.expressionsOfServer(S1).length, 1);
  assert.equal(se.resolveServerSticker(C, S1).name, "selam");
  // Re-registering a server replaces its list only.
  se.registerServerExpressions(S1, "emoji", []);
  assert.equal(se.resolveServerEmoji(A, S1), null);
  assert.equal(se.resolveServerEmoji(B, S2).name, "dans");
});

t("live updates", () => {
  se.__resetServerExpressions();
  let calls = 0;
  const off = se.subscribeServerExpressions(() => { calls += 1; });
  assert.equal(se.applyServerExpressionUpdate({ serverId: S1, kind: "emoji", action: "create", item: { id: A, serverId: S1, name: "kedi", url: "https://x/a.webp" } }), true);
  assert.equal(se.resolveServerEmoji(A, S1).name, "kedi");
  se.applyServerExpressionUpdate({ serverId: S1, kind: "emoji", action: "update", item: { id: A, serverId: S1, name: "kedicik", url: "https://x/a.webp" } });
  assert.equal(se.resolveServerEmoji(A, S1).name, "kedicik");
  assert.equal(se.applyServerExpressionUpdate({ serverId: S2, kind: "emoji", action: "delete", id: A }), false, "a delete for another server is ignored");
  assert.equal(se.applyServerExpressionUpdate({ serverId: S2, kind: "emoji", action: "create", item: { id: B, serverId: S1, name: "x_", url: "u" } }), false, "item of another server refused");
  assert.equal(se.applyServerExpressionUpdate({ serverId: S1, kind: "emoji", action: "delete", id: A }), true);
  assert.equal(se.resolveServerEmoji(A, S1), null);
  assert.ok(calls >= 3);
  off();
});

t("splitServerEmoji and stickers", () => {
  se.__resetServerExpressions();
  se.registerServerExpressions(S1, "emoji", [{ id: A, serverId: S1, name: "kedi", url: "https://x/a.webp" }]);
  se.registerServerExpressions(S1, "sticker", [{ id: C, serverId: S1, name: "selam", url: "https://x/c.webp" }]);
  const parts = se.splitServerEmoji(`hey <:kedi:${A}>! <a:dans:${B}> son`, S1);
  assert.deepEqual(parts.map((p) => (p.emoji ? `[${p.emoji.name}]` : p.text)), ["hey ", "[kedi]", "! :dans: son"]);
  assert.deepEqual(se.splitServerEmoji(`<:kedi:${A}>`, null).map((p) => p.text), [":kedi:"], "DM draws text");
  assert.deepEqual(se.splitServerEmoji(`bak <sticker:selam:${C}>`, S1).map((p) => p.text), ["bak :selam:"]);
  assert.deepEqual(se.splitServerEmoji("plain", S1), [{ text: "plain" }]);
  assert.equal(se.serverStickerOf(`<sticker:selam:${C}>`, S1).sticker.url, "https://x/c.webp");
  assert.deepEqual(se.serverStickerOf(`<sticker:eski:${B}>`, S1), { sticker: null, name: "eski" });
  assert.equal(se.serverStickerOf(`<sticker:selam:${C}>`, null).sticker, null);
  assert.equal(se.serverStickerOf("selam", S1), null);
});

t("Descall+ elsewhere: known, then remote image route", () => {
  se.__resetServerExpressions();
  se.registerServerExpressions(S2, "emoji", [{ id: A, serverId: S2, name: "kedi", url: "https://x/a.webp" }]);
  // No image base yet: an unknown token stays text.
  assert.equal(se.resolveEmojiAnywhere(B, null, { name: "dans", animated: true }), null);
  assert.equal(se.resolveEmojiAnywhere(A, S1).url, "https://x/a.webp", "a loaded emoji of another server draws");
  se.setServerExpressionImageBase("https://api.example/");
  const remote = se.resolveEmojiAnywhere(B, null, { name: "dans", animated: true });
  assert.equal(remote.url, `https://api.example/api/servers/expressions/emoji/${B}/image`);
  assert.equal(remote.remote, true);
  assert.equal(remote.animated, true);
  const parts = se.splitServerEmoji(`<:kedi:${A}> <a:dans:${B}>`, null, se.resolveEmojiAnywhere);
  assert.deepEqual(parts.filter((p) => p.emoji).map((p) => p.emoji.name), ["kedi", "dans"], "DMs draw tokens the server kept");
  const st = se.serverStickerOf(`<sticker:selam:${C}>`, null, se.resolveStickerAnywhere);
  assert.equal(st.sticker.url, `https://api.example/api/servers/expressions/sticker/${C}/image`);
  assert.equal(st.name, "selam");
  assert.equal(se.allLoadedExpressions("emoji").length, 1);
  se.__resetServerExpressions();
  assert.equal(se.remoteExpressionUrl("emoji", A), null, "reset clears the base");
});

t("MessageContent and MessageList are wired", () => {
  const dir = fileURLToPath(new URL("../components/chat/", import.meta.url));
  const content = readFileSync(`${dir}MessageContent.jsx`, "utf8");
  assert.match(content, /splitServerEmoji/);
  assert.match(content, /emojiServerId/);
  const list = readFileSync(`${dir}MessageList.jsx`, "utf8");
  assert.match(list, /serverStickerOf/);
  assert.match(list, /useServerExpressions/);
});

console.log(`serverEmojis selftest: ${n} groups passed`);
