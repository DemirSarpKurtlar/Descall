// node src/lib/channelSettingsTabs.selftest.mjs
// Channel settings window: tabs swap the right pane inside ONE window (owner report, Dec 2026).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { CHANNEL_SETTINGS_TABS, nextChannelSettingsTab } from "./channelSettingsTabs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(path.join(here, p), "utf8");

assert.deepEqual([...CHANNEL_SETTINGS_TABS], ["overview", "perms", "temp", "delete"]);
assert.equal(nextChannelSettingsTab("temp", "overview"), "overview");
assert.equal(nextChannelSettingsTab("overview", "perms"), "perms");
assert.equal(nextChannelSettingsTab("perms", "perms"), "perms");
assert.equal(nextChannelSettingsTab("perms", "nope"), "perms");
assert.equal(nextChannelSettingsTab("bogus", "bogus"), "temp");
assert.equal(nextChannelSettingsTab("perms", "temp", { canLeave: () => false }), "perms", "unsaved edits keep the pane");
assert.equal(nextChannelSettingsTab("perms", "temp", { canLeave: () => true }), "temp");

// The window: the tab menu swaps a pane, it never closes the window to open another modal.
const win = read("../components/servers/tempRooms/TempCreatorSettings.jsx");
assert.match(win, /renderPane\(tab, \{ close: closeWindow, back: goBack, guardRef/, "panes render inside the window");
assert.match(win, /data-window-id=\{windowIdRef\.current\}/, "the window carries a stable id");
assert.match(win, /useEscapeClose\(closeWindow\)/, "Esc goes through the unsaved guard");

// The sidebar hands the window its panes instead of closing it and opening other modals.
const side = read("../components/servers/ServersSidebar.jsx");
const block = side.slice(side.indexOf("const renderTempSettings"), side.indexOf("const renderOpenServerOverlays"));
assert.ok(block.length > 0, "renderTempSettings found");
assert.match(block, /renderPane=\{/, "the sidebar passes renderPane");
assert.doesNotMatch(block, /setTempSettingsFor\(null\);\s*setChannel(Modal|Access)\(/, "a tab press never closes the window to open another modal");
assert.match(block, /ChannelFormModal[\s\S]*embedded/, "Genel bakış = the embedded channel form");
assert.match(block, /ChannelPermissionsModal[\s\S]*embedded/, "İzinler = the embedded permissions");
assert.match(block, /ChannelDeletePane/, "Kanalı sil = the delete pane");

// Embedded panes do not trap focus, autofocus a field or portal themselves.
const perms = read("../components/servers/ChannelPermissionsModal.jsx");
assert.match(perms, /useModalFocus\(!embedded, dialogRef\)/);
assert.match(perms, /guardRef\.current = fn/);
const form = side.slice(side.indexOf("function ChannelFormModal"), side.indexOf("function ConfirmDeleteChannelDialog"));
assert.match(form, /useModalFocus\(!embedded, formRef\)/);
assert.match(form, /autoFocus=\{!embedded\}/);

console.log("channelSettingsTabs selftest ok");
