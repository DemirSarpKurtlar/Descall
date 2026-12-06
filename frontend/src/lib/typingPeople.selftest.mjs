// Typing strip model (typing-avatars draft A): people, photo / name lookup, stack, label.
// Run: node src/lib/typingPeople.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatMessage } from "../i18n/message.js";
import { TYA_EN } from "../i18n/locales/tya.en.js";
import { TYA_TR } from "../i18n/locales/tya.tr.js";
import { TYA_DE } from "../i18n/locales/tya.de.js";
import { TYA_ES } from "../i18n/locales/tya.es.js";
import { TYA_FR } from "../i18n/locales/tya.fr.js";
import { TYA_PT_BR } from "../i18n/locales/tya.pt-BR.js";
import { TYA_RU } from "../i18n/locales/tya.ru.js";
import { serverMembersOf, serverNicknameOf, noteServerMembers } from "./serverMemberDirectory.js";
import {
  TYPING_STACK_MAX,
  safeTypingAvatar,
  typingLabelParts,
  typingLabelSpec,
  typingPeople,
  typingStack,
} from "./typingPeople.js";

const tFor = (catalog, tag) => (key, vars) => formatMessage(catalog[key.replace(/^tya\./, "")], vars, tag);
const tTr = tFor(TYA_TR, "tr");
const tEn = tFor(TYA_EN, "en");
const P = (...names) => names.map((name, i) => ({ id: `u${i}`, name, avatarUrl: null }));

// ── People: order, dedupe, photos, names ──
const typers = [
  { id: "a", username: "ayse", displayName: "Ayşe", avatarUrl: "https://cdn.example.com/a.png" },
  { id: "m", username: "mert" },
  { id: "z", username: "zeynep", avatarUrl: "http://insecure.example.com/z.png" },
  { id: "a", username: "ayse" },
  { id: "k", username: "kaan" },
  { username: "no-id" },
];
const people = typingPeople(typers, {
  sources: [
    [{ id: "x", from: { id: "m", username: "mert", displayName: "Mert Kaya", avatarUrl: "https://cdn.example.com/m-msg.png" } }],
    [{ id: "m", avatarUrl: "https://cdn.example.com/m-member.png" }],
    [{ userId: "z", username: "zeynep", avatar_url: "https://cdn.example.com/z-server.png", nickname: "Zey" }],
  ],
  override: (id) => (id === "k" ? "Kaan Bey" : null),
});
assert.deepEqual(
  people.map((p) => p.id),
  ["a", "m", "z", "k"],
  "arrival order, one entry per person, no id = skipped"
);
assert.equal(people[0].avatarUrl, "https://cdn.example.com/a.png", "the typer's own https photo wins");
assert.equal(people[0].name, "Ayşe");
assert.equal(people[1].avatarUrl, "https://cdn.example.com/m-msg.png", "then the first list that has one (recent message senders)");
assert.equal(people[1].name, "Mert Kaya", "a list's display name fills a bare username");
assert.equal(people[2].avatarUrl, "https://cdn.example.com/z-server.png", "an http photo on the wire is ignored, the server list fills it");
assert.equal(people[2].name, "Zey", "a server nickname names a typer without a display name");
assert.equal(people[3].avatarUrl, null, "no photo anywhere = initials circle");
assert.equal(people[3].name, "Kaan Bey", "the override (private / server nickname) wins");
assert.deepEqual(typingPeople([{ id: 7 }]), [{ id: "7", name: "?", avatarUrl: null }], "never an empty name");
assert.deepEqual(typingPeople(null), []);
assert.equal(
  typingPeople([{ id: "a", username: "ayse", displayName: "Ayşe" }], { override: () => { throw new Error("x"); } })[0].name,
  "Ayşe",
  "a throwing override falls back"
);

assert.equal(safeTypingAvatar("https://x.example.com/a.png"), "https://x.example.com/a.png");
for (const bad of ["http://x/a.png", "data:image/png;base64,AA", "javascript:x", "", null, 4]) {
  assert.equal(safeTypingAvatar(bad), "", `refused ${bad}`);
}

// ── Stack: max 3 photos, then "+N" ──
assert.equal(TYPING_STACK_MAX, 3);
assert.deepEqual(typingStack(P("A")), { shown: P("A"), extra: 0 });
assert.deepEqual(typingStack(P("A", "B", "C")).extra, 0);
const five = typingStack(P("A", "B", "C", "D", "E"));
assert.equal(five.shown.length, 3);
assert.equal(five.extra, 2);

// ── Label: keys and the four sentences of the draft ──
assert.equal(typingLabelSpec([]), null);
assert.equal(typingLabelSpec(P("A")).key, "tya.one");
assert.equal(typingLabelSpec(P("A", "B")).key, "tya.two");
assert.equal(typingLabelSpec(P("A", "B", "C")).key, "tya.three");
assert.deepEqual(typingLabelSpec(P("A", "B", "C", "D", "E")), { key: "tya.more", names: ["A", "B"], n: 3 });

assert.equal(typingLabelParts(tTr, P("Ayşe")).text, "Ayşe yazıyor");
assert.equal(typingLabelParts(tTr, P("Ayşe", "Mert")).text, "Ayşe ve Mert yazıyor");
assert.equal(typingLabelParts(tTr, P("Ayşe", "Mert", "Zeynep")).text, "Ayşe, Mert ve Zeynep yazıyor");
assert.equal(typingLabelParts(tTr, P("Ayşe", "Mert", "Zeynep", "Can", "Deniz")).text, "Ayşe, Mert ve 3 kişi daha yazıyor");
assert.equal(typingLabelParts(tEn, P("Ayşe", "Mert", "Zeynep", "Can")).text, "Ayşe, Mert and 2 others are typing");
assert.equal(typingLabelParts(tEn, P("A", "B", "C", "D")).text.includes("2 others"), true);

// Names come back as their own parts (bold), the rest as plain text.
const parts = typingLabelParts(tTr, P("Ayşe", "Mert", "Zeynep")).parts;
assert.deepEqual(parts, [
  { text: "Ayşe", name: true },
  { text: ", ", name: false },
  { text: "Mert", name: true },
  { text: " ve ", name: false },
  { text: "Zeynep", name: true },
  { text: " yazıyor", name: false },
]);
// A name that looks like a placeholder or carries the marker characters stays text.
const odd = typingLabelParts(tTr, P("{b}", "x\u00010\u0002y")).parts;
assert.equal(odd.filter((p) => p.name).map((p) => p.text).join("|"), "{b}|x\u00010\u0002y");

// Every locale: same keys, plural for "more", names in every sentence, no emoji.
const ALL = { en: TYA_EN, tr: TYA_TR, de: TYA_DE, es: TYA_ES, fr: TYA_FR, "pt-BR": TYA_PT_BR, ru: TYA_RU };
for (const [tag, cat] of Object.entries(ALL)) {
  assert.deepEqual(Object.keys(cat).sort(), Object.keys(TYA_EN).sort(), `${tag}: same keys`);
  const t = tFor(cat, tag);
  for (const n of [2, 3, 5, 21]) {
    const names = ["Ayşe", "Mert", ...Array.from({ length: n }, (_, i) => `P${i}`)];
    const { text } = typingLabelParts(t, names.map((name, i) => ({ id: String(i), name })));
    assert.ok(text.includes("Ayşe") && text.includes("Mert") && text.includes(String(n)), `${tag} more ${n}: ${text}`);
    assert.ok(!/[{}#]/.test(text), `${tag} more ${n}: fully formatted`);
  }
  for (const k of ["one", "two", "three"]) assert.ok(!/[{}]/.test(t(`tya.${k}`, { a: "A", b: "B", c: "C" })), `${tag}.${k}`);
  for (const v of Object.values(cat)) assert.ok(!/\p{Extended_Pictographic}/u.test(v), `${tag}: no emoji`);
}
assert.equal(tFor(TYA_RU, "ru")("tya.more", { a: "A", b: "B", n: 5 }), "A, B и ещё 5 человек печатают");
assert.equal(tFor(TYA_RU, "ru")("tya.more", { a: "A", b: "B", n: 3 }), "A, B и ещё 3 человека печатают");

// ── Server member directory ──
noteServerMembers("s1", [{ userId: "u1", username: "ayse", nickname: "Ayşo", avatarUrl: "https://cdn.example.com/1.png" }, null, {}]);
assert.equal(serverMembersOf("s1").length, 1);
assert.equal(serverNicknameOf("s1", "u1"), "Ayşo");
assert.equal(serverNicknameOf("s1", "nope"), "");
assert.deepEqual(serverMembersOf("missing"), []);
for (let i = 0; i < 20; i += 1) noteServerMembers(`x${i}`, []);
assert.deepEqual(serverMembersOf("s1"), [], "old lists are dropped (bounded memory)");

// ── Wiring ──
const panel = readFileSync(new URL("../components/layout/ChatPanel.jsx", import.meta.url), "utf8");
assert.match(panel, /typingPeople\(/, "ChatPanel builds the people list with the model");
assert.match(panel, /<TypingIndicator\s+people=/, "ChatPanel passes people to the strip");
const comp = readFileSync(new URL("../components/chat/TypingIndicator.jsx", import.meta.url), "utf8");
assert.match(comp, /typingLabelParts\(/);
assert.match(comp, /typingStack\(/);
assert.doesNotMatch(comp, /\p{Extended_Pictographic}/u, "no emoji in the component");
const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
assert.match(app, /\}, 3500\);[\s\S]*\}, 3500\);[\s\S]*\}, 3500\);/, "per-person 3.5 s auto-clear stays (DM, group, channel)");
const members = readFileSync(new URL("../components/servers/ServerMembersPanel.jsx", import.meta.url), "utf8");
assert.match(members, /noteServerMembers\(server\.id/, "the members panel feeds the directory");

// CSS: transform / opacity motion only, dots stop when idle, solid fallback.
const css = readFileSync(new URL("../styles/typing-strip.css", import.meta.url), "utf8");
for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)) {
  const props = [...m[2].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
  for (const p of props) assert.ok(["transform", "opacity"].includes(p), `@keyframes ${m[1]} animates only transform / opacity (found ${p})`);
}
assert.match(css, /prefers-reduced-motion/, "reduced motion = still");
assert.match(css, /html\.a11y-solid/, "reduce transparency = solid");
assert.match(css, /html\.app-idle[\s\S]*html\.app-backgrounded|html\.app-backgrounded[\s\S]*html\.app-idle/, "no dot animation at idle / in the background");

console.log("typingPeople selftest: ok");
