// node src/lib/voiceMuteState.selftest.mjs
// Server voice mute / deafen as the buttons show it (owner report Dec 2026: "a moderator
// muted / deafened me, the buttons flip on screen but I cannot turn it off").
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  voiceMuteState,
  micLockReason,
  deafenLockReason,
  effectiveMicMuted,
  effectiveDeafened,
  lockedBy,
  lockedNoticeKey,
  lockedTipKey,
  micOnAfterLift,
  remoteVoiceSilenced,
} from "./voiceMuteState.js";
import { deriveVoiceSession } from "./userVoicePanel.js";
import { buildTrayState } from "./desktopTray.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(here, rel), "utf8");

// --- effective state: either layer turns the button off
assert.equal(effectiveMicMuted({}), false);
assert.equal(effectiveMicMuted({ selfMuted: true }), true);
assert.equal(effectiveMicMuted({ selfDeafened: true }), true, "self deafen takes the mic too");
assert.equal(effectiveMicMuted({ serverMuted: true }), true);
assert.equal(effectiveMicMuted({ serverDeafened: true }), true, "server deafen takes the mic too");
assert.equal(effectiveDeafened({ serverDeafened: true }), true);
assert.equal(effectiveDeafened({ selfDeafened: true }), true);
assert.equal(effectiveDeafened({ serverMuted: true }), false, "a mute never deafens");

// --- lock reasons
assert.equal(micLockReason({}), null);
assert.equal(micLockReason({ serverMuted: true, modMuted: true }), "moderator");
assert.equal(micLockReason({ serverMuted: true, afkChannel: true, modMuted: true }), "afk", "AFK channel wins");
assert.equal(micLockReason({ serverMuted: true, canSpeak: false }), "permission");
assert.equal(micLockReason({ serverMuted: true, modMuted: true, canSpeak: false }), "moderator");
assert.equal(micLockReason({ serverMuted: true }), "moderator", "unknown reason = moderator (old servers)");
assert.equal(micLockReason({ serverMuted: true, serverDeafened: true }), "deafen");
assert.equal(deafenLockReason({ serverDeafened: true }), "moderator");
assert.equal(deafenLockReason({ serverMuted: true }), null);
assert.equal(lockedBy("mic", { serverMuted: true }), "server");
assert.equal(lockedBy("mic", { selfMuted: true }), null, "a self mute is not a lock");
assert.equal(lockedBy("deafen", { serverDeafened: true }), "server");
assert.equal(lockedBy("deafen", { selfDeafened: true }), null);

// --- notices + tooltips
assert.equal(lockedNoticeKey("mic", {}), null, "unlocked: the toggle runs");
assert.equal(lockedNoticeKey("mic", { serverMuted: true, modMuted: true }), "svoice.unmuteServerMuted");
assert.equal(lockedNoticeKey("mic", { serverMuted: true, serverDeafened: true }), "svoice.unmuteServerDeafened");
assert.equal(lockedNoticeKey("mic", { serverMuted: true, afkChannel: true }), "svoice.unmuteAfk");
assert.equal(lockedNoticeKey("mic", { serverMuted: true, canSpeak: false }), "svoice.unmuteNoSpeak");
assert.equal(lockedNoticeKey("deafen", { serverDeafened: true }), "svoice.undeafenServerDeafened");
assert.equal(lockedNoticeKey("deafen", { serverMuted: true }), null, "self deafen still works under a server mute");
assert.equal(lockedTipKey("mic", { serverMuted: true, modMuted: true }), "svoice.lockedMicTip");
assert.equal(lockedTipKey("deafen", { serverDeafened: true }), "svoice.lockedDeafenTip");

// --- full view
const modMute = voiceMuteState({ serverMuted: true, modMuted: true });
assert.equal(modMute.micMuted, true);
assert.equal(modMute.micLocked, true);
assert.equal(modMute.micLockedBy, "moderator");
assert.equal(modMute.deafened, false);
assert.equal(modMute.deafenLocked, false);
const modDeaf = voiceMuteState({ serverMuted: true, serverDeafened: true, selfDeafened: false });
assert.equal(modDeaf.deafened, true, "the headphones button shows the server deafen (it showed the self state)");
assert.equal(modDeaf.deafenLocked, true);
assert.equal(modDeaf.selfDeafened, false, "the self choice is kept separately");
assert.equal(modDeaf.micLockedBy, "deafen");
const free = voiceMuteState({ selfMuted: true });
assert.equal(free.micLocked, false);
assert.equal(free.micTipKey, null);

// --- lift: back to what the user had
assert.equal(micOnAfterLift({ preLockMuted: false }), true, "talking before the lock: mic comes back");
assert.equal(micOnAfterLift({ preLockMuted: true }), false, "muted before the lock: stays muted");
assert.equal(micOnAfterLift({ preLockMuted: false, selfDeafened: true }), false, "self-deafened: the undeafen brings it back");
assert.equal(micOnAfterLift({ preLockMuted: false, canPublish: false }), false, "no SPEAK / stage audience");
assert.equal(micOnAfterLift({ preLockMuted: false, stillLocked: true }), false, "deafen lifted, mute still on");
assert.equal(micOnAfterLift({}), false, "unknown = stay muted");

// --- mesh receivers do not play a locked member (a patched client cannot talk through it)
assert.equal(remoteVoiceSilenced({ serverMuted: true }), true);
assert.equal(remoteVoiceSilenced({ serverDeafened: true }), true);
assert.equal(remoteVoiceSilenced({ muted: true }), false, "self mute is the sender's business");
assert.equal(remoteVoiceSilenced(null), false);

// --- bottom-left panel / tray / shortcuts read the same view
const svLocked = deriveVoiceSession({
  serverVoice: {
    isInVoice: true,
    muted: true,
    deafened: true,
    selfDeafened: false,
    serverMuted: true,
    serverDeafened: true,
    micLocked: true,
    deafenLocked: true,
    micLockedBy: "deafen",
    micLockTipKey: "svoice.lockedDeafenTip",
    deafenLockTipKey: "svoice.lockedDeafenTip",
  },
});
assert.equal(svLocked.muted, true);
assert.equal(svLocked.deafened, true);
assert.equal(svLocked.selfDeafened, false);
assert.equal(svLocked.micLocked, true);
assert.equal(svLocked.deafenLocked, true);
assert.equal(svLocked.deafenLockTipKey, "svoice.lockedDeafenTip");
// An older hook shape (deafened = self only) still reads a server deafen as deafened + locked.
const svOld = deriveVoiceSession({ serverVoice: { isInVoice: true, muted: true, deafened: false, serverMuted: true, serverDeafened: true } });
assert.equal(svOld.deafened, true);
assert.equal(svOld.deafenLocked, true);
assert.equal(svOld.micLocked, true);
const svFree = deriveVoiceSession({ serverVoice: { isInVoice: true, muted: false, deafened: false } });
assert.equal(svFree.micLocked, false);
assert.equal(svFree.deafenLocked, false);

const tray = buildTrayState({ voice: { inCall: true, micMuted: true, deafened: true, micLocked: true, deafenLocked: true } });
assert.equal(tray.micLocked, true);
assert.equal(tray.deafenLocked, true);
assert.equal(buildTrayState({ voice: { inCall: false, micLocked: true } }).micLocked, false, "no lock out of a call");

// --- the hook and the surfaces use it (source guards)
const hook = read("../hooks/useServerVoice.js");
assert.match(hook, /if \(serverDeafenedRef\.current\) \{\s*\/\/ A moderator deafened us/, "toggleDeafen refuses under a server deafen");
assert.match(hook, /if \(serverMutedRef\.current \|\| serverDeafenedRef\.current\) \{\s*\/\/ Locked by the server/, "toggleMute refuses under any lock");
assert.match(hook, /\(deafenedRef\.current \|\| serverMutedRef\.current \|\| serverDeafenedRef\.current\) && enabled\) return;/, "setMicEnabled (push to talk) never opens a locked mic");
assert.match(hook, /muted: muteView\.micMuted,/);
assert.match(hook, /deafened: muteView\.deafened,/);
assert.match(hook, /selfDeafened: deafened,/);
assert.match(hook, /restoreMicAfterLift\(\);/);
assert.match(hook, /remoteSilencedRef\.current\.has\(String\(userId\)\)/, "receivers mute a locked member's audio element");
const uvp = read("../components/layout/UserVoicePanel.jsx");
assert.match(uvp, /if \(micLocked\) hook\?\.toggleMute\?\.\(\);/);
assert.match(uvp, /if \(!deafenLocked\) writeDeafenPref\(!selfDeafened\);/, "a server deafen is never saved as the user's preference");
assert.match(uvp, /<VoiceLockBadge/);
const dock = read("../components/servers/ServerVoicePanel.jsx");
assert.match(dock, /serverVoice\.micLocked \? " is-locked" : ""/);
assert.match(dock, /serverVoice\.deafenLocked \? " is-locked" : ""/);
const menu = read("../components/servers/VoiceMemberContextMenu.jsx");
assert.match(menu, /role="menuitemcheckbox"\s*aria-checked=\{Boolean\(user\.serverMuted\)\}/);
assert.match(menu, /role="menuitemcheckbox"\s*aria-checked=\{Boolean\(user\.serverDeafened\)\}/);
const trayCore = read("../../public/tray-menu/tray-menu-core.js");
assert.match(trayCore, /enabled: !micLockLabel,/);
assert.match(trayCore, /enabled: !deafenLockLabel,/);

// --- strings in every live locale, no emoji
const locales = ["en", "tr", "de", "es", "fr", "pt-BR", "ru"];
const keys = ["unmuteServerMuted", "unmuteServerDeafened", "undeafenServerDeafened", "lockedMicTip", "lockedDeafenTip", "serverDeafened", "muteLifted", "deafenLifted"];
for (const loc of locales) {
  const mod = await import(`../i18n/locales/svoice.${loc}.js`);
  const table = Object.values(mod).find((v) => v && typeof v === "object");
  for (const k of keys) {
    assert.equal(typeof table[k], "string", `svoice.${loc} ${k}`);
    assert.ok(table[k].length > 3, `svoice.${loc} ${k} empty`);
    assert.equal(/\p{Extended_Pictographic}/u.test(table[k]), false, `svoice.${loc} ${k} has an emoji`);
  }
  const shell = JSON.parse(read(`../../electron/i18n/${loc}.json`));
  for (const k of ["micLocked", "deafenLocked"]) {
    assert.equal(typeof shell.tray?.[k], "string", `electron ${loc} tray.${k}`);
    assert.equal(typeof shell.overlay?.[k], "string", `electron ${loc} overlay.${k}`);
  }
}
const tr = (await import("../i18n/locales/svoice.tr.js"));
assert.match(Object.values(tr).find((v) => v && typeof v === "object").lockedMicTip, /^Sunucu tarafından susturuldun/);

console.log("voiceMuteState selftest ok");
