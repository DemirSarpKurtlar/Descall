// node src/lib/tempVoiceRooms.selftest.mjs
import assert from "node:assert/strict";
import {
  arrangeTempRooms, closingState, foldsFull, previewName, templateError, errorKeyFor,
  roomState, clampLimit, isRoomOwner, ownerMay, FADE_MS,
} from "./tempVoiceRooms.js";
import { TVR_EN } from "../i18n/locales/tvr.en.js";

let n = 0;
const check = (name, fn) => { fn(); n += 1; console.log("ok", name); };

const creator = { id: "c1", name: "Oda oluştur", type: "voice", tempCreator: { emptyMode: "30s", perms: { rename: true, hide: false } } };
const r2 = { id: "r2", name: "B", type: "voice", userLimit: 2, temp: { parentId: "C1", ownerId: "u1", locked: true, number: 2 } };
const r1 = { id: "r1", name: "A", type: "voice", temp: { parentId: "c1", ownerId: "u2", number: 1 } };
const orphan = { id: "r9", name: "Z", type: "voice", temp: { parentId: "gone", ownerId: "u3" } };
const text = { id: "t1", name: "genel", type: "text" };

check("rooms sit right under their creator, numbered, last flagged", () => {
  const out = arrangeTempRooms([text, r2, creator, orphan, r1]);
  assert.deepEqual(out.map((c) => c.id), ["t1", "c1", "r1", "r2", "r9"]);
  assert.equal(out[1].tvrRooms, 2);
  assert.equal(out[2].tvrNested, true);
  assert.equal(out[2].tvrLast, false);
  assert.equal(out[3].tvrLast, true);
  assert.equal(out[3].tvrEmptyMode, "30s");
  assert.equal(out[4].tvrNested, false);
});

check("room state, full + locked folds", () => {
  assert.deepEqual(roomState(r2, ["a", "b"]), { count: 2, limit: 2, full: true, locked: true, hidden: false });
  assert.equal(foldsFull(r2, ["a", "b"]), true);
  assert.equal(foldsFull(r2, ["a"]), false);
  assert.equal(foldsFull(r1, ["a"]), false);
});

check("closing: none with people, empty while waiting, closing in the last fade", () => {
  const since = Date.parse("2026-12-19T10:00:00Z");
  const room = { ...r1, temp: { ...r1.temp, emptySince: new Date(since).toISOString() } };
  assert.equal(closingState(room, ["a"], creator, since + 1), "none");
  assert.equal(closingState(room, [], creator, since + 1000), "empty");
  assert.equal(closingState(room, [], creator, since + 30_000 - FADE_MS + 10), "closing");
  assert.equal(closingState(room, [], { tempCreator: { emptyMode: "now" } }, since), "closing");
  assert.equal(closingState(r1, [], creator, since), "empty");
  assert.equal(closingState(text, [], creator, since), "none");
});

check("preview names follow Turkish genitive and drop empty game tags", () => {
  assert.equal(previewName("{ad}'in odası", { name: "Deniz" }), "Deniz'in odası");
  assert.equal(previewName("{ad}'in odası", { name: "Dave" }), "Dave'nin odası");
  assert.equal(previewName("{ad} · {oyun}", { name: "Ece" }), "Ece");
  assert.equal(previewName("{ad} · {oyun}", { name: "Ece", game: "Satranç" }), "Ece · Satranç");
  assert.equal(previewName("Oda {sayı}", { number: 3 }), "Oda 3");
  // Tags typed into a name or a game stay text (same rule as the server's renderName).
  assert.equal(previewName("{ad} · {oyun}", { name: "Ali {oyun}", game: "Minecraft" }), "Ali {oyun} · Minecraft");
  assert.equal(previewName("{ad} #{sayı}", { name: "Oda {sayı}", number: 4 }), "Oda {sayı} #4");
});

check("template errors", () => {
  assert.equal(templateError(""), "template_required");
  assert.equal(templateError("x".repeat(61)), "template_too_long");
  assert.equal(templateError("Oda"), "template_no_token");
  assert.equal(templateError("{ad} odası"), "");
});

check("limit clamp, owner and rights", () => {
  assert.equal(clampLimit(-1), 0);
  assert.equal(clampLimit(150), 99);
  assert.equal(clampLimit("7"), 7);
  assert.equal(isRoomOwner(r2, "U1"), true);
  assert.equal(isRoomOwner(r2, "u2"), false);
  assert.equal(ownerMay(creator, "rename"), true);
  assert.equal(ownerMay(creator, "hide"), false);
});

check("every error code maps to a real string", () => {
  for (const code of ["ROOMS_FULL", "ROOM_LOCKED", "TEMP_CREATOR", "NOT_ROOM_OWNER", "HIERARCHY", "not_ready", "INVITES_FULL", "bad_limit", "whatever"]) {
    const key = errorKeyFor(code).replace(/^tvr\.err\./, "");
    assert.ok(TVR_EN.err[key], `${code} -> ${key}`);
  }
  assert.equal(errorKeyFor("nope"), "tvr.err.generic");
});

console.log(`tempVoiceRooms selftest: ${n} checks passed`);
