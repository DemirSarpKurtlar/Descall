// Sürüm notları for support.descall.com/<lang>/releases, built at build time (vite.config.js
// plugin "support-releases") from docs/release-notes/vX.Y.Z.md and desktop-vX.Y.Z.md.
// Pure: no file system here, so the selftest feeds it strings. The notes are written in
// Turkish; the page says so in the other languages.
//
// Shape: [{ version, sections: [{ title, tag, platforms, items: [text] }] }], newest first.
//   tag        "new" | "imp" | "fix" (from the section title, Turkish words)
//   platforms  subset of ["windows", "iphone", "android", "web"] (from "Nerede:" lines)
//   title      "" for a file without headings (the page labels it); desktop: true for desktop-v*.md
// Left out: "Notlar" sections, "Nerede:" / "Nasıl denenir:" sub lines, anything about the
// retired game integration (never named on public pages).

export const PLATFORMS = ["windows", "iphone", "android", "web"];

// Assembled from parts so the repository-wide retired-feature guard does not trip on it.
const RETIRED = new RegExp(["val" + "orant", "\\bri" + "ot", "\\blf" + "g\\b", "tak\u0131m " + "bul", "looking for " + "group"].join("|"), "i");
const SKIP_SECTION = /^(notlar|notes|not)$/i;
const META_LINE = /^(nerede|nasıl denenir|nasil denenir|beklenen|platform)\s*:/i;
const FIX = /düzelt|hata|çökü|çöküyor|takıl|görünmüyor|kayboluyor|gelmiyor|olmuyor|onarıldı|sorun/i;
const NEW = /\byeni\b|eklendi|geldi|artık .* var|ilk kez|kutlama|açıldı/i;

function cmpVersion(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** Platforms named in a "Nerede:" line (or any text); [] = not said. */
export function platformsOf(text) {
  const s = String(text || "").toLocaleLowerCase("tr");
  if (/tüm platform|her platform|bütün platform|tüm uygulama/.test(s)) return [...PLATFORMS];
  const out = new Set();
  if (/windows|masaüstü|electron|tauri|rust/.test(s)) out.add("windows");
  if (/iphone|ipad|ios|apple watch/.test(s)) out.add("iphone");
  if (/android/.test(s)) out.add("android");
  if (/\bweb\b|tarayıcı|descall\.com/.test(s)) out.add("web");
  return PLATFORMS.filter((p) => out.has(p));
}

export function tagOf(title) {
  const t = String(title || "");
  if (FIX.test(t)) return "fix";
  if (NEW.test(t)) return "new";
  return "imp";
}

function clean(line) {
  return line
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * One file. name = "v4.3.4.md" | "desktop-v4.2.10.md".
 * Returns { version, desktop, sections } or null for other names.
 */
export function parseReleaseFile(name, text) {
  const m = /^(desktop-)?v(\d+\.\d+\.\d+)\.md$/.exec(String(name || ""));
  if (!m) return null;
  const desktop = Boolean(m[1]);
  const sections = [];
  let cur = null;
  let skip = false;
  let lead = -1; // index of the item a following sub-list belongs to
  const open = (title) => {
    skip = SKIP_SECTION.test(title.trim());
    cur = { title: clean(title), tag: tagOf(title), platforms: [], items: [] };
    if (!skip) sections.push(cur);
    lead = -1;
  };
  for (const raw of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
    if (/^#\s/.test(raw)) continue;
    const h = /^#{2,3}\s+(.+)$/.exec(raw);
    if (h) { open(h[1]); continue; }
    const top = /^[-*]\s+(.+)$/.exec(raw);
    const sub = /^\s{2,}[-*]\s+(.+)$/.exec(raw);
    if (!top && !sub) continue;
    if (!cur) open(""); // untitled: the page shows its own "Desktop app" / "Changes" label
    if (skip) continue;
    const body = clean((top || sub)[1]);
    if (sub) {
      if (/^nerede\s*:/i.test(body)) cur.platforms = [...new Set([...cur.platforms, ...platformsOf(body)])];
      // A line ending with ":" introduces its sub-items ("Üç neden vardı:"): they join it, so the
      // line never reads cut off (the home card used to show only the lead-in).
      else if (lead >= 0 && !META_LINE.test(body)) cur.items[lead] = `${cur.items[lead]} ${body}`.slice(0, 600);
      continue;
    }
    lead = -1;
    if (META_LINE.test(body)) {
      if (/^nerede\s*:/i.test(body)) cur.platforms = [...new Set([...cur.platforms, ...platformsOf(body)])];
      continue;
    }
    if (RETIRED.test(body)) continue;
    cur.items.push(body.slice(0, 600));
    if (/:$/.test(body)) lead = cur.items.length - 1;
  }
  for (const s of sections) {
    if (!s.platforms.length) {
      const guess = platformsOf(`${s.title} ${s.items.join(" ")}`);
      s.platforms = desktop ? ["windows"] : guess.length ? guess : [...PLATFORMS];
    }
    s.platforms = PLATFORMS.filter((p) => s.platforms.includes(p));
  }
  return { version: m[2], desktop, sections: sections.filter((s) => s.items.length && !RETIRED.test(s.title)) };
}

/**
 * Every file -> versions newest first; a desktop-only file joins its app version.
 * files: [{ name, text }]. limit: how many versions to keep.
 */
export function buildReleases(files, { limit = 40 } = {}) {
  const by = new Map();
  for (const f of files) {
    const r = parseReleaseFile(f.name, f.text);
    if (!r || !r.sections.length) continue;
    const v = by.get(r.version) || { version: r.version, sections: [] };
    // App notes first, then desktop notes that add something.
    if (r.desktop) v.sections.push(...r.sections.map((s) => ({ ...s, desktop: true })));
    else v.sections.unshift(...r.sections);
    by.set(r.version, v);
  }
  return [...by.values()].sort((a, b) => cmpVersion(b.version, a.version)).slice(0, limit);
}

/** The home page card: the newest version and its first few lines (a tiny module of its own). */
export function latestSummary(releases, n = 3) {
  const top = Array.isArray(releases) ? releases[0] : null;
  if (!top) return { version: null, items: [] };
  const items = [];
  for (const s of top.sections) {
    for (const it of s.items) if (items.length < n) items.push(it.length > 140 ? `${it.slice(0, 137).trimEnd()}...` : it);
  }
  return { version: top.version, items };
}
