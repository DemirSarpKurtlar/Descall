/**
 * "Yeni neler var" for the Tauri desktop app (4.6.0, owner pick draft B "Solda sürüm listesi",
 * docs/design/whats-new/). Pure rules only: no React, no storage access, so the selftest runs
 * them in node.
 *
 * Every release ships one user-facing notes file, src/whatsNew/notes/<X.Y.Z>.json (Turkish +
 * English; other locales read the English). The notes are bundled with the app, so a new
 * version carries the notes of every older version too: after an update the dialog shows the
 * new version first and then every version the user skipped, newest first, each on its own page.
 */

/** localStorage: the newest version whose notes the user has seen (or that was installed fresh). */
export const WN_SEEN_KEY = "descall:tauri-whats-new-seen";
/** The older all-shell key (components/UpdateNotes.jsx). Read once so 4.5.x users still get the 4.6.0 notes. */
export const WN_LEGACY_SEEN_KEY = "descall:last-seen-version";
/** Settings > Desktop app opens the dialog with this event ({ detail: { version } }). */
export const WN_OPEN_EVENT = "descall:open-desktop-whats-new";

export const WN_KINDS = Object.freeze(["new", "better", "fix"]);
/** Icons a note may use. Must match the map in components/whatsNew/whatsNewIcons.jsx. */
export const WN_ICONS = Object.freeze([
  "AppWindow",
  "ArrowsOut",
  "ChatCircleDots",
  "CheckCircle",
  "Circle",
  "Gear",
  "HandTap",
  "Heart",
  "Lock",
  "PaintBrush",
  "Palette",
  "Play",
  "Plus",
  "Rocket",
  "Screencast",
  "Scribble",
  "ShareNetwork",
  "ShieldCheck",
  "SidebarSimple",
  "Sparkle",
  "Stack",
  "Sticker",
  "Storefront",
  "TextAa",
  "Wallet",
]);

const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/** "4.6.0" -> [4, 6, 0]; anything else (prefix, suffix, two parts) -> null. */
export function parseVersion(v) {
  const m = VERSION_RE.exec(String(v ?? "").trim().replace(/^v/i, ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Compares two X.Y.Z versions; an unreadable one sorts below every readable one. */
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return (pa ? 1 : 0) - (pb ? 1 : 0);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * A note with `supersededBy: "X.Y.Z"` (a version that shipped only to Descall Dev, then the same
 * features under a new number, e.g. 4.7.0 -> 5.0.0) is hidden once the app is at X.Y.Z or later,
 * so a 4.6.1 -> 5.0.0 user never sees the same changes twice (once as "skipped" 4.7.0).
 */
export function visibleAt(notes, current) {
  return sortNotes(notes).filter((n) => !(n.supersededBy && parseVersion(current) && compareVersions(current, n.supersededBy) >= 0));
}

/** Newest first; drops files whose version cannot be read. */
export function sortNotes(notes) {
  return (Array.isArray(notes) ? notes : [])
    .filter((n) => n && parseVersion(n.version))
    .slice()
    .sort((a, b) => compareVersions(b.version, a.version));
}

function checkLang(where, lang, errors) {
  if (!lang || typeof lang !== "object") {
    errors.push(`${where}: missing`);
    return;
  }
  for (const f of ["title", "summary"]) {
    if (typeof lang[f] !== "string" || !lang[f].trim()) errors.push(`${where}.${f}: empty`);
    else if (lang[f].length > (f === "title" ? 48 : 160)) errors.push(`${where}.${f}: too long (${lang[f].length})`);
  }
  if (!Array.isArray(lang.items) || lang.items.length < 1 || lang.items.length > 8) {
    errors.push(`${where}.items: 1 to 8 items`);
    return;
  }
  lang.items.forEach((it, i) => {
    const w = `${where}.items[${i}]`;
    if (!WN_KINDS.includes(it?.kind)) errors.push(`${w}.kind: one of ${WN_KINDS.join(", ")}`);
    if (!WN_ICONS.includes(it?.icon)) errors.push(`${w}.icon: "${it?.icon}" is not in WN_ICONS`);
    if (typeof it?.title !== "string" || !it.title.trim()) errors.push(`${w}.title: empty`);
    else if (it.title.length > 48) errors.push(`${w}.title: too long (${it.title.length})`);
    if (typeof it?.text !== "string" || !it.text.trim()) errors.push(`${w}.text: empty`);
    else if (it.text.length > 160) errors.push(`${w}.text: too long (${it.text.length})`);
    if (/https?:\/\/|<[a-z/]/i.test(`${it?.title} ${it?.text}`)) errors.push(`${w}: no links or markup`);
  });
}

/** Problems with one notes file (empty array = fine). `file` is the file's version from its name. */
export function validateNote(note, file) {
  const errors = [];
  const where = file || note?.version || "note";
  if (!note || typeof note !== "object") return [`${where}: not an object`];
  if (!parseVersion(note.version)) errors.push(`${where}.version: X.Y.Z`);
  if (note.supersededBy !== undefined && !(parseVersion(note.supersededBy) && compareVersions(note.supersededBy, note.version) > 0)) {
    errors.push(`${where}.supersededBy: a later X.Y.Z`);
  }
  if (file && note.version !== file) errors.push(`${where}.version: "${note.version}" does not match the file name`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(note.date || ""))) errors.push(`${where}.date: YYYY-MM-DD`);
  if (!WN_ICONS.includes(note.hero)) errors.push(`${where}.hero: "${note.hero}" is not in WN_ICONS`);
  checkLang(`${where}.tr`, note.tr, errors);
  checkLang(`${where}.en`, note.en, errors);
  if (note.tr?.items && note.en?.items && note.tr.items.length !== note.en.items.length) {
    errors.push(`${where}: tr and en have a different number of items`);
  }
  return errors;
}

/** The note's copy for a UI locale: Turkish for tr, English for every other locale. */
export function noteCopy(note, locale) {
  const tr = String(locale || "").toLowerCase().startsWith("tr");
  return (tr ? note?.tr : note?.en) || note?.en || note?.tr || { title: "", summary: "", items: [] };
}

/**
 * Pages after an update from `from` to `to`: the notes with from < version <= to, newest first.
 * `current` is the `to` page when it exists; `skipped` are the versions in between.
 */
export function pagesBetween(notes, from, to) {
  const list = visibleAt(notes, to).filter(
    (n) => compareVersions(n.version, to) <= 0 && (!parseVersion(from) || compareVersions(n.version, from) > 0),
  );
  const current = list.find((n) => n.version === to) || null;
  return { current, skipped: list.filter((n) => n !== current), all: list };
}

/**
 * What to do at start-up. `seen` = WN_SEEN_KEY, `legacy` = WN_LEGACY_SEEN_KEY, `current` = the
 * app's version. Returns { show, from, to, markSeen }: markSeen is the value to store once the
 * dialog is closed (or right away when nothing is shown); null = leave storage alone.
 */
export function bootDecision({ seen, legacy, current, notes }) {
  if (!parseVersion(current)) return { show: false, from: null, to: null, markSeen: null };
  const base = parseVersion(seen) ? String(seen).replace(/^v/i, "") : parseVersion(legacy) ? String(legacy).replace(/^v/i, "") : "";
  // A fresh install has nothing to compare with: remember this version, show nothing.
  if (!base) return { show: false, from: null, to: current, markSeen: current };
  if (compareVersions(current, base) <= 0) {
    return { show: false, from: base, to: current, markSeen: parseVersion(seen) ? null : current };
  }
  const { all } = pagesBetween(notes, base, current);
  if (!all.length) return { show: false, from: base, to: current, markSeen: current };
  return { show: true, from: base, to: current, markSeen: current };
}

/** Moves the selection one step through `versions` (ArrowUp = newer, ArrowDown = older), clamped. */
export function stepVersion(versions, selected, dir) {
  const i = versions.indexOf(selected);
  if (i < 0) return versions[0] ?? null;
  const next = Math.min(versions.length - 1, Math.max(0, i + (dir < 0 ? -1 : 1)));
  return versions[next];
}

/** Items of one version grouped in the order Yeni, Daha iyi, Düzeltmeler (empty groups dropped). */
export function groupItems(items) {
  return WN_KINDS.map((kind) => ({ kind, items: (items || []).filter((it) => it.kind === kind) })).filter((g) => g.items.length);
}
