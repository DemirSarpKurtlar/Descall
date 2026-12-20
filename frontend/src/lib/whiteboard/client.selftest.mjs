/**
 * Ortak beyaz tahta, client pure parts: share targets + chat payloads (share.js), the
 * view transform (render.js), the session store against a fake socket (session.js),
 * and the wiring rules of the UI (no rAF loop, strings in every locale, overlay lists).
 *   node src/lib/whiteboard/client.selftest.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../..");
const read = (rel) => fs.readFileSync(path.join(src, rel), "utf8");
let groups = 0;
const group = (name, fn) => Promise.resolve(fn()).then(() => { groups += 1; console.log(`  ok ${name}`); });

// share.js imports browser-only helpers; stub them through a loader-free path: the pure
// functions are tested on a copy that skips those imports.
const shareSrc = read("lib/whiteboard/share.js")
  .replace(/^import .*$/gm, "")
  .replace("export async function sendBoardToChat", "async function sendBoardToChat");
const shareMod = await import(`data:text/javascript;base64,${Buffer.from(shareSrc).toString("base64")}`);
const { shareTargets, messageFor, boardFileName, noteTextChannel } = shareMod;

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

await group("share targets: DM, group, server text channels with the last one first", () => {
  assert.deepEqual(shareTargets({ scope: { kind: "dm", peerId: "u2" }, peer: { label: "Ayşe" } }), [{ kind: "dm", id: "u2", label: "Ayşe", prefix: "@" }]);
  assert.deepEqual(shareTargets({ scope: { kind: "group", groupId: "g1" }, groupName: "Akşam ekibi" }), [{ kind: "group", id: "g1", label: "Akşam ekibi", prefix: "" }]);
  const store = memStore();
  const server = { channels: [
    { id: "c1", type: "text", name: "genel" },
    { id: "v1", type: "voice", name: "sohbet" },
    { id: "c2", type: "text", name: "oyun-plani" },
    { id: "c3", type: "announcement", name: "duyuru" },
    { id: "c4", type: "text", name: "salt-okunur" },
  ] };
  const scope = { kind: "server", serverId: "s1", channelId: "v1" };
  const canSend = (c) => c.id !== "c4";
  let list = shareTargets({ scope, server, canSend, store });
  assert.deepEqual(list.map((t) => t.id), ["c1", "c2", "c3"]);
  noteTextChannel("s1", "c2", store);
  list = shareTargets({ scope, server, canSend, store });
  assert.deepEqual(list.map((t) => t.id), ["c2", "c1", "c3"]);
  assert.equal(list[0].serverId, "s1");
  assert.equal(list[0].prefix, "#");
  assert.deepEqual(shareTargets({ scope: null }), []);
});

await group("chat payloads use the normal message events of each conversation", () => {
  const media = { url: "https://m/x.png", mediaType: "image", mimeType: "image/png", size: 10, originalName: "a.png" };
  const [e1, p1] = messageFor({ kind: "dm", id: "u2" }, media, "t1");
  assert.equal(e1, "dm:send");
  assert.equal(p1.toUserId, "u2");
  assert.equal(p1.mediaUrl, media.url);
  assert.equal(p1.mediaType, "image");
  assert.equal(p1.text, "");
  const [e2, p2] = messageFor({ kind: "group", id: "g1" }, media, "t2");
  assert.equal(e2, "group:message");
  assert.equal(p2.groupId, "g1");
  const [e3, p3] = messageFor({ kind: "channel", id: "c2", serverId: "s1" }, media, "t3");
  assert.equal(e3, "server:channel:message");
  assert.deepEqual([p3.serverId, p3.channelId, p3.content, p3.tempId], ["s1", "c2", "", "t3"]);
  assert.equal(messageFor({ kind: "nope" }, media, "t"), null);
  assert.match(boardFileName(new Date(2026, 11, 5, 9, 7)), /^descall-tahta-20261205-0907\.png$/);
});

await group("view transform fits the 16:10 frame and round-trips", async () => {
  const { fitView, toWorld, toScreen, zoomView, inkColor } = await import("./render.js");
  const v = fitView(1000, 700, { margin: 20, top: 40, left: 50 });
  assert.ok(v.scale > 0);
  const a = toScreen(v, 0, 0);
  const b = toScreen(v, 1600, 1000);
  assert.ok(a.x >= 70 - 1e-6 && a.y >= 60 - 1e-6 && b.x <= 980 + 1e-6 && b.y <= 680 + 1e-6);
  const w = toWorld(v, 400, 300);
  const s = toScreen(v, w.x, w.y);
  assert.ok(Math.abs(s.x - 400) < 1e-6 && Math.abs(s.y - 300) < 1e-6);
  const z = zoomView(v, v, 100, 500, 350);
  assert.ok(z.scale <= v.scale * 4 + 1e-9);
  assert.equal(inkColor("#FFFFFF", true), "#1B1D29");
  assert.equal(inkColor("#FFFFFF", false), "#FFFFFF");
});

await group("session store: optimistic ops, batching, remote apply, close", async () => {
  const S = await import("./session.js");
  const handlers = new Map();
  const emitted = [];
  const sock = {
    connected: true,
    on: (ev, fn) => handlers.set(ev, fn),
    off: (ev) => handlers.delete(ev),
    emit: (ev, payload, cb) => {
      emitted.push([ev, payload]);
      if (ev === "wb:state") cb?.({ ok: true, open: false });
      else if (ev === "wb:open") cb?.({ ok: true, created: true, meta: { key: "server:v1", startedBy: { id: "me", name: "Ben" }, viewers: ["me"] }, board: { seq: 0, items: [] }, hist: { u: 0, r: 0 } });
      else if (ev === "wb:ops") cb?.({ ok: true, z: Object.fromEntries(payload.ops.filter((o) => o.t === "begin").map((o, i) => [o.id, i + 1])), hist: { u: 1, r: 0 }, rejected: [] });
      else if (ev === "wb:leave") cb?.({ ok: true, closed: true });
    },
  };
  S.attachWhiteboardSocket(sock, "me");
  S.setWhiteboardScope({ kind: "server", serverId: "s1", channelId: "V1" });
  const snap0 = S.getWhiteboardSnapshot();
  assert.equal(snap0.key, "server:v1");
  await new Promise((r) => setTimeout(r, 0));
  const res = await S.openBoard();
  assert.equal(res.ok, true);
  assert.equal(S.getWhiteboardSnapshot().viewing, true);
  const id = S.newItemId();
  S.localOp({ t: "begin", id, tool: "pen", color: "#7C97FF", w: 4, pts: [10, 10, 0.5] });
  S.localOp({ t: "add", id, pts: [20, 20, 0.5] });
  S.localOp({ t: "add", id, pts: [30, 25, 0.5] });
  assert.equal(S.getWhiteboardSnapshot().board.items.get(id).pts.length, 9, "applied at once");
  S.localOp({ t: "end", id });
  await new Promise((r) => setTimeout(r, 10));
  const sentOps = emitted.filter(([ev]) => ev === "wb:ops").flatMap(([, p]) => p.ops);
  assert.equal(sentOps[0].t, "begin");
  assert.equal(sentOps[0].pts.length, 9, "adds merged into the begin");
  assert.equal(S.getWhiteboardSnapshot().hist.u, 1);
  // Someone else draws.
  handlers.get("wb:ops")({ key: "server:v1", by: "u2", ops: [{ t: "begin", item: { id: "rem-1abc", by: "u2", z: 2, tool: "rect", color: "#5BE08F", w: 4.5, pts: [0, 0, 50, 50] } }] });
  assert.ok(S.getWhiteboardSnapshot().board.items.has("rem-1abc"));
  // Other calls' events are ignored.
  handlers.get("wb:ops")({ key: "server:other", by: "u2", ops: [{ t: "remove", ids: ["rem-1abc"] }] });
  assert.ok(S.getWhiteboardSnapshot().board.items.has("rem-1abc"));
  handlers.get("wb:cursor")({ key: "server:v1", by: "u2", x: 100, y: 120 });
  assert.equal(S.getWhiteboardSnapshot().cursors.get("u2").x, 100);
  handlers.get("wb:closed")({ key: "server:v1", reason: "empty" });
  assert.equal(S.getWhiteboardSnapshot().viewing, false);
  assert.equal(S.getWhiteboardSnapshot().board.items.size, 0);
  S._resetWhiteboardForTests();
});

await group("UI rules: no animation loop, strings in every locale, overlay + frost lists", () => {
  const board = read("components/whiteboard/WhiteboardBoard.jsx");
  // requestAnimationFrame only from a change (effect / pointer move), never re-armed by itself.
  assert.ok(!/requestAnimationFrame\(\s*(draw|tick|loop)\b/.test(board));
  assert.ok(!/setInterval\(/.test(board + read("components/whiteboard/WhiteboardStage.jsx") + read("components/whiteboard/WhiteboardDock.jsx") + read("lib/whiteboard/session.js")));
  const en = read("i18n/locales/wb.en.js");
  const keys = [...en.matchAll(/^\s+"([^"]+)":/gm)].map((m) => m[1]);
  assert.ok(keys.length > 40);
  for (const loc of ["tr", "en", "de", "es", "fr", "pt-BR", "ru"]) {
    const f = read(`i18n/locales/wb.${loc}.js`);
    for (const k of keys) assert.ok(f.includes(`"${k}":`), `wb.${loc} misses ${k}`);
    assert.ok(read(`i18n/locales/${loc}.js`).includes("./wb."), `${loc}.js does not load wb`);
  }
  const used = new Set();
  for (const file of ["components/whiteboard/WhiteboardBoard.jsx", "components/whiteboard/WhiteboardStage.jsx", "components/whiteboard/WhiteboardDock.jsx", "components/whiteboard/WhiteboardShare.jsx"]) {
    for (const m of read(file).matchAll(/t\(\s*[`"]wb\.([A-Za-z]+)[`"]/g)) used.add(m[1]);
  }
  for (const k of used) assert.ok(keys.includes(k), `wb.${k} used but missing`);
  assert.ok(read("styles/overlay.css").includes(".wb-scrim"));
  assert.ok(read("styles/frost.css").includes(".wb-dialog") && read("styles/frost.css").includes(".wb-sheet"));
  // The dock button / stage boxes are eager; the board's own styles ship with its lazy chunk.
  assert.ok(read("styles.css").includes("./styles/whiteboard-dock.css"));
  assert.ok(!read("styles.css").includes("./styles/whiteboard.css"));
  assert.ok(read("components/whiteboard/WhiteboardStage.jsx").includes('import "../../styles/whiteboard.css";'));
  assert.ok(/preloadableLazy\(\(\) => import\("\.\/WhiteboardStage\.jsx"\)\)/.test(read("components/whiteboard/WhiteboardDock.jsx")));
  // No emoji in the copy.
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const loc of ["tr", "en", "de", "es", "fr", "pt-BR", "ru"]) assert.ok(!emoji.test(read(`i18n/locales/wb.${loc}.js`)));
});

console.log(`whiteboard client selftest: ${groups} groups passed`);
