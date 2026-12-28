// node src/components/admin/reviewMessage.selftest.mjs
// Admin mesaj inceleme (28 Dec 2026): a reviewed message shows what it really is (never raw call
// JSON, never a bare "File" for a poke / GIF / video), lists sort by message count, and a ready
// reason is a real reason the server accepts, with nothing picked in advance.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  DM_SORTS, GROUP_SORTS, REASON_PRESETS, fileExt, openReportsFor, reviewCall, reviewContent, safeMediaUrl, serverOpenReports, sortConversations,
} from "./reviewMessageModel.js";
import { DESCALL_STICKERS } from "../../lib/descallStickers.js";

const require = createRequire(import.meta.url);
const { reviewMessageFields } = require("../../../backend/lib/adminInsights.js");
const { buildDmCallSummary } = require("../../../backend/lib/callSummary.js");
const { checkViewRequest } = require("../../../backend/lib/serverReview.js");
const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// ---- calls: the exact text the server stores
const call = JSON.stringify(buildDmCallSummary({ status: "completed", callType: "video", callerId: "a56d2fcd-0000-4000-8000-000000000001", durationSeconds: 2711, startedAt: "2026-12-28T16:43:22.216Z", endedAt: "2026-12-28T17:28:33.107Z" }, "ayse"));
const c = reviewContent({ kind: "text", text: call });
assert.equal(c.type, "call");
assert.equal(c.summary.callType, "video");
assert.equal(c.summary.durationSeconds, 2711);
assert.equal(c.text, "", "no raw JSON next to the card");
assert.equal(reviewContent({ messageType: "call_summary", system: true, text: call }).type, "call", "group call rows too");
// Words cannot hide behind a call card.
for (const bad of [{ note: "a threat" }, { callType: "a threat" }, { endedAt: "a threat" }, { status: "a threat" }, { initiatorId: "a threat here" }, { participantCount: "a threat" }, { hangout: { x: "a threat" } }]) {
  const text = JSON.stringify({ ...JSON.parse(call), ...bad });
  assert.equal(reviewCall(text), null);
  assert.deepEqual(reviewContent({ text }), { type: "text", text }, `shown as written: ${JSON.stringify(bad)}`);
}

// ---- media: the payload of the server running today (kind "file", text blanked) and of this version
const U = "https://api.example.com/api/media/f/files/1-a.pdf?e=1&s=x";
const today = (mediaType, mediaUrl, extra = {}) => ({ kind: "file", text: "", mediaType, mediaUrl, isVoice: false, ...extra });
assert.equal(reviewContent(today("poke", null)).type, "poke", "a poke was the bare \"Dosya\" of the report");
assert.equal(reviewContent(today("gif", "https://media.giphy.com/x.gif")).type, "gif");
assert.equal(reviewContent(today("video", "https://x.example/v.mp4")).type, "video");
assert.equal(reviewContent(today("audio", "https://x.example/v.m4a")).type, "voice");
assert.deepEqual(reviewContent({ kind: "voice", isVoice: true, mediaType: "voice", mediaUrl: U, text: "" }), { type: "voice", text: "", url: U, gone: false, seconds: 0 });
assert.equal(reviewContent({ isVoice: true, mediaType: "voice", mediaUrl: U, voiceSeconds: 7 }).seconds, 7);
const file = reviewContent({ mediaType: "document", mediaUrl: U, fileName: "Ödev.docx", fileSize: 2048, text: "bak" });
assert.deepEqual([file.type, file.name, file.ext, file.size, file.text], ["file", "Ödev.docx", "DOCX", 2048, "bak"]);
assert.equal(reviewContent(today("document", U)).ext, "PDF", "without a name: the stored file's type");
assert.equal(reviewContent({ mediaType: "image", mediaUrl: null, text: "cap" }).gone, true, "a removed photo says so");
assert.equal(reviewContent({ mediaType: "video", mediaUrl: "javascript:alert(1)" }).gone, true);
assert.equal(safeMediaUrl("javascript:alert(1)"), "");
assert.equal(fileExt("", "https://x/y"), "");

// ---- the rest
assert.equal(reviewContent({ mediaType: "birthday_card" }).type, "birthday");
assert.deepEqual(reviewContent({ mediaType: "poll_v2", text: "\u{1F4CA} Poll: a / b" }), { type: "poll", text: "Poll: a / b" });
const token = "__game__:xox:0b0e7a52-6c1c-4d0e-9d55-0123456789ab";
assert.equal(reviewContent({ mediaType: "chat_game", text: token }).game, "xox");
assert.equal(reviewContent({ text: token }).type, "text", "a typed token is only text");
assert.equal(reviewContent({ mediaType: "brand_new", text: "x" }).text, "x", "an unknown type keeps its text");
assert.equal(reviewContent({ text: DESCALL_STICKERS[0].token }).type, "sticker");
assert.deepEqual(reviewContent({ system: true, text: JSON.stringify({ actorId: "1", actorName: "ali", targetId: "2", targetName: "can" }) }), { type: "member", removed: true, actor: "ali", target: "can", text: "" });
assert.equal(reviewContent({ system: true, text: "help" }).text, "help");
assert.equal(reviewContent({ text: "", story: { event: null, reaction: "x" } }).label, "storyReact");
assert.equal(reviewContent({ text: "güzel", story: { event: null, reaction: null } }).label, "storyReply");
assert.equal(reviewContent({ text: "  " }).type, "noText");
assert.equal(reviewContent({ text: "helele" }).type, "text");
// Server row -> client, end to end.
const v = { ...reviewMessageFields({ content: "__voice__:12", media_type: "voice", media_url: "x" }), mediaType: "voice", mediaUrl: U };
assert.equal(reviewContent(v).seconds, 12);
assert.equal(reviewContent({ ...reviewMessageFields({ content: "", reply_to: { story: { id: "s", reaction: "x" } } }) }).type, "story");

// ---- sorts
const list = [
  { key: "a", messageCount: 11, memberCount: 9, lastAt: "2026-12-28T17:00:00Z" },
  { key: "b", messageCount: 260, memberCount: 2, lastAt: "2026-12-28T12:00:00Z" },
  { key: "c", messageCount: 11, memberCount: 3, lastAt: "2026-12-28T18:00:00Z" },
  { key: "d", messageCount: 0, memberCount: 3, lastAt: null },
];
const order = (s) => sortConversations(list, s).map((x) => x.key).join("");
assert.equal(order("recent"), "cabd");
assert.equal(order("messages"), "bcad");
assert.equal(order("members"), "acdb");
assert.equal(order("oldest"), "dbac");
assert.equal(order("drop table"), "cabd");
assert.equal(list[0].key, "a", "the loaded list is not mutated");
assert.ok(!DM_SORTS.includes("members") && GROUP_SORTS.includes("members"));

// ---- open report offered as a reason
const R = (id, targetId, reporterId, extra = {}) => ({ id, targetId, reporterId, targetUsername: `u${targetId}`, status: "open", createdAt: `2026-12-0${id}T00:00:00Z`, contextType: "dm", ...extra });
const reports = [R(1, "x", "y"), R(2, "x", "q"), R(3, "q", "x"), R(4, "y", "x", { status: "dismissed" }), R(5, "q", "w", { contextType: "group", contextId: "g1" })];
assert.deepEqual(openReportsFor(reports, { userIds: ["x", "y"] }).map((r) => r.id), [1, 2], "between the two first, then about one of them");
assert.deepEqual(openReportsFor(reports, { userIds: ["z"] }), []);
assert.deepEqual(openReportsFor(reports, { userIds: ["w"], groupId: "g1" }).map((r) => r.id), [5]);
assert.deepEqual(serverOpenReports([{ id: "1", status: "open", reason: "spam", target: { username: "can" } }, { id: "2", status: "dismissed", target: { username: "ali" } }]).map((r) => r.targetUsername), ["can"]);

// ---- copy: seven languages, same keys, every ready reason passes the server's own gate
const LOCALES = { tr: "TR", en: "EN", de: "DE", es: "ES", fr: "FR", "pt-BR": "PT_BR", ru: "RU" };
const ui = ["./ReviewMessageContent.jsx", "./ReviewReasonChips.jsx", "./AdminDmInbox.jsx"].map(rd).join("\n");
const used = new Set([...ui.matchAll(/t\("arvw\.(\w+)"/g)].map((m) => m[1]));
for (const s of GROUP_SORTS) used.add(`sort_${s}`);
for (const k of ["storyReact", "storyReactAny", "storyReply", "storyMention", "storyAnswer", "storyVoice", "gif", "image", "video", "file"]) used.add(k);
let keys = null;
for (const [loc, suf] of Object.entries(LOCALES)) {
  const cat = (await import(new URL(`../../i18n/locales/arvw.${loc}.js`, import.meta.url).href))[`ARVW_${suf}`];
  keys ||= Object.keys(cat).sort();
  assert.deepEqual(Object.keys(cat).sort(), keys, `arvw.${loc}.js keys`);
  for (const k of used) assert.ok(cat[k], `${loc}: arvw.${k}`);
  for (const [purpose, ids] of Object.entries(REASON_PRESETS)) {
    for (const id of ids) {
      assert.ok(cat[`r_${id}`], `${loc}: ${id}`);
      const gate = checkViewRequest({ purpose, reason: cat[`r_${id}_x`] });
      assert.equal(gate.ok, true, `${loc}: ${id} passes the server gate`);
      assert.equal(gate.reason, cat[`r_${id}_x`], `${loc}: ${id} is logged whole`);
    }
  }
  assert.ok(cat.openReportReason.includes("{id}") && cat.openReportReason.includes("{target}"));
  assert.match(rd(`../../i18n/locales/${loc}.js`), new RegExp(`"?arvw"?: ARVW_${suf},`), `${loc}.js registers arvw`);
}

// ---- wiring: the gate stays, nothing is picked in advance, one content component for DM + group
const dm = rd("./AdminDmInbox.jsx");
const srv = rd("./AdminServerReview.jsx");
for (const [name, src] of [["dm", dm], ["server", srv]]) {
  assert.match(src, /const \[reason, setReason\] = useState\(""\)/, `${name}: the reason starts empty`);
  assert.match(src, /disabled=\{!ok \|\| busy\}/, `${name}: no view without purpose + reason`);
  assert.match(src, /<ReviewReasonChips options=\{options\} reason=\{reason\} onPick=\{setReason\}/, name);
}
assert.match(dm, /<ReviewMessageContent message=\{m\} \/>/);
const routes = rd("../../../backend/routes/admin.js");
assert.ok(!/const kind = m\.isVoice/.test(routes), "the routes no longer guess the kind on their own");
console.log("reviewMessage.selftest: ok");
