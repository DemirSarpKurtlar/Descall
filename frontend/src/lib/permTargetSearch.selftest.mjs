// node src/lib/permTargetSearch.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { searchPermTargets } from "./permTargetSearch.js";

const here = dirname(fileURLToPath(import.meta.url));
const roles = [{ id: "r1", name: "Moderatör" }, { id: "r2", name: "Ekip" }, { id: "r3", name: "İçerik Üreticisi" }];
const members = [
  { userId: "u1", username: "pump4dd1ct", displayName: "PumP4dd1ct" },
  { userId: "u2", username: "serhat", displayName: "Serhat Yayla" },
  { userId: "u3", username: "mevlut", displayName: "Mevlüt Ökmen" },
  { userId: "u4", username: "ilker34", displayName: "İlker Işık", nickname: "Kaptan" },
  { userId: "u5", username: "ayse", displayName: "Ayşe Demir" },
  { userId: "u6", username: "discordfan", displayName: "DISCORD Fan" },
];
const nameOf = (m) => m.nickname || m.displayName || m.username;
const s = (query, extra = {}) => searchPermTargets({ roles, members, query, nameOf, ...extra });

assert.equal(s("").roles.length, 3);
assert.equal(s("").members.length, 6);
assert.deepEqual(s("ilker").members.map((m) => m.userId), ["u4"], "İlker by plain i");
assert.deepEqual(s("isik").members.map((m) => m.userId), ["u4"], "Işık without Turkish letters");
assert.deepEqual(s("kaptan").members.map((m) => m.userId), ["u4"], "nickname");
assert.deepEqual(s("@ilker34").members.map((m) => m.userId), ["u4"], "@username");
assert.deepEqual(s("discord").members.map((m) => m.userId), ["u6"], "DISCORD (tr lowercase made it dıscord)");
assert.deepEqual(s("mevlut ok").members.map((m) => m.userId), ["u3"], "first and last name typed together");
assert.deepEqual(s("okmen").members.map((m) => m.userId), ["u3"], "word start inside the name");
assert.deepEqual(s("mod").roles.map((r) => r.id), ["r1"], "roles searched too");
assert.deepEqual(s("icerik").roles.map((r) => r.id), ["r3"], "İçerik by icerik");
// Prefix beats middle: "ser" -> Serhat before anything that only contains "ser".
assert.equal(s("e").members[0] !== undefined, true);
assert.deepEqual(s("ser").members.map((m) => m.userId)[0], "u2");
// Big server: capped rows + a count of the rest.
const many = Array.from({ length: 1400 }, (_, i) => ({ userId: `m${i}`, username: `uye${i}`, displayName: `Üye ${i}` }));
const big = searchPermTargets({ roles: [], members: many, query: "uye", nameOf, limit: 50 });
assert.equal(big.members.length, 50);
assert.equal(big.moreMembers, 1350);
const t0 = Date.now();
for (let i = 0; i < 20; i += 1) searchPermTargets({ roles, members: many, query: "üye 13", nameOf });
assert.ok(Date.now() - t0 < 1500, "1400 members filter fast enough per keystroke");

// The desktop modal and the iPhone page both use it (no more toLocaleLowerCase("tr") / slice(0, 40)).
const modal = readFileSync(join(here, "../components/servers/ChannelPermissionsModal.jsx"), "utf8");
assert.match(modal, /searchPermTargets\(/, "desktop modal searches");
assert.equal(/addableMembers\.slice\(0, 40\)/.test(modal), false, "no silent 40-member cut");
console.log("permTargetSearch.selftest ok");
