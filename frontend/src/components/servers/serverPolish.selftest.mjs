// Polish pass (Nov 2026): member menu fit, localized labels in the server UI.
// Run: node src/components/servers/serverPolish.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const members = read("ServerMembersPanel.jsx");
const roles = read("ServerRolesModal.jsx");
const invite = read("ServerInviteModal.jsx");
const svhTr = read("../../i18n/locales/svh.tr.js");

// The member menu opens at the pointer (keyboard / finger: under the row), measured after
// render and whenever a submenu opens, kept in the window (hooks/useContextMenuPlacement.js).
// Motion phase 3: `pop` opens it with a short scale + fade from the anchor corner.
assert.match(members, /useContextMenuPlacement\(menuRef, menu\?\.anchor, \{ enabled: Boolean\(menu\), pop: true, deps: \[menu\?\.member\?\.userId, roleSubmenu, timeoutSubmenu\] \}\);/);
assert.match(members, /setMenu\(\{ member, anchor: contextMenuAnchor\(e, e\.currentTarget, \{ touch: "rect" \}\) \}\);/);
assert.doesNotMatch(members, /const height = 420;/, "no guessed menu height");

// Timeout durations come from Intl in the UI language, never "60s" / "1w".
assert.doesNotMatch(members, /"60s"|"1w"|"5m"/);
assert.match(members, /formatNumber\(value, getLocale\(\), \{ style: "unit", unit, unitDisplay: "short" \}\)/);

// Permission names without a flat-locale key reuse the translated hub names.
assert.match(roles, /USE_APPLICATION_COMMANDS: "svh\.p_USE_APPLICATION_COMMANDS"/);
assert.match(roles, /CHANGE_NICKNAME: "svh\.p_CHANGE_NICKNAME"/);
assert.match(roles, /\{permLabel\(t, key\)\}/);

// A non-expiring invite reads "never expires", not "never".
assert.match(invite, /t\("Never expires"\)/);
assert.match(svhTr, /badgeAnn: "DUYURU"/);

// ---- Polish pass 2 (Nov 2026): server list, channel list, members, moderation, voice ----
const sidebar = read("ServersSidebar.jsx");
const moderation = read("ServerModerationModal.jsx");
const voicePanel = read("ServerVoicePanel.jsx");
const css = read("../../styles/servers.css");
const backendDir = join(here, "../../../backend");
const backendSrc = ["routes", "socket", "lib"].flatMap((d) =>
  readdirSync(join(backendDir, d)).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(backendDir, d, f), "utf8")));

// Every audit action the backend writes has a label (the log showed raw keys like CHANNEL_OVERRIDE_SET).
const written = new Set();
for (const text of backendSrc) {
  for (const m of text.matchAll(/action: (?:isSelf \? )?"([A-Z_]+)"(?: : "([A-Z_]+)")?/g)) {
    written.add(m[1]);
    if (m[2]) written.add(m[2]);
  }
}
assert.ok(written.size >= 25, `found ${written.size} audit actions`);
for (const action of written) {
  assert.match(moderation, new RegExp(`\\b${action}: "`), `audit label for ${action}`);
}
assert.match(moderation, /return ACTION_LABELS\[action\] \|\| "svoice\.audit\.other";/);
// Targets by name: members from the server, channels and roles from the open server.
assert.match(moderation, /export function auditTargetLabel\(log, server, deletedLabel = ""\)/);
assert.doesNotMatch(moderation, /actorName !== "User"/);
assert.match(read("../../../backend/routes/servers.js"), /targetDisplayName: target\.display_name \|\| null,/);

// Kick asks like Ban: destructive confirm plus an optional reason sent to the API.
assert.match(members, /message: t\("svoice\.kickPrompt", \{ name: member\._name \}\),[\s\S]{0,160}danger: true,/);
assert.match(members, /kickServerMember\(server\.id, member\.userId, String\(reason \|\| ""\)\.trim\(\) \|\| undefined\)/);
// Member menu groups: dividers before member management and before Kick / Ban.
assert.equal((members.match(/className="server-dropdown-divider" role="separator"/g) || []).length, 2);
// Hoisted role groups carry a count like "Online, 11".
assert.match(members, /count: membersInRole\.length,/);
assert.match(members, /t\("svoice\.roleCount", \{ role: section\.label, count: section\.count \}\)/);

// Voice occupants in the channel list show who streams or has the camera on.
assert.match(sidebar, /member\?\.isScreenSharing \? \(\s*<span className="server-voice-user-live"/);
assert.match(sidebar, /member\?\.cameraOn \? \(\s*<span className="server-voice-dot">\s*<Video size=\{11\} className="server-voice-user-cam"/);
// Draft C (Dec 2026): faces on the channel row, round state dots. The speaker gets the
// steady "Taslak 1" ring on the avatar, not a looping wave.
assert.match(sidebar, /className="server-voice-stack"/);
assert.match(sidebar, /server-voice-speak-ring\$\{speaking \? " is-active" : ""\}/);
assert.doesNotMatch(sidebar, /server-voice-eq/);
assert.doesNotMatch(sidebar, /aria-label=\{`\$\{label\} unread`\}/);
assert.doesNotMatch(sidebar, /title="…" aria-label="…"/);
// Reduced motion: server menus, sheets, modals and the voice room follow the system setting.
// Three roots: the open server, the server list, the desktop navigation (draft A) rail + column.
assert.equal((sidebar.match(/<MotionConfig reducedMotion="user">/g) || []).length, 3);
assert.match(voicePanel, /<MotionConfig reducedMotion="user">/);
assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.server-channels-loading-bar \{ animation: none; \}/);
assert.match(css, /\.server-channel-row-wrap:focus-within \.server-channel-row-actions,/);
// Phone voice tiles: avatar off the name pill; room below the floating header.
assert.match(css, /\.server-voice-grid:not\(\.is-1\):not\(\.is-rail\) \.server-voice-tile:not\(\.is-compact\) \.server-voice-tile-avatar \{\s*padding: 0 10px 54px;\s*zoom: 0\.78;/);
assert.match(css, /html\.glass-ui \.app-root\.g-shell\.in-conversation \.main-panel > \.server-voice-room \{[^}]*padding-top: var\(--g-conv-top, 64px\);/);

// New strings exist in all 7 locales with the same keys.
const svoiceKeys = (loc) => {
  const text = read(`../../i18n/locales/svoice.${loc}.js`);
  return [...text.matchAll(/^\s+"([A-Za-z_]+)":/gm)].map((m) => m[1]).sort().join(",");
};
const enKeys = svoiceKeys("en");
for (const key of ["unreadCount", "sharingScreen", "cameraOn", "roleCount", "kickPrompt", "MEMBER_TIMEOUT", "CHANNEL_OVERRIDE_SET", "other"]) {
  assert.ok(enKeys.split(",").includes(key), `svoice.${key}`);
}
for (const loc of ["tr", "de", "es", "fr", "pt-BR", "ru"]) assert.equal(svoiceKeys(loc), enKeys, `svoice.${loc} keys match en`);

console.log("serverPolish selftest ok");
