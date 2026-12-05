// Yönetici bildirimleri (Dec 2026): pure model of the admin panel bell + the copy it reads.
// Run: node src/components/admin/notify/adminNotifyModel.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ADMIN_PUSH_TYPES,
  groupKinds,
  hhmmToMinutes,
  isAdminPushType,
  itemText,
  kindName,
  labelVars,
  markReadLocal,
  mergeIncoming,
  minutesToHHMM,
  normSeverity,
  prefsBody,
  prefsDraft,
  tabForNotification,
  unreadCount,
} from "./adminNotifyModel.js";
import { ADMN_TR } from "../../../i18n/locales/admn.tr.js";
import { ADMN_EN } from "../../../i18n/locales/admn.en.js";
import { ADMN_DE } from "../../../i18n/locales/admn.de.js";
import { ADMN_ES } from "../../../i18n/locales/admn.es.js";
import { ADMN_FR } from "../../../i18n/locales/admn.fr.js";
import { ADMN_PT_BR } from "../../../i18n/locales/admn.pt-BR.js";
import { ADMN_RU } from "../../../i18n/locales/admn.ru.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../../..");

/* ---- a tiny t() over the English catalog (enough for {x} and the plural used in withMore) ---- */
function lookup(cat, key) {
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), cat);
}
function makeT(cat) {
  return (key, vars = {}) => {
    const raw = lookup({ admn: cat }, key);
    if (typeof raw !== "string") return key;
    return raw
      .replace(/\{(\w+), plural,[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, (_, name) => String(vars[name]))
      .replace(/\{(\w+)\}/g, (_, name) => (vars[name] == null ? `{${name}}` : String(vars[name])));
  };
}
const t = makeT(ADMN_EN);

/* ---- notification taps ---- */
assert.equal(isAdminPushType("admin-notify"), true);
assert.equal(isAdminPushType("admin-nodes"), true);
assert.equal(isAdminPushType("dm"), false);
assert.equal(isAdminPushType("__proto__"), false);
assert.equal(tabForNotification({ type: "admin-notify", tab: "reports" }), "reports");
assert.equal(tabForNotification({ type: "admin-notify", tab: "../x" }), "overview", "a strange tab never navigates");
assert.equal(tabForNotification({ type: "admin-notify", deepLink: "/admin/panel?tab=errors" }), "errors");
assert.equal(tabForNotification({ type: "admin-nodes", tab: "reports" }), "nodes", "fixed pages win");
assert.equal(tabForNotification({ type: "admin-perf" }), "perf");
assert.equal(tabForNotification({ type: "admin-antibot" }), "suspicious");
assert.equal(tabForNotification({ type: "admin_notify", meta: { tab: "feedback" } }), "feedback");
assert.equal(tabForNotification({ type: "admin_notify" }), "overview");
assert.equal(tabForNotification({ type: "dm" }), null);
assert.equal(tabForNotification(null), null);
for (const [type, tab] of Object.entries(ADMIN_PUSH_TYPES)) {
  if (tab) assert.equal(tabForNotification({ type }), tab);
}

/* ---- inbox ---- */
const a = { id: "a", kind: "reportNew", severity: "warning", vars: { reason: "spam", target: "bob" }, more: 0, read: false };
const b = { id: "b", kind: "test", severity: "info", vars: {}, read: true };
let list = mergeIncoming([], b);
list = mergeIncoming(list, a);
assert.deepEqual(list.map((x) => x.id), ["a", "b"], "newest first");
list = mergeIncoming(list, { ...a, more: 2 });
assert.equal(list.length, 2, "no duplicates");
assert.equal(list[0].more, 2);
assert.equal(mergeIncoming(list, null), list);
assert.equal(mergeIncoming(Array.from({ length: 5 }, (_, i) => ({ id: `x${i}` })), { id: "new" }, 3).length, 3, "capped");
assert.equal(unreadCount(list), 1);
assert.equal(unreadCount(markReadLocal(list, ["a"])), 0);
assert.equal(unreadCount(markReadLocal(list)), 0, "null = all");
assert.equal(markReadLocal(list, ["zzz"])[0].read, false);

assert.equal(normSeverity("critical"), "critical");
assert.equal(normSeverity("nope"), "info");

// Label codes become words, other vars pass through.
assert.deepEqual(labelVars({ reason: "spam", target: "bob" }, t), { reason: ADMN_EN.label.reason.spam, target: "bob" });
assert.deepEqual(labelVars({ reason: "unknownCode" }, t), { reason: "unknownCode" }, "unknown code stays readable");
const text = itemText({ kind: "reportNew", vars: { reason: "spam", target: "bob" }, more: 3 }, t);
assert.ok(text.title && !text.title.startsWith("admn."), "title resolved");
assert.ok(text.body.includes(ADMN_EN.label.reason.spam), "body has the reason as a word");
assert.ok(text.body.includes("3"), "held-back count shown");
assert.deepEqual(itemText({ kind: "neverHeardOf" }, t), { title: "neverHeardOf", body: "" }, "unknown kind falls back");
assert.equal(kindName("test", t), ADMN_EN.kind.test.name);

/* ---- settings card ---- */
assert.equal(minutesToHHMM(0), "00:00");
assert.equal(minutesToHHMM(23 * 60 + 5), "23:05");
assert.equal(minutesToHHMM(1440), "");
assert.equal(hhmmToMinutes("07:30"), 450);
assert.equal(hhmmToMinutes("7:30"), 450);
assert.equal(hhmmToMinutes("24:00"), null);
assert.equal(hhmmToMinutes("bad"), null);

const view = {
  ready: true,
  global: { push: true, inApp: true, quietStart: null, quietEnd: null, tz: "Europe/Istanbul" },
  kinds: [
    { kind: "reportNew", section: "reports", tab: "reports", severity: "warning", push: true, inApp: true },
    { kind: "reportUrgent", section: "reports", tab: "reports", severity: "critical", push: true, inApp: true },
    { kind: "errorSpike", section: "errors", tab: "errors", severity: "warning", push: false, inApp: true },
  ],
};
const draft = prefsDraft(view);
assert.equal(draft.quietOn, false);
assert.equal(draft.quietStart, "23:00");
assert.equal(prefsBody(view, draft, "Europe/Berlin"), null, "nothing changed");
assert.equal(prefsBody(null, draft), null);

const d1 = { ...draft, kinds: { ...draft.kinds, errorSpike: { push: true, inApp: true } } };
assert.deepEqual(prefsBody(view, d1), { kinds: { errorSpike: { push: true } } });

const d2 = { ...draft, quietOn: true, quietStart: "22:30", quietEnd: "07:00" };
assert.deepEqual(prefsBody(view, d2, "Europe/Berlin"), { global: { quietStart: "22:30", quietEnd: "07:00", tz: "Europe/Berlin" } });
assert.deepEqual(prefsBody(view, { ...d2, quietEnd: "7h" }), { error: "BAD_TIME" });

const quietView = { ...view, global: { ...view.global, quietStart: 1380, quietEnd: 420 } };
const qd = prefsDraft(quietView);
assert.equal(qd.quietOn, true);
assert.equal(qd.quietStart, "23:00");
assert.equal(qd.quietEnd, "07:00");
assert.deepEqual(prefsBody(quietView, { ...qd, quietOn: false }), { global: { quietStart: null, quietEnd: null } });
assert.deepEqual(prefsBody(quietView, { ...qd, quietEnd: "06:00" }, "Europe/Berlin"), { global: { quietStart: "23:00", quietEnd: "06:00" } }, "tz only the first time");
assert.deepEqual(prefsBody(view, { ...draft, push: false }), { global: { push: false } });

const groups = groupKinds(view.kinds);
assert.deepEqual(groups.map((g) => [g.section, g.kinds.length]), [["reports", 2], ["errors", 1]]);

/* ---- copy: same keys and placeholders in every locale, no emoji ---- */
function flat(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") flat(v, key, out);
    else out[key] = String(v);
  }
  return out;
}
const placeholders = (s) => [...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort().join(",");
const en = flat(ADMN_EN);
const locales = { tr: ADMN_TR, de: ADMN_DE, es: ADMN_ES, fr: ADMN_FR, "pt-BR": ADMN_PT_BR, ru: ADMN_RU };
for (const [id, cat] of Object.entries(locales)) {
  const f = flat(cat);
  assert.deepEqual(Object.keys(f).sort(), Object.keys(en).sort(), `admn.${id} has the same keys as English`);
  for (const [k, v] of Object.entries(en)) {
    assert.equal(placeholders(f[k]), placeholders(v), `admn.${id} ${k}: placeholders`);
    assert.ok(f[k].trim(), `admn.${id} ${k}: not empty`);
  }
}
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
const files = [
  "components/admin/notify/AdminNotifyBell.jsx",
  "components/admin/notify/adminNotifyModel.js",
  "styles/admin-notify.css",
  ...["tr", "en", "de", "es", "fr", "pt-BR", "ru"].map((id) => `i18n/locales/admn.${id}.js`),
];
for (const f of files) assert.ok(!EMOJI.test(readFileSync(join(src, f), "utf8")), `${f}: no emoji`);

/* ---- the bell: Phosphor icons only through Icon.jsx, portaled, no autofocus ---- */
const bell = readFileSync(join(src, "components/admin/notify/AdminNotifyBell.jsx"), "utf8");
assert.ok(!/@phosphor-icons/.test(bell), "icons only through components/ui/Icon.jsx");
assert.match(bell, /from "\.\.\/\.\.\/ui\/Icon\.jsx"/);
assert.match(bell, /OverlayPortal/, "drawer is portaled above the admin shell");
assert.ok(!/autoFocus|\.focus\(\)\s*;?\s*\/\/\s*text/.test(bell), "never focuses a text field on its own");
assert.match(bell, /"admin:notify"/, "live socket event");
for (const k of [...bell.matchAll(/t\("(admn\.[^"]+)"/g)].map((m) => m[1])) {
  assert.notEqual(lookup({ admn: ADMN_EN }, k), undefined, `${k} exists`);
}
const css = readFileSync(join(src, "styles/admin-notify.css"), "utf8");
assert.match(css, /\.anf-scrim\s*\{[^}]*z-index:\s*100040/, "above the 99998 admin shell");
assert.match(css, /prefers-reduced-transparency/, "opaque fallback");

/* ---- wiring ---- */
const panel = readFileSync(join(src, "components/admin/AdminPanel.jsx"), "utf8");
assert.match(panel, /headExtra=\{<AdminNotifyBell/);
assert.match(panel, /requestTab/);
const shell = readFileSync(join(src, "components/admin/AdminShell.jsx"), "utf8");
assert.equal((shell.match(/headExtra/g) || []).length >= 3, true, "bell in the desktop side head and the phone top bar");
const app = readFileSync(join(src, "App.jsx"), "utf8");
assert.match(app, /isAdminPushType\(type\) \|\| type === "admin_notify"/, "a tapped admin notice opens the panel");

console.log("adminNotifyModel.selftest: ok");
