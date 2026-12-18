"use strict";

/** node frontend/backend/lib/rulesScreening/model.selftest.cjs */

const assert = require("node:assert/strict");
const m = require("./model");

let n = 0;
function t(name, fn) {
  try {
    fn();
    n += 1;
  } catch (err) {
    console.error(`FAIL ${name}`);
    throw err;
  }
}

const ids = () => {
  let i = 0;
  return () => `gen${String(++i).padStart(3, "0")}`;
};

t("normalize: valid list keeps ids, trims, one-line titles", () => {
  const r = m.normalizeRules([
    { id: "abcd1234", title: "  Saygılı   ol ", detail: "Hakaret yok.\r\n\r\n\r\nFikirleri eleştir." },
    { title: "Spam yok", detail: "" },
  ], { makeId: ids() });
  assert.equal(r.ok, true);
  assert.deepEqual(r.rules[0], { id: "abcd1234", title: "Saygılı ol", detail: "Hakaret yok.\n\nFikirleri eleştir." });
  assert.equal(r.rules[1].id, "gen001");
  assert.equal(r.rules[1].detail, "");
});

t("normalize: limits", () => {
  assert.equal(m.normalizeRules("x").code, m.ERR.invalid);
  assert.equal(m.normalizeRules(Array.from({ length: 16 }, (_, i) => ({ title: `r${i}` }))).code, m.ERR.tooMany);
  assert.equal(m.normalizeRules(Array.from({ length: 15 }, (_, i) => ({ title: `r${i}` }))).ok, true);
  assert.deepEqual(m.normalizeRules([{ title: "a" }, { title: "   " }]), { ok: false, code: m.ERR.title, index: 1 });
  assert.equal(m.normalizeRules([{ title: "ç".repeat(80) }]).ok, true, "80 Turkish characters fit");
  assert.equal(m.normalizeRules([{ title: "ç".repeat(81) }]).code, m.ERR.titleLong);
  assert.equal(m.normalizeRules([{ title: "a", detail: "ğ".repeat(300) }]).ok, true);
  assert.equal(m.normalizeRules([{ title: "a", detail: "ğ".repeat(301) }]).code, m.ERR.detailLong);
  assert.equal(m.normalizeRules([null]).code, m.ERR.invalid);
});

t("normalize: duplicate / bad ids replaced, control and bidi stripped", () => {
  const r = m.normalizeRules([
    { id: "same1", title: "A‮B" },
    { id: "same1", title: "C\u0007" },
    { id: "BAD ID!", title: "D" },
  ], { makeId: ids() });
  assert.equal(r.ok, true);
  assert.equal(r.rules[0].title, "AB");
  assert.equal(r.rules[1].title, "C");
  assert.equal(new Set(r.rules.map((x) => x.id)).size, 3);
  assert.ok(r.rules.every((x) => m.ID_RE.test(x.id)));
});

t("rulesToText / parseLegacyText round trip", () => {
  const rules = [
    { id: "aaaa", title: "Saygılı ol", detail: "Hakaret yok.\nKişiler değil." },
    { id: "bbbb", title: "Spam yok", detail: "" },
  ];
  const text = m.rulesToText(rules);
  assert.equal(text, "1. Saygılı ol: Hakaret yok. Kişiler değil.\n2. Spam yok");
  const back = m.parseLegacyText(text);
  assert.deepEqual(back.map((r) => [r.title, r.detail]), [["Saygılı ol", "Hakaret yok. Kişiler değil."], ["Spam yok", ""]]);
  assert.equal(m.rulesToText([]), null);
});

t("parseLegacyText: plain lines, bullets, long lines", () => {
  const r = m.parseLegacyText("- Be kind\n\n* No spam\n3) Use the right channel\n" + "x".repeat(100));
  assert.deepEqual(r.map((x) => x.title), ["Be kind", "No spam", "Use the right channel"]);
  // An unmarked line under a numbered one belongs to that rule (Discord-style text).
  assert.equal(r[2].detail, "x".repeat(100));
  // One 100-letter "word" with nothing to cut at: the only case with a hard cut.
  const word = m.parseLegacyText("x".repeat(100));
  assert.equal(word[0].title.length, 80);
  assert.equal(word[0].detail.length, 20);
  assert.equal(m.parseLegacyText(Array.from({ length: 20 }, (_, i) => `r${i}`).join("\n")).length, 15);
  assert.deepEqual(m.parseLegacyText(""), []);
});

// Owner report "kurallar kayıyor" (17 Dec 2026): "1. Be Respectful\nTreat every member..." came
// out as two rules, the second cut at character 80 inside a word ("discriminatio / n").
t("parseLegacyText: title line + detail line (Discord style), never cut inside a word", () => {
  const text = [
    "1. Be Respectful",
    "Treat every member kindly. No insults, hate speech, harassment, or discrimination of any kind.",
    "",
    "2. Right Channel Only",
    "Post your promotions only in the designated promo channels. Off-topic ads in other channels will be removed.",
    "",
    "3. No Spam",
    "No flooding, repeated posts, or mass pings.",
    "Do not send unwanted ads or invites through DMs.",
  ].join("\n");
  const r = m.parseLegacyText(text);
  assert.deepEqual(r.map((x) => x.title), ["Be Respectful", "Right Channel Only", "No Spam"]);
  assert.equal(r[0].detail, "Treat every member kindly. No insults, hate speech, harassment, or discrimination of any kind.");
  assert.equal(r[2].detail, "No flooding, repeated posts, or mass pings.\nDo not send unwanted ads or invites through DMs.");
  // Same text without numbers: blank-line paragraphs.
  const plain = m.parseLegacyText(text.replace(/^\d\. /gm, ""));
  assert.deepEqual(plain.map((x) => x.title), ["Be Respectful", "Right Channel Only", "No Spam"]);
  // 10 rules written as 20 lines are 10 rules, not the first 15 lines.
  const ten = Array.from({ length: 10 }, (_, i) => `${i + 1}. Kural ${i + 1}\nAçıklama ${i + 1}`).join("\n\n");
  assert.equal(m.parseLegacyText(ten).length, 10);
});

t("parseLegacyText: long one-line rules split at a sentence or a word", () => {
  const r = m.parseLegacyText([
    "1. Saygılı ol. Hakaret, taciz, nefret söylemi, ayrımcılık ve tehdit kesinlikle yasaktır, uyarısız ban sebebidir.",
    "2. Herkese nazik davran, hakaret, nefret söylemi, taciz veya herhangi bir türde ayrımcılık kesinlikle yasaktır",
    "3. Spam yok: flood ve reklam yasak.",
  ].join("\n"));
  assert.equal(r[0].title, "Saygılı ol");
  assert.equal(r[0].detail, "Hakaret, taciz, nefret söylemi, ayrımcılık ve tehdit kesinlikle yasaktır, uyarısız ban sebebidir.");
  assert.ok(Array.from(r[1].title).length <= 80);
  assert.ok(/\S$/.test(r[1].title) && !/ayr$/.test(r[1].title));
  const long = "Herkese nazik davran, hakaret, nefret söylemi, taciz veya herhangi bir türde ayrımcılık kesinlikle yasaktır";
  assert.ok(long.startsWith(r[1].title) && long.endsWith(r[1].detail), JSON.stringify(r[1]));
  assert.ok(/^\S/.test(r[1].detail) && long.slice(r[1].title.length).trim().replace(/^[,;]\s*/, "") === r[1].detail);
  assert.deepEqual([r[2].title, r[2].detail], ["Spam yok", "flood ve reklam yasak."]);
  for (const rule of r) {
    const words = `${rule.title} ${rule.detail}`.split(/\s+/);
    assert.ok(words.every((w) => w.length < 40));
  }
});

const ready = (extra = {}) => ({ id: "s", owner_id: "own", rules_screening: true, rules: [{ id: "aaaa", title: "Be kind", detail: "" }], rules_version: 2, ...extra });
const legacy = (extra = {}) => ({ id: "s", owner_id: "own", community_enabled: true, rules_text: "Be kind", ...extra });
const MANAGE_GUILD = 1n << 5n;
const ADMIN = 1n << 3n;
const KICK = 1n << 1n;

t("gate: only pending, non-exempt members with the switch on", () => {
  const plain = { isOwner: false, bits: 0n };
  assert.equal(m.gateLocked(ready(), { rules_pending: true }, plain), true);
  assert.equal(m.gateLocked(ready(), { rules_pending: false }, plain), false, "existing member never locked");
  assert.equal(m.gateLocked(ready({ rules_screening: false }), { rules_pending: true }, plain), false, "switch off opens at once");
  assert.equal(m.gateLocked(ready({ rules: [], rules_text: null }), { rules_pending: true }, plain), false, "no rules, no gate");
  assert.equal(m.gateLocked(ready(), { rules_pending: true }, { isOwner: true, bits: 0n }), false, "owner");
  assert.equal(m.gateLocked(ready(), { rules_pending: true }, { bits: ADMIN }), false, "ADMINISTRATOR");
  assert.equal(m.gateLocked(ready(), { rules_pending: true }, { bits: MANAGE_GUILD }), false, "MANAGE_GUILD");
  assert.equal(m.gateLocked(ready(), { rules_pending: true }, { bits: KICK }), true, "KICK_MEMBERS is not exempt");
  assert.equal(m.gateLocked(ready(), { rules_pending: true }, { bits: String(MANAGE_GUILD) }), false, "pg bigint string");
  assert.equal(m.gateLocked(null, { rules_pending: true }, plain), false);
});

t("gate: legacy schema keeps the old community rule", () => {
  assert.equal(m.rowReady(legacy()), false);
  assert.equal(m.gateLocked(legacy(), { rules_accepted_at: null }, { isOwner: false }), true);
  assert.equal(m.gateLocked(legacy(), { rules_accepted_at: "2026-01-01" }, { isOwner: false }), false);
  assert.equal(m.gateLocked(legacy({ community_enabled: false }), {}, { isOwner: false }), false);
  assert.equal(m.gateLocked(legacy(), {}, { isOwner: true }), false);
});

t("public and member fields", () => {
  const f = m.publicRulesFields(ready({ rules_updated_at: "2026-12-12T10:00:00Z" }));
  assert.deepEqual(f, { rules: [{ id: "aaaa", title: "Be kind", detail: "" }], rulesVersion: 2, rulesScreening: true, rulesUpdatedAt: "2026-12-12T10:00:00Z", rulesReady: true });
  const l = m.publicRulesFields(legacy());
  assert.equal(l.rulesScreening, true);
  assert.equal(l.rules[0].title, "Be kind");
  assert.equal(l.rulesReady, false);
  assert.equal(m.publicRulesFields(ready({ rules: null, rules_text: "1. Old: text" })).rules[0].title, "Old", "rules_text read back");
  assert.deepEqual(m.memberRulesFields(ready(), { rules_pending: true, rules_accepted_at: null, rules_accepted_version: null }), { rulesPending: true, rulesAcceptedAt: null, rulesAcceptedVersion: null });
  assert.deepEqual(m.memberRulesFields(legacy(), { rules_accepted_at: null }), { rulesPending: true, rulesAcceptedAt: null, rulesAcceptedVersion: null });
  assert.equal(m.memberRulesFields(legacy({ community_enabled: false }), {}).rulesPending, false);
});

t("accept version check", () => {
  assert.deepEqual(m.acceptCheck(ready(), 2), { ok: true, version: 2 });
  assert.deepEqual(m.acceptCheck(ready(), "2"), { ok: true, version: 2 });
  assert.deepEqual(m.acceptCheck(ready(), 1), { ok: false, code: "RULES_CHANGED", version: 2 });
  assert.deepEqual(m.acceptCheck(ready(), undefined), { ok: true, version: 2 }, "old client: current version");
  assert.deepEqual(m.acceptCheck(legacy(), 5), { ok: true, version: null });
});

t("acceptance list permission", () => {
  assert.equal(m.canViewAcceptance({ bits: KICK }), true);
  assert.equal(m.canViewAcceptance({ bits: MANAGE_GUILD }), true);
  assert.equal(m.canViewAcceptance({ isOwner: true, bits: 0n }), true);
  assert.equal(m.canViewAcceptance({ bits: 1n << 11n }), false);
});

t("audit actions and sameRules", () => {
  assert.deepEqual(m.auditActions({ beforeScreening: false, afterScreening: true, rulesChanged: true, reaccept: false }), ["RULES_UPDATE", "RULES_SCREENING_ON"]);
  assert.deepEqual(m.auditActions({ beforeScreening: true, afterScreening: false, rulesChanged: false, reaccept: false }), ["RULES_SCREENING_OFF"]);
  assert.deepEqual(m.auditActions({ beforeScreening: true, afterScreening: true, rulesChanged: false, reaccept: true }), ["RULES_REACCEPT"]);
  const a = [{ id: "aaaa", title: "x", detail: "" }];
  assert.equal(m.sameRules(a, [{ id: "aaaa", title: "x", detail: "" }]), true);
  assert.equal(m.sameRules(a, [{ id: "aaaa", title: "y", detail: "" }]), false);
  assert.equal(m.sameRules(a, []), false);
});

console.log(`rulesScreening model.selftest: ${n} groups ok`);
