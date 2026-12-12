"use strict";

/**
 * Server rules screening (owner pick draft A "Kapıda kabul", docs/design/rules-screening/).
 * Pure rules shared by the routes, the gate and (mirrored in src/lib/rulesScreening.js,
 * parity selftest) the client:
 *
 *  - rules: [{ id, title, detail }], 1-15 rules, title 1-80 chars (one line), detail
 *    0-300 chars, ids short and stable ([a-z0-9]{4,16}; sorting keeps them).
 *  - rules_text (old clients, invite preview, public page) is generated from rules as
 *    "1. Title: detail" lines; a server that only has rules_text is read back with
 *    parseLegacyText().
 *  - Only members who join while screening is on get rules_pending (never existing
 *    members); owner / ADMINISTRATOR / MANAGE_GUILD are never locked.
 *  - Before the migration (servers row without rules_screening) the old gate applies:
 *    community_enabled + rules_text + no rules_accepted_at (owner exempt).
 */

const MAX_RULES = 15;
const TITLE_MAX = 80;
const DETAIL_MAX = 300;
const ID_RE = /^[a-z0-9]{4,16}$/;

// Permission bits (lib/serverPermissions.js Permissions) used for the exemption.
const ADMINISTRATOR = 1n << 3n;
const MANAGE_GUILD = 1n << 5n;
const KICK_MEMBERS = 1n << 1n;

const ERR = Object.freeze({
  required: "rsc.err.required",
  changed: "rsc.err.changed",
  invalid: "rsc.err.invalid",
  tooMany: "rsc.err.tooMany",
  title: "rsc.err.title",
  titleLong: "rsc.err.titleLong",
  detailLong: "rsc.err.detailLong",
  empty: "rsc.err.empty",
});

/** English fallbacks for old clients (new ones translate the ERR keys). */
const EN = Object.freeze({
  required: "You must accept the server rules first.",
  changed: "The server rules changed. Read them again.",
});

// Control characters (keep \n in details) and bidi overrides never reach other members.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g;

function cleanTitle(v) {
  return String(v == null ? "" : v).replace(CONTROL, "").replace(/\s+/g, " ").trim();
}

function cleanDetail(v) {
  return String(v == null ? "" : v)
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Characters, not UTF-16 units (Turkish / emoji-free text, but keep it honest). */
function len(s) {
  return Array.from(String(s || "")).length;
}

let seq = 0;
function defaultMakeId() {
  seq = (seq + 1) % 1296;
  return (Date.now().toString(36).slice(-6) + seq.toString(36).padStart(2, "0") + Math.random().toString(36).slice(2, 6)).slice(0, 12);
}

/**
 * Validate a rules list from a client. Returns { ok: true, rules } or
 * { ok: false, code, index }. Valid ids are kept, missing / bad / duplicate ones replaced.
 */
function normalizeRules(input, { makeId = defaultMakeId } = {}) {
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
    if (len(title) > TITLE_MAX) return { ok: false, code: ERR.titleLong, index: i };
    if (len(detail) > DETAIL_MAX) return { ok: false, code: ERR.detailLong, index: i };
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

/** "1. Title: detail" per line, for old clients (RulesGateSheet, invite preview, public page). */
function rulesToText(rules) {
  const list = Array.isArray(rules) ? rules : [];
  const text = list
    .map((r, i) => {
      const detail = cleanDetail(r?.detail).replace(/\s*\n+\s*/g, " ");
      return `${i + 1}. ${cleanTitle(r?.title)}${detail ? `: ${detail}` : ""}`;
    })
    .join("\n");
  return text || null;
}

/** Rules read back from a plain rules_text (one rule per non-empty line). */
function parseLegacyText(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(CONTROL, "").trim())
    .filter(Boolean)
    .slice(0, MAX_RULES);
  return lines.map((line, i) => {
    const body = line.replace(/^(?:\d{1,2}[.)]|[-*•])\s*/, "").trim() || line;
    const m = body.match(/^([^:]{1,80}):\s+(.+)$/);
    let title = m ? m[1].trim() : body;
    let detail = m ? m[2].trim() : "";
    if (len(title) > TITLE_MAX) {
      const chars = Array.from(title);
      detail = (chars.slice(TITLE_MAX).join("") + (detail ? ` ${detail}` : "")).trim();
      title = chars.slice(0, TITLE_MAX).join("").trim();
    }
    if (len(detail) > DETAIL_MAX) detail = Array.from(detail).slice(0, DETAIL_MAX).join("");
    return { id: `l${String(i + 1).padStart(3, "0")}`, title, detail };
  });
}

/** Has this servers row the rules screening columns (migration 20261212d)? */
function rowReady(row) {
  return Boolean(row) && Object.prototype.hasOwnProperty.call(row, "rules_screening");
}

/** The rules a member sees: the structured list, else rules_text read back. */
function publicRules(row) {
  if (!row) return [];
  if (Array.isArray(row.rules) && row.rules.length) {
    const n = normalizeRules(row.rules.slice(0, MAX_RULES), { makeId: () => "x000" });
    if (n.ok) return n.rules;
  }
  return parseLegacyText(row.rules_text);
}

/** Server fields for clients (no per-member data). */
function publicRulesFields(row) {
  if (!row) return {};
  const ready = rowReady(row);
  const rules = publicRules(row);
  const legacyOn = Boolean(row.community_enabled) && Boolean(String(row.rules_text || "").trim());
  return {
    rules,
    rulesVersion: ready ? Number(row.rules_version) || 0 : 0,
    rulesScreening: ready ? Boolean(row.rules_screening) && rules.length > 0 : legacyOn,
    rulesUpdatedAt: ready ? row.rules_updated_at || null : null,
    rulesReady: ready,
  };
}

/**
 * Per-member fields: rulesPending says whether this member still has to accept
 * (exemption is applied by the gate on the server and by rulesLockedFor() on the client).
 */
function memberRulesFields(row, membership) {
  if (!row || !membership) return { rulesPending: false, rulesAcceptedAt: null, rulesAcceptedVersion: null };
  const acceptedAt = membership.rules_accepted_at || null;
  if (rowReady(row)) {
    return {
      rulesPending: Boolean(membership.rules_pending),
      rulesAcceptedAt: acceptedAt,
      rulesAcceptedVersion: membership.rules_accepted_version == null ? null : Number(membership.rules_accepted_version),
    };
  }
  const legacyOn = Boolean(row.community_enabled) && Boolean(String(row.rules_text || "").trim());
  return { rulesPending: legacyOn && !acceptedAt, rulesAcceptedAt: acceptedAt, rulesAcceptedVersion: null };
}

function toBits(bits) {
  if (typeof bits === "bigint") return bits;
  try {
    return BigInt(bits || 0);
  } catch {
    return 0n;
  }
}

/** Owner, ADMINISTRATOR and MANAGE_GUILD are never locked. */
function isExempt(resolved) {
  if (!resolved) return false;
  if (resolved.isOwner) return true;
  const b = toBits(resolved.bits);
  return (b & ADMINISTRATOR) === ADMINISTRATOR || (b & MANAGE_GUILD) === MANAGE_GUILD;
}

/** Who may see the acceptance list: MANAGE_GUILD or KICK_MEMBERS (owner / admin included). */
function canViewAcceptance(resolved) {
  if (!resolved) return false;
  if (isExempt(resolved)) return true;
  return (toBits(resolved.bits) & KICK_MEMBERS) === KICK_MEMBERS;
}

/**
 * The gate. row = servers row (cached), membership = { rules_pending, rules_accepted_at },
 * resolved = { isOwner, bits }. Locked only when screening is on, the member is not exempt
 * and the membership is pending. Old schema: the pre-2026-12 community gate.
 */
function gateLocked(row, membership, resolved) {
  if (!row) return false;
  if (!rowReady(row)) {
    if (resolved?.isOwner) return false;
    const legacyOn = Boolean(row.community_enabled) && Boolean(String(row.rules_text || "").trim());
    return legacyOn && !membership?.rules_accepted_at;
  }
  if (!row.rules_screening) return false;
  if (!publicRules(row).length) return false;
  if (isExempt(resolved)) return false;
  return Boolean(membership?.rules_pending);
}

/** Accept with the version the member read; a newer version = RULES_CHANGED. */
function acceptCheck(row, clientVersion) {
  if (!rowReady(row)) return { ok: true, version: null };
  const current = Number(row.rules_version) || 0;
  if (clientVersion === undefined || clientVersion === null || clientVersion === "") return { ok: true, version: current };
  const v = Number(clientVersion);
  if (!Number.isInteger(v) || v !== current) return { ok: false, code: "RULES_CHANGED", version: current };
  return { ok: true, version: current };
}

/** Same lists? (ids, titles, details, order) */
function sameRules(a, b) {
  const x = Array.isArray(a) ? a : [];
  const y = Array.isArray(b) ? b : [];
  if (x.length !== y.length) return false;
  return x.every((r, i) => r.id === y[i].id && r.title === y[i].title && (r.detail || "") === (y[i].detail || ""));
}

/** Server audit actions written by a settings save. */
function auditActions({ beforeScreening, afterScreening, rulesChanged, reaccept }) {
  const out = [];
  if (rulesChanged) out.push("RULES_UPDATE");
  if (!beforeScreening && afterScreening) out.push("RULES_SCREENING_ON");
  if (beforeScreening && !afterScreening) out.push("RULES_SCREENING_OFF");
  if (reaccept) out.push("RULES_REACCEPT");
  return out;
}

module.exports = {
  MAX_RULES,
  TITLE_MAX,
  DETAIL_MAX,
  ID_RE,
  ERR,
  EN,
  cleanTitle,
  cleanDetail,
  normalizeRules,
  rulesToText,
  parseLegacyText,
  rowReady,
  publicRules,
  publicRulesFields,
  memberRulesFields,
  isExempt,
  canViewAcceptance,
  gateLocked,
  acceptCheck,
  sameRules,
  auditActions,
};
