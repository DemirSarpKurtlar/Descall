// Localized server content (draft C): wherever a server or channel name is only SHOWN,
// it goes through serverDisplayName / channelDisplayName, so the official community
// server reads in the reader's language everywhere, not only in the sidebar.
// Type-to-confirm prompts (delete server, ownership transfer) keep the original name
// on purpose: the person has to type the real name.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, f), "utf8");

// 1. No t("...{name}...", { name: server.name }) in a server surface.
for (const f of readdirSync(here).filter((n) => n.endsWith(".jsx"))) {
  const src = read(f);
  const bad = src.match(/\{\s*name:\s*server\??\.name\b[^}]*\}/g);
  assert.equal(bad, null, `${f}: message shows the raw server name ${JSON.stringify(bad)}; use serverDisplayName(server)`);
}

// 2. Specific display-only spots.
const sidebar = read("ServersSidebar.jsx");
assert.match(sidebar, /<ConfirmLeaveDialog[\s\S]{0,80}serverName=\{serverDisplayName\(confirm\.server\)\}/, "leave confirm shows the localized name");
assert.match(sidebar, /<ConfirmNameDialog[\s\S]{0,160}serverName=\{confirm\.server\.name\}/, "type-to-confirm keeps the original name");
assert.match(sidebar, /<ServerRowContextMenu[\s\S]{0,200}title=\{serverDisplayName\(server\)\}/, "server row menu title is localized");
assert.match(read("OwnershipTransfer.jsx"), /o3\.leaveSub", \{ name: serverDisplayName\(server\) \}/, "owner leave sheet shows the localized name");

const voice = read("ServerVoicePanel.jsx");
assert.equal(/title=\{channel\?\.name/.test(voice), false, "voice room titles use channelDisplayName");
assert.match(voice, /serverName=\{serverDisplayName\(server\)\}/, "screen share quality panel gets the localized server name");

// Channel names: voice "Move to" menu, category menu title, delete confirm, create-channel
// category select, server settings channel pickers, channel permissions header.
for (const f of ["VoiceMemberContextMenu.jsx", "ServerSettingsModal.jsx", "ChannelPermissionsModal.jsx"]) {
  const src = read(f);
  const bad = src.match(/\{(c|ch|currentChannel|channel\?)\.name\}/g);
  assert.equal(bad, null, `${f}: shows a raw channel name ${JSON.stringify(bad)}; use channelDisplayName`);
}
assert.match(sidebar, /title=\{channelDisplayName\(node\)\}/, "category menu title is localized");
assert.match(sidebar, /Delete #\{name\}\? This cannot be undone\.", \{ name: channelDisplayName\(channel\) \}/, "channel delete confirm is localized");

// 3. Phone / iPad server hub: header, long-press menu, welcome / leave / owner sheets.
const hub = (f) => read(join("hub", f));
assert.match(hub("pagesHub.jsx"), /<div className="n">\{serverDisplayName\(server\)\}<\/div>/, "hub header name is localized");
assert.equal(/\{server\?\.name\}<\/div>/.test(hub("menus.jsx")), false, "hub long-press menu title is localized");
const sheets = hub("sheets.jsx");
// The rules gate is the shared rules card (rules screening draft A), named from serverDisplayName.
assert.match(sheets, /<RulesCard\b/, "hub rules gate renders the shared rules card");
assert.match(readFileSync(join(here, "rules", "RulesCard.jsx"), "utf8"), /const name = serverDisplayName\(server\)/, "rules card title shows the localized name");
for (const key of ["leaveTitle", "ownerSheetTitle"]) {
  assert.match(sheets, new RegExp(`f\\("${key}", \\{ server: serverDisplayName\\(server\\)`), `hub ${key} shows the localized name`);
}
assert.match(sheets, /confirmNameMatches\(name, server\?\.name\)/, "hub delete confirm still matches the original name");

console.log("serverDisplayNames.selftest ok");
