// node src/lib/tempVoiceRooms.selftest.mjs
import assert from "node:assert/strict";
import {
  arrangeTempRooms, closingState, foldsFull, previewName, templateError, errorKeyFor,
  roomState, clampLimit, isRoomOwner, ownerMay, FADE_MS,
  joinWhenConnected, JOIN_RECONNECT_WAIT_MS, PENDING_JOIN_MS,
  TAG_ALIASES, TOKENS, splitTemplate, localTags, localDefaultTemplate, tagsFromCatalog, configFrom,
} from "./tempVoiceRooms.js";
import { createRequire } from "node:module";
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

{
  const require = createRequire(import.meta.url);
  const B = require("../../backend/lib/tempVoiceRooms/model.js");
  assert.deepEqual(TAG_ALIASES, B.TAG_ALIASES, "client tag aliases = server");
  assert.deepEqual([...TOKENS], [...B.TOKENS]);
  const ids = { tr: "TR", en: "EN", de: "DE", es: "ES", fr: "FR", "pt-BR": "PT_BR", ru: "RU" };
  for (const [lang, tags] of Object.entries(B.LOCALE_TAGS)) {
    const mod = await import(`../i18n/locales/tvr.${lang}.js`);
    const cat = mod[`TVR_${ids[lang]}`];
    assert.ok(cat?.tpl, `tvr.${lang}.js has tpl`);
    const t = (key) => key.split(".").slice(1).reduce((o, k) => (o == null ? o : o[k]), cat) ?? key;
    assert.equal(localDefaultTemplate(t), tags.template, `${lang} default template = server`);
    assert.deepEqual(localTags(t), [tags.name, tags.game, tags.number], `${lang} tags = server`);
    assert.equal(previewName(tags.template, { name: "Deniz" }), B.renderName(tags.template, { name: "Deniz" }), `${lang} preview = server`);
    assert.equal(previewName(`${tags.name} · ${tags.game}`, { name: "Ece" }), "Ece");
    assert.equal(templateError(tags.template), "");
    assert.equal(configFrom(null, { defaultTemplate: localDefaultTemplate(t) }).template, tags.template);
  }
  assert.equal(localDefaultTemplate((k) => k), "{ad}'in odası", "missing catalog = Turkish default");
  assert.equal(tagsFromCatalog("[name]'s room"), "{name}'s room");
  assert.deepEqual(splitTemplate("Raum von {name} #{nummer}").map((p) => p.tag), [false, true, false, true]);
  assert.equal(previewName("{ad} · {jeu}", { name: "Ali {spiel}", game: "{nummer}" }), "Ali {spiel} · {nummer}");
  n += 1;
  console.log("ok default room name and tags follow the app language (server parity)");
}

{
  // A socket drop right after the room opened: the join waits for the reconnect, then tries once.
  const fakeSocket = (connected) => {
    const h = {};
    return {
      connected,
      on: (e, f) => { (h[e] ||= new Set()).add(f); },
      off: (e, f) => { h[e]?.delete(f); },
      fire(e) { for (const f of [...(h[e] || [])]) f(); },
      count: (e) => (h[e] ? h[e].size : 0),
    };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const timers = [];
  const fakeTimers = { setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; } };

  assert.ok(JOIN_RECONNECT_WAIT_MS < PENDING_JOIN_MS, "the retry lands inside the room's wait");

  // Connected: one attempt, no listener left behind.
  let sock = fakeSocket(true);
  let tries = 0;
  let gaveUp = 0;
  joinWhenConnected(sock, () => { tries += 1; }, { onGiveUp: () => (gaveUp += 1), ...fakeTimers });
  await tick(); await tick();
  assert.equal(tries, 1); assert.equal(gaveUp, 0); assert.equal(sock.count("connect"), 0);

  // Down, back within the wait: joins on connect.
  sock = fakeSocket(false); tries = 0; gaveUp = 0; timers.length = 0;
  joinWhenConnected(sock, () => { tries += 1; return sock.connected ? true : false; }, { onGiveUp: () => (gaveUp += 1), ...fakeTimers });
  await tick(); await tick();
  assert.equal(tries, 0, "no attempt while the socket is down");
  assert.equal(sock.count("connect"), 1);
  assert.equal(timers[0].ms, JOIN_RECONNECT_WAIT_MS);
  sock.connected = true; sock.fire("connect");
  await tick(); await tick();
  assert.equal(tries, 1, "joined after the reconnect");
  assert.equal(gaveUp, 0); assert.equal(sock.count("connect"), 0);
  assert.equal(timers[0].fn, null, "wait timer cleared");

  // The hook said "socket down" on the first try (dropped between check and emit), then it comes back.
  sock = fakeSocket(true); tries = 0; gaveUp = 0; timers.length = 0;
  joinWhenConnected(sock, () => { tries += 1; return tries === 1 ? false : true; }, { onGiveUp: () => (gaveUp += 1), ...fakeTimers });
  await tick(); await tick(); await tick();
  // still connected when the listener is attached: retried at once
  assert.equal(tries, 2); assert.equal(gaveUp, 0);

  // Never comes back: a clear card (onGiveUp), listener removed, a late connect does nothing.
  sock = fakeSocket(false); tries = 0; gaveUp = 0; timers.length = 0;
  joinWhenConnected(sock, () => { tries += 1; return true; }, { onGiveUp: () => (gaveUp += 1), ...fakeTimers });
  await tick(); await tick();
  timers[0].fn();
  assert.equal(gaveUp, 1); assert.equal(sock.count("connect"), 0);
  sock.connected = true; sock.fire("connect"); await tick();
  assert.equal(tries, 0, "no late join after giving up");

  // Back, but the retry cannot start either: give up once.
  sock = fakeSocket(false); tries = 0; gaveUp = 0; timers.length = 0;
  joinWhenConnected(sock, () => { tries += 1; return false; }, { onGiveUp: () => (gaveUp += 1), ...fakeTimers });
  await tick(); await tick();
  sock.fire("connect"); await tick(); await tick();
  assert.equal(tries, 1); assert.equal(gaveUp, 1);

  // Cancelled (another join started / host unmounted): nothing runs later.
  sock = fakeSocket(false); tries = 0; gaveUp = 0; timers.length = 0;
  const cancel = joinWhenConnected(sock, () => { tries += 1; }, { onGiveUp: () => (gaveUp += 1), ...fakeTimers });
  await tick(); await tick();
  cancel();
  sock.connected = true; sock.fire("connect"); await tick();
  assert.equal(tries, 0); assert.equal(gaveUp, 0); assert.equal(sock.count("connect"), 0);

  // The voice hook answers false when the socket is down (it returned undefined: silent stop).
  const fs = await import("node:fs");
  const hook = fs.readFileSync(new URL("../hooks/useServerVoice.js", import.meta.url), "utf8");
  assert.match(hook, /if \(!socket\?\.connected\) return false;/);
  const host = fs.readFileSync(new URL("../components/servers/tempRooms/TempRoomHost.jsx", import.meta.url), "utf8");
  assert.match(host, /joinWhenConnected\(/);
  assert.match(host, /tvr\.toast\.retry/);
  n += 1;
  console.log("ok a join after a socket drop waits for the reconnect, else Tekrar dene");
}

console.log(`tempVoiceRooms selftest: ${n} checks passed`);
