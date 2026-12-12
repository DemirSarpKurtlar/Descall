"use strict";

/**
 * Rules acceptance gate. Since the rules screening rework (Dec 2026, draft A "Kapıda kabul")
 * the rule lives in lib/rulesScreening: locked only when the server's rules_screening
 * switch is on, the member is not exempt (owner / ADMINISTRATOR / MANAGE_GUILD) and their
 * membership is rules_pending (set only for members who joined while the switch was on).
 * Before the migration the old community gate applies (community_enabled + rules_text +
 * no rules_accepted_at). Callers pass `resolved` / `membership` they already loaded so the
 * gate opens no extra query; the servers row is cached.
 */
const screening = require("./rulesScreening");

async function needsRulesAcceptance(supabase, serverId, userId, opts = {}) {
  return screening.needsRulesAcceptance(supabase, serverId, userId, opts);
}

module.exports = {
  needsRulesAcceptance,
  assertRulesAccepted: screening.assertRulesAccepted,
  rulesRequiredError: screening.rulesRequiredError,
};
