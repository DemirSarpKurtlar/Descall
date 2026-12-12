/**
 * Yönetici bildirimleri (Dec 2026): pure helpers for the admin panel bell
 * (AdminNotifyBell.jsx) and the notification tap in App.jsx. The server decides who
 * gets what (backend/lib/adminNotify); this file only renders and edits.
 * Tested by adminNotifyModel.selftest.mjs.
 */

/** Variables whose value is a fixed code with its own line under admn.label.<name>.<code>. */
export const LABEL_VARS = Object.freeze(["reason", "node", "token", "rule", "state", "db", "server", "site", "part"]);
export const SEVERITIES = Object.freeze(["info", "warning", "critical"]);
export const INBOX_CAP = 100;

/** Push types the server sends to admins and the panel page each one opens. */
export const ADMIN_PUSH_TYPES = Object.freeze({
  "admin-notify": null, // the payload carries its own tab
  "admin-nodes": "nodes",
  "admin-perf": "perf",
  "admin-antibot": "suspicious",
  "admin-antibot-watch": "suspicious",
});

const TAB_RE = /^[A-Za-z0-9]{2,40}$/;

export function isAdminPushType(type) {
  return Object.prototype.hasOwnProperty.call(ADMIN_PUSH_TYPES, String(type || ""));
}

/**
 * Panel page for a tapped notification (iOS / web push data, an in-app list entry), or null.
 * A deep link "/admin/panel?tab=<id>" works too.
 */
export function tabForNotification(data = {}) {
  const type = String(data?.type || "");
  if (type === "admin_notify") return TAB_RE.test(String(data?.meta?.tab || "")) ? data.meta.tab : "overview";
  if (!isAdminPushType(type)) return null;
  const fixed = ADMIN_PUSH_TYPES[type];
  if (fixed) return fixed;
  const tab = String(data?.tab || "");
  if (TAB_RE.test(tab)) return tab;
  try {
    const q = new URL(String(data?.deepLink || ""), "https://descall.com").searchParams.get("tab");
    if (q && TAB_RE.test(q)) return q;
  } catch {
    /* no link */
  }
  return "overview";
}

function translate(t, key, vars, fallback) {
  const s = t(key, vars);
  return typeof s === "string" && s !== key ? s : fallback;
}

/** Vars with every label code replaced by its line in the UI language. */
export function labelVars(vars = {}, t) {
  const out = {};
  for (const [name, value] of Object.entries(vars || {})) {
    if (LABEL_VARS.includes(name) && typeof value === "string") out[name] = translate(t, `admn.label.${name}.${value}`, undefined, value);
    else out[name] = value;
  }
  return out;
}

/** Title and body of one inbox item in the UI language ("+N more" when events were held back). */
export function itemText(item = {}, t) {
  const kind = String(item.kind || "");
  const vars = labelVars(item.vars, t);
  const title = translate(t, `admn.kind.${kind}.title`, vars, kind);
  let body = translate(t, `admn.kind.${kind}.body`, vars, "");
  const more = Number(item.more) || 0;
  if (more > 0) body = translate(t, "admn.withMore", { text: body, count: more }, `${body} (+${more})`);
  return { title, body };
}

export function kindName(kind, t) {
  return translate(t, `admn.kind.${kind}.name`, undefined, String(kind || ""));
}

export function normSeverity(s) {
  return SEVERITIES.includes(s) ? s : "info";
}

/** A live admin:notify item into the list (newest first, no duplicates, capped). */
export function mergeIncoming(list, item, cap = INBOX_CAP) {
  if (!item || !item.id) return list || [];
  const rest = (list || []).filter((x) => x.id !== item.id);
  return [{ ...item, read: Boolean(item.read) }, ...rest].slice(0, cap);
}

export function unreadCount(list) {
  return (list || []).reduce((n, x) => n + (x && !x.read ? 1 : 0), 0);
}

/** Mark ids (or everything with null) read locally. */
export function markReadLocal(list, ids = null) {
  const want = Array.isArray(ids) ? new Set(ids.map(String)) : null;
  return (list || []).map((x) => (!x.read && (!want || want.has(String(x.id))) ? { ...x, read: true } : x));
}

/* ---------------- settings card ---------------- */

export function minutesToHHMM(m) {
  if (!Number.isInteger(m) || m < 0 || m > 1439) return "";
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function hhmmToMinutes(s) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Editable copy of GET /notify/prefs. */
export function prefsDraft(view) {
  const g = view?.global || {};
  const quietOn = Number.isInteger(g.quietStart) && Number.isInteger(g.quietEnd) && g.quietStart !== g.quietEnd;
  return {
    push: g.push !== false,
    inApp: g.inApp !== false,
    quietOn,
    quietStart: quietOn ? minutesToHHMM(g.quietStart) : "23:00",
    quietEnd: quietOn ? minutesToHHMM(g.quietEnd) : "08:00",
    tz: g.tz || "Europe/Istanbul",
    kinds: Object.fromEntries((view?.kinds || []).map((k) => [k.kind, { push: Boolean(k.push), inApp: k.inApp !== false }])),
  };
}

/**
 * PUT /notify/prefs body for what changed between the server view and the draft, or null.
 * The browser's time zone goes with the quiet hours the first time they are set.
 */
export function prefsBody(view, draft, browserTz = null) {
  if (!view || !draft) return null;
  const base = prefsDraft(view);
  const body = {};
  const kinds = {};
  for (const [kind, d] of Object.entries(draft.kinds || {})) {
    const b = base.kinds[kind];
    if (!b) continue;
    const ch = {};
    if (d.push !== b.push) ch.push = d.push;
    if (d.inApp !== b.inApp) ch.inApp = d.inApp;
    if (Object.keys(ch).length) kinds[kind] = ch;
  }
  if (Object.keys(kinds).length) body.kinds = kinds;
  const g = {};
  if (draft.push !== base.push) g.push = draft.push;
  if (draft.inApp !== base.inApp) g.inApp = draft.inApp;
  const quietChanged =
    draft.quietOn !== base.quietOn || (draft.quietOn && (draft.quietStart !== base.quietStart || draft.quietEnd !== base.quietEnd));
  if (quietChanged) {
    if (draft.quietOn) {
      const s = hhmmToMinutes(draft.quietStart);
      const e = hhmmToMinutes(draft.quietEnd);
      if (s == null || e == null) return { error: "BAD_TIME" };
      g.quietStart = draft.quietStart;
      g.quietEnd = draft.quietEnd;
      if (!base.quietOn && browserTz) g.tz = browserTz;
    } else {
      g.quietStart = null;
      g.quietEnd = null;
    }
  }
  if (Object.keys(g).length) body.global = g;
  return Object.keys(body).length ? body : null;
}

/** Kinds of the settings card grouped by panel section, in the server's order. */
export function groupKinds(kinds = []) {
  const groups = [];
  const at = new Map();
  for (const k of kinds) {
    const key = k.section || "overview";
    if (!at.has(key)) {
      at.set(key, groups.length);
      groups.push({ section: key, tab: k.tab, kinds: [] });
    }
    groups[at.get(key)].kinds.push(k);
  }
  return groups;
}
