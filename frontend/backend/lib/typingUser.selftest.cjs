"use strict";
// Run: node lib/typingUser.selftest.cjs
const assert = require("assert");
const { typingFromUser, safeAvatarUrl, cleanName } = require("./typingUser");

// Only plain https URLs pass.
assert.strictEqual(safeAvatarUrl("https://cdn.example.com/a/b.png?v=1"), "https://cdn.example.com/a/b.png?v=1");
for (const bad of [
  "http://cdn.example.com/a.png",
  "data:image/png;base64,AAAA",
  "javascript:alert(1)",
  "blob:https://x/1",
  "https://user:pw@cdn.example.com/a.png",
  "https://cdn.example.com/a b.png",
  'https://cdn.example.com/a".png',
  "/api/media/a.png",
  "https://" + "a".repeat(700),
  "",
  null,
  42,
]) {
  assert.strictEqual(safeAvatarUrl(bad), null, `refused: ${String(bad).slice(0, 40)}`);
}

// Names: trimmed, control / bidi characters dropped, capped.
assert.strictEqual(cleanName("  Ayşe  "), "Ayşe");
assert.strictEqual(cleanName("A‮yşe\u0007"), "Ayşe");
assert.strictEqual(cleanName("   "), null);
assert.strictEqual(Array.from(cleanName("x".repeat(200))).length, 64);

// Payload: id + username always, display name + avatar only when safe, nothing else.
const full = typingFromUser({
  id: "u1",
  username: "ayse",
  display_name: "Ayşe Demir",
  displayName: "Ayşe Demir",
  avatar_url: "https://cdn.example.com/u1.png",
  email: "a@example.com",
  is_admin: true,
  custom_status: "x",
});
assert.deepStrictEqual(full, { id: "u1", username: "ayse", displayName: "Ayşe Demir", avatarUrl: "https://cdn.example.com/u1.png" });

assert.deepStrictEqual(typingFromUser({ id: "u2", username: "mert" }), { id: "u2", username: "mert" });
assert.deepStrictEqual(
  typingFromUser({ id: "u3", username: "z", display_name: "z", avatar_url: "http://insecure/x.png" }),
  { id: "u3", username: "z" },
  "display name equal to the username and an http photo are left out"
);

console.log("typingUser selftest: ok");
