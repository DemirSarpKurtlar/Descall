// Member count under a server name (sidebar header, invite / vanity landing, join modal,
// chat header): a brand-new server has one member, and English read "1 members".
// Every live locale must pick the singular form for 1.
import assert from "node:assert/strict";
import { formatMessage } from "../../i18n/message.js";
import { intlTag } from "../../i18n/registry.js";

const KEY = "{count} members";
const want = {
  en: ["1 member", "2 members"],
  tr: ["1 üye", "2 üye"],
  de: ["1 Mitglied", "2 Mitglieder"],
  es: ["1 miembro", "2 miembros"],
  fr: ["1 membre", "2 membres"],
  "pt-BR": ["1 membro", "2 membros"],
  ru: ["1 участник", "2 участника"],
};
for (const [id, [one, two]] of Object.entries(want)) {
  const mod = await import(`../../i18n/locales/${id}.js`);
  const phrases = mod.phrases || mod.default?.phrases;
  const msg = phrases?.[KEY];
  assert.ok(msg, `${id}: "${KEY}" is translated`);
  assert.equal(formatMessage(msg, { count: 1 }, intlTag(id)), one, `${id}: count 1`);
  assert.equal(formatMessage(msg, { count: 2 }, intlTag(id)), two, `${id}: count 2`);
}
console.log("serverMemberCount.selftest ok (7 locales)");
