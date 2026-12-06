// Channel create forwards every option the forms collect (Dec 2026 audit: "Özel kanal" was
// silently public, a voice user limit was saved as none and NSFW was dropped).
// Run: node frontend/src/api/createChannelBody.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const api = readFileSync(join(here, "servers.js"), "utf8");
const create = api.slice(api.indexOf("export function createChannel("), api.indexOf("export function updateChannel("));
assert.match(create, /private: isPrivate/, "createChannel reads private");
assert.match(create, /\.\.\.\(isPrivate \? \{ private: true \} : \{\}\)/, "private reaches the body");
assert.match(create, /userLimit: Number\(userLimit\)/, "userLimit reaches the body");
assert.match(create, /nsfw: Boolean\(nsfw\)/, "nsfw reaches the body");

const app = readFileSync(join(here, "../App.jsx"), "utf8");
const handler = app.slice(app.indexOf("const handleCreateChannel = async"), app.indexOf("const handleCreateChannel = async") + 1200);
assert.match(handler, /nsfw,/, "App reads nsfw");
assert.match(handler, /\.\.\.\(nsfw \? \{ nsfw: true \} : \{\}\)/, "App forwards nsfw");
assert.match(handler, /private: true/, "App forwards private");
assert.match(handler, /userLimit: Number\(userLimit\)/, "App forwards userLimit");
console.log("createChannelBody selftest ok");
