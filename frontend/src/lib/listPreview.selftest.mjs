import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localizeListPreview, pokePreviewToken, storyReactPreviewToken, STORY_REACT_PREVIEW } from "./listPreview.js";

const tr = (key) =>
  ({
    "📞 Call": "📞 Arama",
    "📷 Photo": "📷 Fotoğraf",
    "🎤 Voice message": "🎤 Sesli mesaj",
    "📎 Attachment": "📎 Ek dosya",
  })[key] || key;

assert.equal(localizeListPreview("📞 Call", tr), "📞 Arama");
assert.equal(localizeListPreview("📎 Attachment", tr), "📎 Ek dosya");
assert.equal(localizeListPreview("📷 Photo", tr), "📷 Fotoğraf");
assert.equal(localizeListPreview("🎤 Voice message", tr), "🎤 Sesli mesaj");
assert.equal(localizeListPreview("ada: 📞 Call", tr), "ada: 📞 Arama");
assert.equal(localizeListPreview("ada: 📎 Attachment", tr), "ada: 📎 Ek dosya");
assert.equal(localizeListPreview("📞 Arama", tr), "📞 Arama");
assert.equal(localizeListPreview("selam", tr), "selam");
assert.equal(localizeListPreview("Call me later", tr), "Call me later");
assert.equal(localizeListPreview("Attachment theory", tr), "Attachment theory");
assert.equal(localizeListPreview("", tr), "");
assert.equal(localizeListPreview(null, tr), "");

// DM serisi "Dürt": the server's direction token reads as words (dmsx.preview.*), never blank.
const trPoke = (key) => ({ "dmsx.preview.pokeIn": "Seni dürttü", "dmsx.preview.pokeOut": "Dürttün", "dmsx.preview.poke": "Dürt" })[key] || key;
assert.equal(localizeListPreview("Poked you", trPoke), "Seni dürttü");
assert.equal(localizeListPreview("You poked", trPoke), "Dürttün");
assert.equal(localizeListPreview("Poke", trPoke), "Dürt");
assert.equal(localizeListPreview("Poke me later", trPoke), "Poke me later");
assert.equal(pokePreviewToken({ mediaType: "poke", from: { id: "me" } }, "me"), "You poked");
assert.equal(pokePreviewToken({ mediaType: "poke", from: { id: "elif" } }, "me"), "Poked you");
assert.equal(pokePreviewToken({ mediaType: "poke" }), "Poke");
assert.equal(pokePreviewToken({ mediaType: "image" }, "me"), null);

const en = (key) => key;
assert.equal(localizeListPreview("📞 Call", en), "📞 Call");

// UI audit #96: previews show words, not markdown syntax.
assert.equal(
  localizeListPreview("**Önemli:** yarın sunucu bakımda, `22:00` itibarıyla 1 saat kapalı.", tr),
  "Önemli: yarın sunucu bakımda, 22:00 itibarıyla 1 saat kapalı.",
);
assert.equal(localizeListPreview("ada: **hey** `kod`", tr), "ada: hey kod");
assert.equal(localizeListPreview("bir\nikinci satır", tr), "bir ikinci satır");
assert.equal(localizeListPreview("2*3*4 = 24", tr), "2*3*4 = 24");
assert.equal(localizeListPreview("snake_case_name", tr), "snake_case_name");

const sidebar = readFileSync(new URL("../components/layout/ServerSidebar.jsx", import.meta.url), "utf8");
assert.match(sidebar, /localizeListPreview\(dm\.lastMessage/);
assert.match(sidebar, /localizeListPreview\(preview, t\)/);

// In-app stories: a reaction DM (no text) reads as a sentence, never an empty line.
{
  const react = { text: "", from: { id: "a" }, replyTo: { story: { id: "s1", ownerId: "b", kind: "photo", reaction: "fire" } } };
  assert.equal(storyReactPreviewToken(react, "b"), STORY_REACT_PREVIEW.in);
  assert.equal(storyReactPreviewToken(react, "a"), STORY_REACT_PREVIEW.out);
  assert.equal(storyReactPreviewToken({ ...react, text: "hey" }, "b"), null);
  assert.equal(storyReactPreviewToken({ text: "", replyTo: { story: { id: "s1", ownerId: "b" } } }, "b"), null);
  assert.equal(storyReactPreviewToken({ ...react, replyTo: JSON.stringify(react.replyTo) }, "b"), STORY_REACT_PREVIEW.in);
  const keyT = (k) => `<${k}>`;
  assert.equal(localizeListPreview(STORY_REACT_PREVIEW.in, keyT), "<sto.preview.reactIn>");
  assert.equal(localizeListPreview(`Ayse: ${STORY_REACT_PREVIEW.out}`, keyT), "Ayse: <sto.preview.reactOut>");
}

console.log("listPreview.selftest ok");
