// node src/components/admin/reportCase.selftest.mjs
// Rapor iş akışı (3.4.0): Raporlar shows the case controls, the menu sits above
// the in-app admin panel, copy exists in both languages, phone targets 44pt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const reports = rd("./AdminReports.jsx");
const kase = rd("./ReportCase.jsx");
const css = rd("../../styles/report-case.css");
const menu = rd("../ui/GlassActionMenu.jsx");
const perms = rd("../../../backend/lib/adminPermissions.js");
const routes = rd("../../../backend/routes/adminPeople.js");

assert.match(reports, /<AssigneeButton group=\{g\} t=\{t\} onChanged=\{load\} \/>/);
assert.match(reports, /<CaseTimeline targetId=\{g\.targetId\}/);
assert.match(reports, /q\.set\("assignee", assignee\)/, "filter goes to the server");
assert.match(kase, /\/reports\/target\/\$\{encodeURIComponent\(group\.targetId\)\}\/assign/);
assert.match(kase, /\/reports\/target\/\$\{encodeURIComponent\(targetId\)\}\/notes/);
// The in-app admin shell is z-index 99998; the menu must open above it.
const z = Number(kase.match(/zIndex=\{(\d+)\}/)?.[1]);
assert.ok(z > 99998, "assign menu above the admin panel");
assert.match(menu, /align = "right"/, "GlassActionMenu keeps right alignment by default");
// Server: every workflow route is under /reports (section "reports").
for (const r of ["/reports/assignees", "/reports/target/:targetId/assign", "/reports/target/:targetId/notes"]) {
  assert.ok(routes.includes(`"${r}"`), `route ${r}`);
}
assert.match(perms, /\[\/\^\\\/reports\(\\\/\|\$\)\/, "reports"\]/, "reports paths need the Raporlar section");

const tr = rd("../../i18n/locales/tr.js");
const en = rd("../../i18n/locales/en.js");
for (const key of new Set([...(reports + kase).matchAll(/t\("admin\.(case\w+)"/g)].map((m) => m[1]))) {
  assert.ok(new RegExp(`"${key}":`).test(tr), `tr admin.${key}`);
  assert.ok(new RegExp(`"${key}":`).test(en), `en admin.${key}`);
}
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(kase + reports), "no emoji");
assert.match(css, /@media \(max-width: 720px\)[\s\S]*min-height: 44px/);
// Night bug hunt (Dec 2026):
// 1. A handled report showed the raw server state ("actioned", "dismissed") in every language.
assert.ok(!/>\{r\.status\}</.test(reports), "report state is never printed raw");
assert.match(reports, /t\(`admin\.reportStatus\.\$\{r\.status\}`\)/, "report state goes through admin.reportStatus.*");
for (const id of ["open", "actioned", "dismissed"]) {
  assert.ok(new RegExp(`"reportStatus": \\{[^}]*"${id}":`).test(tr), `tr admin.reportStatus.${id}`);
  assert.ok(new RegExp(`"reportStatus": \\{[^}]*"${id}":`).test(en), `en admin.reportStatus.${id}`);
}
// 2. Ctrl / Cmd + Enter in the case note box bypassed the disabled button and posted the note
//    twice when pressed again before the first answer: add() guards on an in-flight ref.
const addFn = kase.slice(kase.indexOf("const add = async"), kase.indexOf("return (", kase.indexOf("const add = async")));
assert.match(addFn, /if \(!body \|\| sending\.current\) return;\s*sending\.current = true;/, "one note per send");
assert.match(addFn, /finally \{\s*sending\.current = false;/, "the guard is released after the answer");
// 3. A failed timeline load kept its error after a successful refresh.
assert.match(kase, /\.then\(\(d\) => \{\s*setErr\(""\);/, "a good reload clears the old error");
// 4. "Bana ata" was offered on a case already assigned to me, and I was listed a second time by name.
assert.match(kase, /mine \? \[\] : \[\{ id: "me"/, "no 'assign to me' on my own case");
assert.match(kase, /a\.id !== group\.assigneeId && a\.id !== meId/, "the admin list never repeats me");
// 5. Reddet / Sustur / Yasakla / Dosyayı aç (.dossier-act) and the success line (.dossier-ok) had
//    no rules left after the dossier remake and rendered as bare text; 44 px on phones.
for (const cls of ["dossier-act", "dossier-act.amber", "dossier-act.red", "dossier-ok"]) {
  assert.ok(css.includes(`.reports-suite .${cls} {`), `report-case.css styles .${cls}`);
}
assert.match(css, /@media \(max-width: 720px\)[\s\S]*\.reports-suite \.dossier-act \{ min-height: 44px; \}/, "report buttons are 44 px on phones");
assert.match(reports, /className="dossier-act/, "AdminReports still uses the styled classes");
// 6. The "n açık · n toplam" rule (.report-group-id span) also hit the avatar initials.
const glass = rd("../../styles/admin-glass.css");
assert.ok(!/\.report-group-id span \{/.test(glass), "no bare descendant span rule inside the report header");
assert.match(glass, /\.report-group-id > div > span \{/, "only the count line is restyled");
console.log("reportCase.selftest: ok");
