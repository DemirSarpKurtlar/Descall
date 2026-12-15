"use strict";

process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test-service-role-key";

const assert = require("assert");
const { convKey, formatDmPreview } = require("./dmMessages");

assert.equal(convKey("b", "a"), "a::b");
assert.equal(convKey("a", "a"), "a::a");

assert.equal(formatDmPreview(null), null);
assert.equal(formatDmPreview({ text: "hello" }), "hello");
assert.equal(formatDmPreview({ text: "  hi  " }), "hi");
assert.equal(formatDmPreview({ text: "", mediaType: "image" }), "📷 Photo");
assert.equal(formatDmPreview({ text: "", mediaType: "voice" }), "🎤 Voice message");
assert.equal(formatDmPreview({ text: "__voice__:3.2" }), "🎤 Voice message");
assert.equal(formatDmPreview({ text: "", mediaUrl: "https://cdn/file.png" }), "📎 Attachment");
assert.equal(formatDmPreview({ text: "" }), null);
// DM serisi "Dürt": a direction-aware token the clients translate (dmsx.preview.*, watch.poke*).
assert.equal(formatDmPreview({ text: "", mediaType: "poke", from: { id: "a" } }, "a"), "You poked");
assert.equal(formatDmPreview({ text: "", mediaType: "poke", from: { id: "a" } }, "b"), "Poked you");
assert.equal(formatDmPreview({ text: "", media_type: "poke", from: "b" }, "b"), "You poked");
assert.equal(formatDmPreview({ text: "", mediaType: "poke" }), "Poke");

console.log("dmMessages.unit.test.js: ok");

// Story reaction DM (no text): owner reads "Reacted to your story", sender "You reacted to a story".
{
  const react = { text: "", from: "a", replyTo: { story: { id: "s1", ownerId: "b", kind: "photo", reaction: "heart" } } };
  assert.equal(formatDmPreview(react, "b"), "Reacted to your story");
  assert.equal(formatDmPreview(react, "a"), "You reacted to a story");
  assert.equal(formatDmPreview({ ...react, reply_to: JSON.stringify(react.replyTo), replyTo: undefined }, "b"), "Reacted to your story");
  assert.equal(formatDmPreview({ ...react, text: "nice" }, "b"), "nice");
  assert.equal(formatDmPreview({ text: "", replyTo: { story: { id: "s1", ownerId: "b" } } }, "b"), null);
}
