/** node frontend/src/lib/rulesScreening.selftest.mjs */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as c from "./rulesScreening.js";

const require = createRequire(import.meta.url);
const s = require("../../backend/lib/rulesScreening/model.js");

let n = 0;
const t = (name, fn) => {
  try {
    fn();
    n += 1;
  } catch (err) {
    console.error(`FAIL ${name}`);
    throw err;
  }
};

t("constants equal the server", () => {
  assert.equal(c.MAX_RULES, s.MAX_RULES);
  assert.equal(c.TITLE_MAX, s.TITLE_MAX);
  assert.equal(c.DETAIL_MAX, s.DETAIL_MAX);
  assert.equal(String(c.ID_RE), String(s.ID_RE));
  assert.deepEqual({ ...c.ERR }, { ...s.ERR });
});

const fixedIds = () => {
  let i = 0;
  return () => `id${String(++i).padStart(4, "0")}`;
};
const CASES = [
  "nope",
  [],
  [{ title: "Saygılı ol", detail: "Hakaret yok.\r\n\r\n\r\nFikirleri eleştir." }],
  [{ id: "abcd", title: " A‮B ", detail: "x\u0007" }, { id: "abcd", title: "C" }],
  [{ title: "" }],
  [{ title: "ç".repeat(81) }],
  [{ title: "a", detail: "ğ".repeat(301) }],
  Array.from({ length: 16 }, (_, i) => ({ title: `r${i}` })),
  Array.from({ length: 15 }, (_, i) => ({ id: `rule${i}x`, title: `Kural ${i + 1}`, detail: i % 2 ? "Ayrıntı" : "" })),
  [null],
  [{ title: "Doğru kanalı kullan", detail: "Kod soruları\n\n#yardim kanalına" }],
];

t("normalizeRules parity", () => {
  for (const input of CASES) {
    assert.deepEqual(c.normalizeRules(input, { makeId: fixedIds() }), s.normalizeRules(input, { makeId: fixedIds() }), JSON.stringify(input).slice(0, 80));
  }
});

t("rulesToText / parseLegacyText / sameRules parity", () => {
  const texts = [
    "",
    "1. Saygılı ol: Hakaret yok.\n2. Spam yok",
    "- Be kind\n\n* No spam\n3) Use the right channel\n" + "x".repeat(100),
    Array.from({ length: 20 }, (_, i) => `rule ${i}`).join("\n"),
    "Kurallar: hepsi burada: ikinci",
    "1. Be Respectful\nTreat every member kindly. No insults, hate speech, harassment, or discrimination of any kind.\n\n2. No Spam\nNo flooding.",
    "Be Respectful\nTreat every member kindly.\n\nNo Spam\nNo flooding.",
    "1. Saygılı ol. Hakaret, taciz, nefret söylemi, ayrımcılık ve tehdit kesinlikle yasaktır, uyarısız ban sebebidir.",
    "Herkese nazik davran, hakaret, nefret söylemi, taciz veya herhangi bir türde ayrımcılık kesinlikle yasaktır",
    "x".repeat(400),
    "1. A\n" + "uzun açıklama ".repeat(40),
  ];
  for (const text of texts) assert.deepEqual(c.parseLegacyText(text), s.parseLegacyText(text));
  for (const input of CASES) {
    const n = s.normalizeRules(input, { makeId: fixedIds() });
    if (!n.ok) continue;
    assert.equal(c.rulesToText(n.rules), s.rulesToText(n.rules));
    assert.equal(c.sameRules(n.rules, n.rules), true);
  }
  assert.equal(c.sameRules([{ id: "a", title: "x" }], [{ id: "a", title: "y" }]), s.sameRules([{ id: "a", title: "x" }], [{ id: "a", title: "y" }]));
});

const srv = (extra = {}) => ({ id: "s", rulesScreening: true, rules: [{ id: "aaaa", title: "Be kind", detail: "" }], rulesVersion: 1, rulesPending: true, myPermissions: { flags: {} }, ...extra });

t("rulesLockedFor mirrors the gate", () => {
  assert.equal(c.rulesLockedFor(srv()), true);
  assert.equal(c.rulesLockedFor(srv({ rulesPending: false })), false, "existing member");
  assert.equal(c.rulesLockedFor(srv({ rulesScreening: false })), false);
  assert.equal(c.rulesLockedFor(srv({ rules: [], rulesText: null })), false);
  assert.equal(c.rulesLockedFor(srv({ isOwner: true })), false);
  assert.equal(c.rulesLockedFor(srv({ myPermissions: { flags: { ADMINISTRATOR: true } } })), false);
  assert.equal(c.rulesLockedFor(srv({ myPermissions: { flags: { MANAGE_GUILD: true } } })), false);
  assert.equal(c.rulesLockedFor(srv({ myPermissions: { flags: { KICK_MEMBERS: true } } })), true);
  // Old payload (community gate).
  assert.equal(c.rulesLockedFor({ communityEnabled: true, rulesText: "Be kind", rulesAcceptedAt: null }), true);
  assert.equal(c.rulesLockedFor({ communityEnabled: true, rulesText: "Be kind", rulesAcceptedAt: "x" }), false);
  // Same verdict as the server model for the same facts.
  const row = { rules_screening: true, rules: [{ id: "aaaa", title: "Be kind", detail: "" }], rules_version: 1 };
  for (const [flags, bits] of [[{}, 0n], [{ MANAGE_GUILD: true }, 1n << 5n], [{ ADMINISTRATOR: true }, 1n << 3n], [{ KICK_MEMBERS: true }, 1n << 1n]]) {
    for (const pending of [true, false]) {
      assert.equal(c.rulesLockedFor(srv({ myPermissions: { flags }, rulesPending: pending })), s.gateLocked(row, { rules_pending: pending }, { bits }));
    }
  }
});

t("acceptance view permission parity", () => {
  assert.equal(c.canViewAcceptance(srv({ myPermissions: { flags: { KICK_MEMBERS: true } } })), s.canViewAcceptance({ bits: 1n << 1n }));
  assert.equal(c.canViewAcceptance(srv()), s.canViewAcceptance({ bits: 0n }));
  assert.equal(c.canEditRules(srv({ myPermissions: { flags: { KICK_MEMBERS: true } } })), false);
});

t("merge update, accept patch, editor helpers", () => {
  const a = c.mergeRulesUpdate(srv({ rulesPending: false }), { rulesVersion: 2, rules: [{ id: "bbbb", title: "New", detail: "" }] }, { reaccept: true });
  assert.equal(a.rulesPending, true);
  assert.equal(a.rulesVersion, 2);
  const owner = c.mergeRulesUpdate(srv({ isOwner: true, rulesPending: false }), { rulesVersion: 2 }, { reaccept: true });
  assert.equal(owner.rulesPending, false);
  assert.equal(c.acceptedPatch(srv(), { rulesAcceptedVersion: 1 }).rulesPending, false);
  assert.deepEqual(c.moveRule(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(c.moveRule(["a", "b"], 0, 5), ["a", "b"]);
  const drafts = c.draftsFrom([{ id: "aaaa", title: "Be kind", detail: "" }]);
  assert.equal(c.draftsDirty(drafts, [{ id: "aaaa", title: "Be kind", detail: "" }]), false);
  assert.equal(c.draftsDirty([...drafts, { id: "zzzz", title: "", detail: "" }], [{ id: "aaaa", title: "Be kind", detail: "" }]), false, "blank new row ignored");
  assert.equal(c.draftsDirty([{ ...drafts[0], title: "Be nice" }], drafts), true);
  assert.ok(c.ID_RE.test(c.newRuleId()));
  assert.equal(c.existingUnaffected({ memberCount: 129 }), 128);
});

console.log(`rulesScreening.selftest: ${n} groups ok`);
