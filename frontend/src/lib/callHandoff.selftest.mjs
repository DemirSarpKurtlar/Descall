// node src/lib/callHandoff.selftest.mjs — Aramayı devret pure rules + away store + copy.
import assert from "node:assert/strict";
import {
  HANDOFF_ASK_MS, HANDOFF_FADE_MS, HANDOFF_LINK_MS, awayFromDone, capFirst, defaultPick, devVars, deviceClass,
  deviceIcon, deviceKindOf, deviceLive, deviceSub, deviceTitle, doneRole, endedToast, formatClock, kindVars,
  outReducer, selfDevice,
} from "./callHandoff.js";
import {
  clearHandoffAway, getHandoffState, hangupHandoffCall, pullHandoffCall, registerHandoffActions,
  resetHandoffStore, setHandoffAway, setHandoffMoving,
} from "./callHandoffStore.js";
import { CHD_TR } from "../i18n/locales/chd.tr.js";
import { CHD_EN } from "../i18n/locales/chd.en.js";
import { CHD_DE } from "../i18n/locales/chd.de.js";
import { CHD_ES } from "../i18n/locales/chd.es.js";
import { CHD_FR } from "../i18n/locales/chd.fr.js";
import { CHD_PT_BR } from "../i18n/locales/chd.pt-BR.js";
import { CHD_RU } from "../i18n/locales/chd.ru.js";
import { readFileSync } from "node:fs";
import { incomingFromPush, HANDOFF_PUSH_ACTIONS } from "./callHandoff.js";
import { notificationTapAction } from "./callTap.js";

const makeT = (cat) => (key, vars = {}) => {
  const path = key.replace(/^chd\./, "").split(".");
  let v = cat;
  for (const p of path) v = v?.[p];
  if (typeof v !== "string") return key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : `{${k}}`));
};
const tr = makeT(CHD_TR);
const en = makeT(CHD_EN);

const iphone = { id: "s1", kind: "phone", os: "iphone", client: "descall", lastActiveAt: Date.now() };
const chrome = { id: "s2", kind: "browser", os: "windows", client: "chrome", lastActiveAt: Date.now() - 3 * 60_000 };
const ipadSleep = { id: "push:abc", kind: "phone", os: "iphone", client: "descall", sleeping: true };
const desk = { id: "s3", kind: "desktop", os: "windows", client: "descall" };

// constants follow the draft (30 s ask, 0.4 s fade)
assert.equal(HANDOFF_ASK_MS, 30_000);
assert.equal(HANDOFF_FADE_MS, 400);
assert.ok(HANDOFF_LINK_MS >= 10_000);

// device words
assert.equal(deviceClass(iphone), "iphone");
assert.equal(deviceClass(chrome), "computer");
assert.equal(deviceKindOf(iphone), "phone");
assert.equal(deviceKindOf({ os: "ipad" }), "tablet");
assert.equal(deviceIcon(chrome), "browser");
assert.equal(deviceIcon(desk), "desktop");
assert.equal(deviceTitle(tr, iphone, "Deniz"), "Deniz'in iPhone'u");
assert.equal(deviceTitle(en, iphone, "Deniz"), "Deniz's iPhone");
assert.equal(deviceTitle(tr, chrome), "Chrome · Windows");
assert.equal(deviceTitle(tr, desk), "Descall Masaüstü");
assert.equal(deviceTitle(tr, { os: "ipad", client: "descall" }), "iPad");
assert.equal(deviceSub(tr, iphone), "Uygulama açık · şimdi");
assert.equal(deviceSub(tr, chrome, { relative: () => "3 dk önce" }), "descall.com · 3 dk önce");
assert.equal(deviceSub(tr, ipadSleep), "Uykuda · bildirimle uyandırılır");
assert.equal(deviceLive(iphone), true);
assert.equal(deviceLive(chrome), false);
assert.equal(deviceLive(ipadSleep), false);
assert.equal(defaultPick([chrome, ipadSleep, iphone]), "s1");
assert.equal(defaultPick([ipadSleep]), "push:abc");
assert.equal(defaultPick([]), null);

// draft sentences, case forms through the variants
const v = { ...devVars(tr, iphone), ...kindVars(tr, iphone, "target"), ...kindVars(tr, desk, "here") };
assert.equal(capFirst(tr("chd.moving.title", v)), "iPhone'a geçiliyor");
assert.equal(capFirst(tr("chd.moving.bodyLinked", v)), "Telefonun sesi bağlandı. Bilgisayarın mikrofonu kapandı, sesi 0,4 sn içinde kısılıp kapanacak.");
assert.equal(tr("chd.moving.tagLinked", v).toLocaleUpperCase("tr-TR"), "TELEFON BAĞLI");
assert.equal(tr("chd.moving.tagLeaving", v).toLocaleUpperCase("tr-TR"), "BİLGİSAYAR AYRILIYOR");
assert.equal(capFirst(tr("chd.pop.note", v)), "Telefon bağlanınca bu bilgisayar aramadan çıkar. Ekran paylaşımın durur, kamera telefonda kapalı başlar.");
assert.equal(capFirst(tr("chd.ask.from", kindVars(tr, desk, "from"))), "Bilgisayardan aktarılıyor");
assert.equal(capFirst(tr("chd.received", kindVars(tr, desk, "from"))), "Bilgisayardan alındı");
assert.equal(tr("chd.away.title", { ...v, name: "Elif" }), "Elif ile araman iPhone'unda sürüyor");
assert.equal(tr("chd.away.sub", { ...v, time: "12:31" }), "12:31 · bu bilgisayar dinlemiyor, mikrofonu kapalı");
assert.equal(capFirst(tr("chd.panel.away", v)), "iPhone'da aramada");
assert.equal(tr("chd.panel.movingSub", { ...v, name: "Elif" }), "Elif ile arama · iPhone'a");
assert.equal(tr("chd.pop.sub", { name: "Elif" }), "Elif kesinti duymaz, süre kaldığı yerden devam eder.");
assert.equal(capFirst("bilgisayara geçiliyor", "tr"), "Bilgisayara geçiliyor");
assert.equal(capFirst("istanbul", "tr"), "İstanbul");
assert.equal(capFirst("iPhone'da", "tr"), "iPhone'da");

// clock
assert.equal(formatClock(724_000), "12:04");
assert.equal(formatClock(3_725_000), "1:02:05");
assert.equal(formatClock(-5), "0:00");

// holder state
let s = outReducer(null, { type: "start", hid: "h1", device: iphone });
assert.equal(s.phase, "asking");
assert.equal(outReducer(s, { type: "accepted", hid: "other" }), s, "foreign hid ignored");
s = outReducer(s, { type: "accepted", hid: "h1" });
assert.equal(s.phase, "moving");
assert.equal(outReducer(s, { type: "done", hid: "h1" }).phase, "linked");
assert.equal(outReducer(s, { type: "ended", hid: "h1" }), null);
assert.equal(outReducer(s, { type: "reset" }), null);
assert.equal(endedToast("declined"), "chd.toast.declined");
assert.equal(endedToast("timeout"), "chd.toast.timeout");
assert.equal(endedToast("link_timeout"), "chd.toast.failed");

// done roles
assert.equal(doneRole({ targetSocketId: "a", mySocketId: "a", holdingPeerId: "p", peerId: "p" }), "adopt");
assert.equal(doneRole({ targetSocketId: "a", mySocketId: "b", holdingPeerId: "p", peerId: "p" }), "release");
assert.equal(doneRole({ targetSocketId: "a", mySocketId: "b", holdingPeerId: null, peerId: "p" }), "away");
assert.equal(doneRole({ targetSocketId: "a", mySocketId: "b", holdingPeerId: "q", peerId: "p" }), "away");
const away = awayFromDone({ peerId: "p", peer: { id: "p", username: "elif" }, device: iphone, connectedAt: 10 }, 1000);
assert.equal(away.peerId, "p");
assert.equal(away.connectedAt, 10);
assert.equal(awayFromDone({}), null);
assert.equal(awayFromDone({ peerId: "p", connectedAt: 9e15 }, 1000).connectedAt, 1000, "future clamp");

// self device
assert.equal(selfDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130", desktopShell: true }).kind, "desktop");
assert.equal(selfDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", nativeIos: true }).os, "iphone");
assert.equal(selfDevice({ userAgent: "Mozilla/5.0 (Macintosh)", nativeIos: true, phoneLayout: false }).os, "ipad");
assert.equal(selfDevice({ userAgent: "Mozilla/5.0 (Linux; Android 14)", nativeAndroid: true }).kind, "phone");

// store: away / moving / actions
resetHandoffStore();
let pulled = null;
let hung = null;
registerHandoffActions({ pull: async (a) => { pulled = a.peerId; return false; }, hangup: (a) => { hung = a.peerId; } });
setHandoffAway(away);
assert.equal(getHandoffState().away.peerId, "p");
assert.equal(pullHandoffCall(), true);
assert.equal(getHandoffState().away.pulling, true);
assert.equal(pullHandoffCall(), false, "one pull at a time");
await new Promise((r) => setTimeout(r, 0));
assert.equal(pulled, "p");
assert.equal(getHandoffState().away.pulling, false, "failed pull re-enables the button");
assert.equal(hangupHandoffCall(), true);
assert.equal(hung, "p");
clearHandoffAway("other");
assert.ok(getHandoffState().away, "other peer leaves it");
clearHandoffAway("p");
assert.equal(getHandoffState().away, null);
setHandoffMoving({ peerId: "p", device: iphone });
assert.equal(getHandoffState().moving.peerId, "p");
resetHandoffStore();

// copy: same keys and placeholders in every locale, no emoji
const flat = (o, p = "") => Object.entries(o).flatMap(([k, val]) => (typeof val === "object" ? flat(val, `${p}${k}.`) : [[`${p}${k}`, val]]));
const enMap = new Map(flat(CHD_EN));
const CASE = /(?:Nom|Gen|Dat|Acc|Loc|Abl|Ins|Poss)$/;
for (const [id, cat] of Object.entries({ tr: CHD_TR, de: CHD_DE, es: CHD_ES, fr: CHD_FR, "pt-BR": CHD_PT_BR, ru: CHD_RU })) {
  const map = new Map(flat(cat));
  assert.deepEqual([...map.keys()].sort(), [...enMap.keys()].sort(), `${id} keys`);
  for (const [k, val] of map) {
    const want = new Set([...(enMap.get(k).match(/\{(\w+)\}/g) || [])].map((x) => x.slice(1, -1)));
    for (const ph of (val.match(/\{(\w+)\}/g) || []).map((x) => x.slice(1, -1))) {
      assert.ok(want.has(ph) || (CASE.test(ph) && want.has(ph.replace(CASE, ""))), `${id} ${k} {${ph}}`);
    }
    assert.ok(!/\p{Extended_Pictographic}/u.test(val), `${id} ${k} has no emoji`);
  }
}

// the components only use Phosphor icons through Icon.jsx and render overlays through a portal
const ui = readFileSync(new URL("../components/calls/handoff/CallHandoff.jsx", import.meta.url), "utf8");
assert.ok(!/@phosphor-icons|lucide/.test(ui), "icons through Icon.jsx");
assert.ok(ui.includes("OverlayPortal"), "overlays portal into body");
const css = readFileSync(new URL("../styles/call-handoff.css", import.meta.url), "utf8");
for (const needle of ["html.a11y-solid", "prefers-reduced-transparency", "prefers-reduced-motion", "html.reduce-motion", 'data-theme="light"']) {
  assert.ok(css.includes(needle), `css covers ${needle}`);
}
assert.ok(!/animation:[^;]*infinite/.test(css), "no infinite animation at rest");
// Lock-screen notice -> ask / take / decline (push data from backend/lib/iosAlertPush.js).
{
  const now = 1_000_000;
  const data = { type: "call-handoff", hid: "hAbCdEf1234", ticket: "t.x.y", peerId: "u-bob", peerName: "Bob", connectedAt: now - 60_000, callType: "voice", fromKind: "desktop" };
  const ask = incomingFromPush(data, { now });
  assert.equal(ask.act, "ask");
  assert.equal(ask.peer.id, "u-bob");
  assert.equal(ask.from.kind, "desktop");
  assert.equal(incomingFromPush({ ...data, action: HANDOFF_PUSH_ACTIONS.take }, { now }).act, "take");
  assert.equal(incomingFromPush({ ...data, action: HANDOFF_PUSH_ACTIONS.decline }, { now }).act, "decline");
  assert.equal(incomingFromPush({ ...data, type: "dm" }, { now }), null, "other pushes ignored");
  assert.equal(incomingFromPush({ ...data, ticket: "" }, { now }), null, "no ticket, no ask");
  assert.equal(incomingFromPush({ ...data, peerId: "../x" }, { now }), null, "peer id checked");
  assert.equal(incomingFromPush(data, { now, shownAt: now - 31_000 }), null, "older than the 30 s ask");
  assert.equal(incomingFromPush({ ...data, fromKind: "toaster" }, { now }).from.kind, "desktop");
  assert.equal(incomingFromPush({ ...data, connectedAt: now + 5000 }, { now }).connectedAt, now, "no future start");
  assert.equal(notificationTapAction({ actionId: "chd_take", data, ios: true }), "chd_take", "callTap keeps the take id");
  assert.equal(notificationTapAction({ actionId: "chd_decline", data, ios: true }), "chd_decline");
}
const hookSrc = readFileSync(new URL("../hooks/useCallHandoff.js", import.meta.url), "utf8");
assert.ok(hookSrc.includes("incomingFromPush") && hookSrc.includes("descall:notification-click"), "the hook reads the lock-screen notice");
const overlaySrc = readFileSync(new URL("../components/CallOverlay.jsx", import.meta.url), "utf8");
for (const cls of [".chd-received", ".chd-ask", ".chd-pop", ".chd-sheet"]) {
  assert.ok(/const CALL_INERT_KEEP = "[^"]*"/.exec(overlaySrc)[0].includes(cls), `the full-screen call keeps ${cls} live`);
}
console.log("callHandoff selftest: ok");
