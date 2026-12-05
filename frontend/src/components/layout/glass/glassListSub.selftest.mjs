// node src/components/layout/glass/glassListSub.selftest.mjs
// iPhone glass list header: the subtitle under the large title is ONE line
// (white-space: nowrap; the Calls filter chips sit at a fixed offset under it).
// The Calls tab used the long desktop hero sentence, cut with an ellipsis at
// 390 px in de / es / pt-BR / ru. Every live locale's subtitle must stay short.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { phrases as de } from "../../../i18n/locales/de.js";
import { phrases as es } from "../../../i18n/locales/es.js";
import { phrases as fr } from "../../../i18n/locales/fr.js";
import { phrases as ptBR } from "../../../i18n/locales/pt-BR.js";
import { phrases as ru } from "../../../i18n/locales/ru.js";
import { TR_UI_AUDIT_LOW } from "../../../i18n/locales/trUiAuditLow.js";

const sidebar = readFileSync(new URL("../ServerSidebar.jsx", import.meta.url), "utf8");
const m = sidebar.match(/sub=\{activeView === "calls" \? t\("([^"]+)"\)/);
assert.ok(m, "ServerSidebar passes a calls subtitle to GlassListHeader");
const key = m[1];
assert.notEqual(key, "Call your friends quickly or go back to your recent calls.", "calls subtitle is not the long desktop hero sentence");

// ~13px SF / Inter: 40 characters is about 280 px, under the 335 px a
// 375 pt iPhone leaves between the 20 px margins.
const MAX = 40;
const all = { en: key, tr: TR_UI_AUDIT_LOW[key], de: de[key], es: es[key], fr: fr[key], "pt-BR": ptBR[key], ru: ru[key] };
for (const [loc, text] of Object.entries(all)) {
  assert.ok(typeof text === "string" && text.trim(), `${loc}: "${key}" is translated`);
  assert.ok(text.length <= MAX, `${loc}: calls subtitle fits one line (${text.length} > ${MAX}): ${text}`);
}

const css = readFileSync(new URL("../../../styles/glass/shell.css", import.meta.url), "utf8");
assert.match(css, /html\.glass-ui \.g-large-title small \{[^}]*white-space: nowrap/, "subtitle is still single-line in the glass shell");

console.log("glassListSub selftest ok");
