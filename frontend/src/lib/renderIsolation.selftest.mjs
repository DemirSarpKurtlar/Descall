/**
 * Phone chat render isolation (Dec 2026, iOS "lags everywhere" pass).
 *
 * Measured with e2e/perf/renderCount.perf.cjs (iPhone glass, mock backend,
 * 1000-message DM): one keystroke renders only MessageComposer, but every
 * received message, presence change and peer typing toggle re-rendered closed
 * sheets that rebuilt a 300-friend list (GroupAddMemberSheet, NewCreateModal,
 * group rename / invite sheets, the GIF picker) and the whole composer (its
 * memo broke on props that were new every render). This test keeps those
 * memo breakers from coming back:
 *   - memoWhileClosed: closed -> closed skips, open / opening / closing render;
 *   - reuseUnchangedUsers: an unchanged roster keeps the array (no App render);
 *   - source guards for the props that broke MessageComposer's memo.
 *
 *   node src/lib/renderIsolation.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sameWhileClosed } from "./memoWhileClosed.js";
import { reuseUnchangedUsers, applyPresenceDelta } from "./onlineRoster.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const read = (p) => readFileSync(join(src, p), "utf8");

// --- memoWhileClosed -------------------------------------------------------
{
  const same = sameWhileClosed();
  const cb1 = () => {};
  const cb2 = () => {};
  // Closed and staying closed: any prop change is skipped.
  assert.equal(same({ open: false, onClose: cb1, friends: [1] }, { open: false, onClose: cb2, friends: [2] }), true);
  assert.equal(same({ open: null }, { open: undefined, group: { id: 1 } }), true);
  // Opening and closing always render (the exit animation starts from fresh props).
  assert.equal(same({ open: false, onClose: cb1 }, { open: true, onClose: cb1 }), false);
  assert.equal(same({ open: true, onClose: cb1 }, { open: false, onClose: cb1 }), false);
  // Open: plain shallow compare.
  assert.equal(same({ open: true, onClose: cb1, n: 1 }, { open: true, onClose: cb1, n: 1 }), true);
  assert.equal(same({ open: true, onClose: cb1 }, { open: true, onClose: cb2 }), false);
  assert.equal(same({ open: true, a: 1 }, { open: true }), false);
  const giphy = sameWhileClosed("isOpen");
  assert.equal(giphy({ isOpen: false, onClose: cb1 }, { isOpen: false, onClose: cb2 }), true);
  assert.equal(giphy({ isOpen: false }, { isOpen: true }), false);
}

// --- reuseUnchangedUsers ---------------------------------------------------
{
  const a = { id: "a", username: "a", status: "online" };
  const b = { id: "b", username: "b", status: "idle" };
  const prev = [a, b];
  // Same content in new objects: the previous array comes back.
  assert.equal(reuseUnchangedUsers(prev, [{ ...a }, { ...b }]), prev);
  // One change: a new array, the unchanged user keeps its object.
  const next = reuseUnchangedUsers(prev, [{ ...a }, { ...b, status: "online" }]);
  assert.notEqual(next, prev);
  assert.equal(next[0], a);
  assert.equal(next[1].status, "online");
  // Order change / someone left / someone new: new array, objects still shared.
  const swapped = reuseUnchangedUsers(prev, [{ ...b }, { ...a }]);
  assert.notEqual(swapped, prev);
  assert.equal(swapped[0], b);
  assert.equal(swapped[1], a);
  const left = reuseUnchangedUsers(prev, [{ ...a }]);
  assert.deepEqual(left, [a]);
  assert.equal(left[0], a);
  const c = { id: "c", status: "online" };
  assert.deepEqual(reuseUnchangedUsers(prev, [{ ...a }, { ...b }, c]), [a, b, c]);
  // A nested object that is new counts as a change (no deep compare).
  const withCos = { id: "d", cosmetics: { x: 1 } };
  const r = reuseUnchangedUsers([withCos], [{ id: "d", cosmetics: { x: 1 } }]);
  assert.notEqual(r[0], withCos);
  // Empty previous roster: the incoming list as is.
  const inc = [a];
  assert.equal(reuseUnchangedUsers([], inc), inc);
  assert.deepEqual(reuseUnchangedUsers(prev, []), []);
  // A presence delta that repeats the current status changes nothing.
  const normalize = (u) => ({ ...u });
  const merged = reuseUnchangedUsers(prev, applyPresenceDelta(prev, { up: [{ id: "b", username: "b", status: "idle" }] }, normalize));
  assert.equal(merged, prev);
}

// --- Source guards: what broke MessageComposer's memo ----------------------
{
  const app = read("App.jsx");
  assert.match(app, /reuseUnchangedUsers\(prevOnlineUsersRef\.current, incoming\)/, "App roster updates reuse unchanged users");
  for (const name of ["emitTypingDmStart", "emitTypingDmStop", "emitTypingGroupStart", "emitTypingGroupStop", "emitTypingChannelStart", "emitTypingChannelStop"]) {
    assert.match(app, new RegExp(`const ${name} = useCallback\\(`), `${name} is a stable callback (MessageComposer prop)`);
  }
  const chat = read("components/layout/ChatPanel.jsx");
  assert.doesNotMatch(chat, /\n\s+messages = \[\],/, "ChatPanel: no new [] default for messages (composer recentMessages)");
  assert.match(chat, /messages = NO_MESSAGES,/);
  const streak = read("components/streaks/DmStreakChat.jsx");
  assert.match(streak, /const pokePickerFn = useCallback\(/, "the composer's poke picker is a stable function");
  assert.doesNotMatch(streak, /const pokePicker = socket \? \(onSent\) =>/, "no inline poke picker per render");
  // useCallback must sit before the early return (hook order).
  assert.ok(streak.indexOf("const pokePickerFn = useCallback(") < streak.indexOf("if (!isFriend) return"), "pokePickerFn hook runs before the early return");

  const sheets = {
    "components/groups/GroupAddMemberSheet.jsx": "memoWhileClosed(GroupAddMemberSheet)",
    "components/groups/GroupRenameSheet.jsx": "memoWhileClosed(GroupRenameSheet)",
    "components/groups/GroupInviteModal.jsx": "memoWhileClosed(GroupInviteModal)",
    "components/friends/NewCreateModal.jsx": "memoWhileClosed(NewCreateModal)",
    "components/chat/GiphyPicker.jsx": 'memoWhileClosed(GiphyPicker, "isOpen")',
    "components/social/UserProfileModal.jsx": "memoWhileClosed(ProfileModalHost)",
  };
  for (const [file, wrap] of Object.entries(sheets)) {
    assert.ok(read(file).includes(`export default ${wrap};`), `${file} skips parent renders while closed`);
  }
  assert.match(read("components/chat/MessageComposer.jsx"), /export default memo\(MessageComposer\);/);
  assert.match(read("components/chat/MessageList.jsx"), /export default memo\(MessageList\);/);
}

console.log("renderIsolation selftest: ok");
