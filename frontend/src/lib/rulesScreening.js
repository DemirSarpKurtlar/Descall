/**
 * Server rules screening on the client (owner pick draft A "Kapıda kabul",
 * docs/design/rules-screening/). Validation mirrors backend/lib/rulesScreening/model.js
 * (parity checked by rulesScreening.selftest.mjs); the lock is decided by the server,
 * this file only mirrors it so the composer, reactions and voice rows can say so first.
 */

export const MAX_RULES = 15;
export const TITLE_MAX = 80;
export const DETAIL_MAX = 300;
export const ID_RE = /^[a-z0-9]{4,16}$/;

export const ERR = Object.freeze({
  required: "rsc.err.required",
  changed: "rsc.err.changed",
  invalid: "rsc.err.invalid",
  tooMany: "rsc.err.tooMany",
  title: "rsc.err.title",
  titleLong: "rsc.err.titleLong",
  detailLong: "rsc.err.detailLong",
  empty: "rsc.err.empty",
});

/** Window event the composer / reactions / voice rows send to open the rules card. */
export const RULES_REQUIRED_EVENT = "descall:server-rules-required";
/** Window event after this account accepted (other tabs get it over the socket). */
export const RULES_ACCEPTED_EVENT = "descall:server-rules-accepted";
/** Window event that opens the rules for reading (iPhone hub row, any member). */
export const RULES_READ_EVENT = "descall:server-rules-read";

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g;

export function cleanTitle(v) {
  return String(v == null ? "" : v).replace(CONTROL, "").replace(/\s+/g, " ").trim();
}

export function cleanDetail(v) {
  return String(v == null ? "" : v)
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function charLen(s) {
  return Array.from(String(s || "")).length;
}

let seq = 0;
function defaultMakeId() {
  seq = (seq + 1) % 1296;
  return (Date.now().toString(36).slice(-6) + seq.toString(36).padStart(2, "0") + Math.random().toString(36).slice(2, 6)).slice(0, 12);
}

export function newRuleId() {
  return String(defaultMakeId()).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16).padEnd(4, "0");
}

/** Same result as the server: { ok, rules } or { ok: false, code, index }. */
export function normalizeRules(input, { makeId = defaultMakeId } = {}) {
  if (!Array.isArray(input)) return { ok: false, code: ERR.invalid, index: -1 };
  if (input.length > MAX_RULES) return { ok: false, code: ERR.tooMany, index: MAX_RULES };
  const out = [];
  const seen = new Set();
  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i];
    if (!raw || typeof raw !== "object") return { ok: false, code: ERR.invalid, index: i };
    const title = cleanTitle(raw.title);
    const detail = cleanDetail(raw.detail);
    if (!title) return { ok: false, code: ERR.title, index: i };
    if (charLen(title) > TITLE_MAX) return { ok: false, code: ERR.titleLong, index: i };
    if (charLen(detail) > DETAIL_MAX) return { ok: false, code: ERR.detailLong, index: i };
    let id = typeof raw.id === "string" ? raw.id.trim().toLowerCase() : "";
    if (!ID_RE.test(id) || seen.has(id)) {
      do id = String(makeId()).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16).padEnd(4, "0");
      while (seen.has(id));
    }
    seen.add(id);
    out.push({ id, title, detail });
  }
  return { ok: true, rules: out };
}

export function rulesToText(rules) {
  const list = Array.isArray(rules) ? rules : [];
  const text = list
    .map((r, i) => {
      const detail = cleanDetail(r?.detail).replace(/\s*\n+\s*/g, " ");
      return `${i + 1}. ${cleanTitle(r?.title)}${detail ? `: ${detail}` : ""}`;
    })
    .join("\n");
  return text || null;
}

/**
 * Rules read back from a plain rules_text (servers that never saved the structured editor).
 * Owners write it in many shapes, so one rule is:
 *  - a numbered / bulleted line ("1. Title", "- Title", "3) Title") plus every unmarked
 *    line under it (Discord style "1. Be Respectful\nTreat every member kindly..."), when
 *    the text uses markers at all;
 *  - otherwise a blank-line separated paragraph (first line = title, rest = detail) when
 *    the text has paragraphs of more than one line, else one line.
 * A title longer than TITLE_MAX is never cut inside a word (owner report "kurallar kayıyor":
 * "discriminatio / n of any kind"): its first sentence becomes the title, else the text up
 * to the last space, and the rest moves to the detail. Details are cut at a word too.
 */
const MARK_RE = /^(?:\d{1,2}[.)]|[-*•])\s*/;

function cutAtWord(text, max) {
  const chars = Array.from(text);
  if (chars.length <= max) return { head: text, rest: "" };
  const window = chars.slice(0, max + 1).join("");
  const space = window.lastIndexOf(" ");
  if (space >= Math.floor(max / 3)) {
    return { head: window.slice(0, space).trim(), rest: text.slice(space).trim() };
  }
  // One very long "word" (a link, a run of letters): a hard cut is the only option.
  return { head: chars.slice(0, max).join("").trim(), rest: chars.slice(max).join("").trim() };
}

function splitLongTitle(title) {
  if (charLen(title) <= TITLE_MAX) return { title, rest: "" };
  // First sentence, when it fits: "Saygılı ol. Hakaret, taciz..." -> "Saygılı ol".
  const sentence = /^(.+?[.!?…])\s+(\S[\s\S]*)$/u.exec(title);
  if (sentence && charLen(sentence[1]) >= 3 && charLen(sentence[1]) <= TITLE_MAX) {
    return { title: sentence[1].replace(/\.$/, "").trim(), rest: sentence[2].trim() };
  }
  // Else the last clause that fits ("..., fotoğraf) paylaşma, başkasınınkini hiç paylaşma"
  // -> "... paylaşma" + "başkasınınkini hiç paylaşma"), else the last whole word.
  const window = Array.from(title).slice(0, TITLE_MAX + 1).join("");
  const comma = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "));
  if (comma >= Math.floor(TITLE_MAX / 3)) return { title: window.slice(0, comma).trim(), rest: title.slice(comma + 1).trim() };
  const cut = cutAtWord(title, TITLE_MAX);
  return { title: cut.head, rest: cut.rest };
}

function legacyBlocks(text) {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.replace(CONTROL, "").trim());
  const blocks = [];
  if (lines.some((l) => MARK_RE.test(l))) {
    for (const l of lines) {
      if (!l) continue;
      if (MARK_RE.test(l) || !blocks.length) blocks.push([l]);
      else blocks[blocks.length - 1].push(l);
    }
    return blocks;
  }
  const paragraphs = [];
  let cur = [];
  for (const l of lines) {
    if (l) cur.push(l);
    else if (cur.length) {
      paragraphs.push(cur);
      cur = [];
    }
  }
  if (cur.length) paragraphs.push(cur);
  if (paragraphs.length > 1 && paragraphs.some((p) => p.length > 1) && paragraphs.every((p) => charLen(p[0]) <= TITLE_MAX)) return paragraphs;
  return lines.filter(Boolean).map((l) => [l]);
}

export function parseLegacyText(text) {
  return legacyBlocks(text)
    .slice(0, MAX_RULES)
    .map((block, i) => {
      const first = block[0].replace(MARK_RE, "").trim() || block[0];
      const m = first.match(/^([^:]{1,80}):\s+(.+)$/);
      const split = splitLongTitle(m ? m[1].trim() : first);
      const detail = [split.rest, m ? m[2].trim() : "", ...block.slice(1)].filter(Boolean).join("\n");
      let clean = cleanDetail(detail);
      if (charLen(clean) > DETAIL_MAX) clean = `${cutAtWord(clean, DETAIL_MAX - 1).head}…`;
      return { id: `l${String(i + 1).padStart(3, "0")}`, title: cleanTitle(split.title), detail: clean };
    });
}

export function sameRules(a, b) {
  const x = Array.isArray(a) ? a : [];
  const y = Array.isArray(b) ? b : [];
  if (x.length !== y.length) return false;
  return x.every((r, i) => r.id === y[i].id && r.title === y[i].title && (r.detail || "") === (y[i].detail || ""));
}

/** The rules a server object (from /servers/my, GET /servers/:id or server:updated) carries. */
export function serverRules(server) {
  if (!server) return [];
  if (Array.isArray(server.rules) && server.rules.length) {
    const n = normalizeRules(server.rules.slice(0, MAX_RULES), { makeId: () => "x000" });
    if (n.ok) return n.rules;
  }
  return parseLegacyText(server.rulesText);
}

function flagsOf(server) {
  const f = server?.myPermissions?.flags;
  return f && typeof f === "object" ? f : {};
}

/** Owner, ADMINISTRATOR and MANAGE_GUILD are never locked (same rule as the server). */
export function rulesExempt(server) {
  if (!server) return false;
  if (server.isOwner || server?.myPermissions?.isOwner) return true;
  const f = flagsOf(server);
  return Boolean(f.ADMINISTRATOR || f.MANAGE_GUILD);
}

/** MANAGE_GUILD or KICK_MEMBERS (owner / admin included) may see who accepted. */
export function canViewAcceptance(server) {
  return rulesExempt(server) || Boolean(flagsOf(server).KICK_MEMBERS);
}

/** May edit the rules and the switch (MANAGE_GUILD, owner, admin). */
export function canEditRules(server) {
  return rulesExempt(server);
}

/** Is screening on for this server (switch on and at least one rule)? */
export function screeningOn(server) {
  if (!server) return false;
  if (typeof server.rulesScreening === "boolean") return server.rulesScreening && serverRules(server).length > 0;
  // Older payloads (before the backend change): the community gate.
  return Boolean(server.communityEnabled && String(server.rulesText || "").trim());
}

/**
 * Must this member accept before writing, reacting and joining voice? Mirrors the gate:
 * screening on, not exempt, membership pending. Older payloads without rulesPending fall
 * back to the old community rule (no rulesAcceptedAt).
 */
export function rulesLockedFor(server) {
  if (!server || !screeningOn(server) || rulesExempt(server)) return false;
  if (typeof server.rulesPending === "boolean") return server.rulesPending;
  return !server.rulesAcceptedAt;
}

/** Server patch after this account accepted. */
export function acceptedPatch(server, { rulesAcceptedAt, rulesAcceptedVersion } = {}) {
  return {
    ...server,
    rulesPending: false,
    rulesAcceptedAt: rulesAcceptedAt || new Date().toISOString(),
    rulesAcceptedVersion: rulesAcceptedVersion ?? server?.rulesVersion ?? null,
  };
}

/**
 * Merge a server:updated partial: rules fields from the room payload; with
 * rulesReaccept (owner chose "everyone accepts again") non-exempt members are pending.
 */
export function mergeRulesUpdate(server, partial, { reaccept = false } = {}) {
  if (!server) return server;
  const next = { ...server };
  for (const k of ["rules", "rulesText", "rulesVersion", "rulesScreening", "rulesUpdatedAt"]) {
    if (partial && Object.prototype.hasOwnProperty.call(partial, k)) next[k] = partial[k];
  }
  if (reaccept && !rulesExempt(next)) next.rulesPending = true;
  return next;
}

/** "Mevcut N üye etkilenmez": members besides the owner. */
export function existingUnaffected(server) {
  const n = Number(server?.memberCount);
  return Number.isFinite(n) && n > 0 ? Math.max(0, n - 1) : 0;
}

/**
 * Editor model for the settings form. Drafts keep an id per row; empty new rows are
 * dropped on save; problems point at the row index.
 */
export function draftsFrom(rules) {
  return (Array.isArray(rules) ? rules : []).map((r) => ({ id: r.id || newRuleId(), title: r.title || "", detail: r.detail || "" }));
}

export function moveRule(list, from, to) {
  const arr = Array.isArray(list) ? [...list] : [];
  if (from < 0 || from >= arr.length || to < 0 || to >= arr.length || from === to) return arr;
  const [item] = arr.splice(from, 1);
  arr.splice(to, 0, item);
  return arr;
}

export function draftsForSave(drafts) {
  const list = (Array.isArray(drafts) ? drafts : []).filter((d) => cleanTitle(d.title) || cleanDetail(d.detail));
  return normalizeRules(list);
}

export function draftsDirty(drafts, saved) {
  const n = draftsForSave(drafts);
  if (!n.ok) return true;
  return !sameRules(n.rules, saved);
}

/*
 * Lock of the server the member is looking at, published by ChatPanel, so code without
 * the server object (optimistic reactions, the hover toolbar) can ask without a prop chain.
 */
let lockActive = false;
const lockListeners = new Set();

export function setRulesLockActive(on) {
  const v = Boolean(on);
  if (v === lockActive) return;
  lockActive = v;
  for (const fn of lockListeners) {
    try {
      fn(v);
    } catch {
      /* ignore */
    }
  }
}

export function isRulesLockActive() {
  return lockActive;
}

export function subscribeRulesLock(fn) {
  lockListeners.add(fn);
  return () => lockListeners.delete(fn);
}

/** Ask the app to open the rules card (desktop card, phone sheet). */
/**
 * "Kurallar" in the server menu (server menu v2 model, lib/serverContextMenu.js): a locked
 * member gets the accept card, everyone else the read-only card for that server.
 */
export function openServerRulesFor(server) {
  if (!server || typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  if (rulesLockedFor(server)) {
    requestRulesCard({ reason: "menu", serverId: server.id });
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(RULES_READ_EVENT, { detail: { serverId: server.id } }));
  } catch {
    /* ignore */
  }
}

export function requestRulesCard(detail = {}) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(RULES_REQUIRED_EVENT, { detail }));
  } catch {
    /* ignore */
  }
}
