// Run: node frontend/src/lib/activityPick.selftest.mjs
// Games always win the shared activity, with a stable pick among several (lib/activityPick.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GAME_HELPER_EXES,
  SHIPPING_EXE_RE,
  isGameProcess,
  normalizeScan,
  scanIsUsable,
  pickActivity,
  prettyProcessName,
  resolveProcessEntry,
  runningGameExes,
} from './activityPick.js';
import { PROCESS_DB } from './processDatabase.js';

const here = dirname(fileURLToPath(import.meta.url));
const pick = (list, opts) => pickActivity(list, PROCESS_DB, opts)?.name ?? null;

// 1. A game beats every other kind, whatever the scanner order.
for (const other of ['spotify.exe', 'chrome.exe', 'code.exe', 'obs64.exe', 'steam.exe', 'epicgameslauncher.exe']) {
  assert.equal(pick([other, 'cs2.exe']), 'Counter-Strike 2', `${other} before the game`);
  assert.equal(pick(['cs2.exe', other]), 'Counter-Strike 2', `${other} after the game`);
}

// 2. A game the database cannot name (Unreal packaged binary) is still a game, named after
//    its own process, and beats the music player / browser next to it.
assert.equal(pick(['spotify.exe', 'chrome.exe', 'starstrike-win64-shipping.exe']), 'Starstrike');
assert.equal(pick(['Spotify.exe', 'STARSTRIKE-Win64-Shipping.exe']), 'STARSTRIKE', 'the process casing is kept');
assert.equal(pick(['spotify.exe', 'MyCoolGame-WinGDK-Shipping.exe']), 'MyCoolGame');
assert.equal(resolveProcessEntry('starstrike-win64-shipping.exe', PROCESS_DB).type, 'game');
assert.equal(resolveProcessEntry('starstrike-win64-shipping.exe', PROCESS_DB).generic, true);
assert.equal(prettyProcessName('dead_by_daylight'), 'Dead By Daylight');
// The shipping binary of a game the database knows by its stub uses that entry.
assert.equal(resolveProcessEntry('readyornot-win64-shipping.exe', PROCESS_DB).name, PROCESS_DB['readyornot.exe'].name);
assert.ok(SHIPPING_EXE_RE.test('x-win64-shipping.exe') && !SHIPPING_EXE_RE.test('shipping.exe') && !SHIPPING_EXE_RE.test('x-win64-debug.exe'));
assert.equal(resolveProcessEntry('unrealeditor.exe', PROCESS_DB), PROCESS_DB['unrealeditor.exe'] ?? null, 'the editor is not a shipping game');

// 3. A launcher that the database lists as a game never beats a real game, and alone it is a
//    launcher (no update hold for an idle launcher).
const launcherGames = Object.keys(PROCESS_DB).filter((k) => PROCESS_DB[k].type === 'game' && /launcher/.test(k));
assert.ok(launcherGames.length > 0, 'the database has launcher entries typed as games');
for (const l of launcherGames) {
  assert.equal(pick([l, 'cs2.exe']), 'Counter-Strike 2', l);
  assert.equal(resolveProcessEntry(l, PROCESS_DB).type, 'launcher', l);
  assert.equal(isGameProcess(l, PROCESS_DB), false, l);
}

// 4. Descall itself and its helpers are never the activity.
assert.equal(pick(['descall.exe', 'Descall Dev.exe', 'descall-capture-host.exe']), null);
assert.equal(pick(['descall.exe', 'spotify.exe']), PROCESS_DB['spotify.exe'].name);

// 5. Several games: foreground first, then the one already shown, then newest (list order).
const two = ['gta5.exe', 'cs2.exe']; // newest first
assert.equal(pick(two), 'GTA V', 'newest first without other hints');
assert.equal(pick(two, { foreground: 'cs2.exe' }), 'Counter-Strike 2', 'the game in front');
assert.equal(pick(two, { current: 'Counter-Strike 2' }), 'Counter-Strike 2', 'the shown game stays (no flapping)');
assert.equal(pick(two, { current: 'Counter-Strike 2', foreground: 'gta5.exe' }), 'GTA V', 'the front game beats the shown one');
// A non-game in front does not move the game pick.
assert.equal(pick(two, { current: 'Counter-Strike 2', foreground: 'chrome.exe' }), 'Counter-Strike 2');
assert.equal(pick(['chrome.exe', ...two], { foreground: 'chrome.exe' }), 'GTA V');
// Foreground on the stub counts for its shipping binary (same name).
assert.equal(pick(['gta5.exe', 'readyornot-win64-shipping.exe', 'readyornot.exe'], { foreground: 'readyornot.exe' }), PROCESS_DB['readyornot.exe'].name);
// The shown game left: the next one by order.
assert.equal(pick(['gta5.exe'], { current: 'Counter-Strike 2' }), 'GTA V');
// Same input, same answer (stable).
for (let i = 0; i < 5; i += 1) assert.equal(pick(['cs2.exe', 'gta5.exe', 'spotify.exe']), 'Counter-Strike 2');

// 6. Non-games keep TYPE_PRIORITY (music before browser), with the same tie-breaks.
assert.equal(pick(['chrome.exe', 'spotify.exe']), PROCESS_DB['spotify.exe'].name);
assert.equal(pick(['chrome.exe', 'firefox.exe'], { foreground: 'firefox.exe' }), PROCESS_DB['firefox.exe'].name);

// 7. Privacy filter: a game kept from friends lets the next shareable app through.
const noGames = (e) => e.type !== 'game';
assert.equal(pick(['cs2.exe', 'spotify.exe'], { keep: noGames }), PROCESS_DB['spotify.exe'].name);
assert.equal(pick(['starstrike-win64-shipping.exe'], { keep: (e) => e.name !== 'Starstrike' }), null, 'hidden by name');

// 8. Game signals for the shell: database games, Unreal binaries and anti-cheat services.
assert.deepEqual(runningGameExes(['spotify.exe', 'cs2.exe', 'X-Win64-Shipping.exe', 'easyanticheat.exe', 'cs2.exe'], PROCESS_DB), ['cs2.exe', 'x-win64-shipping.exe']);
for (const h of GAME_HELPER_EXES) assert.equal(isGameProcess(h, PROCESS_DB), true, h);
assert.equal(isGameProcess('spotify.exe', PROCESS_DB), false);
assert.equal(runningGameExes(Array.from({ length: 40 }, (_, i) => `g${i}-win64-shipping.exe`), PROCESS_DB).length, 16);

// 9. Scanner answers, old and new shape.
assert.equal(scanIsUsable(null), false);
assert.equal(scanIsUsable(undefined), false);
assert.equal(scanIsUsable({}), false);
assert.equal(scanIsUsable([]), true);
assert.equal(scanIsUsable({ names: [] }), true);
assert.deepEqual(normalizeScan(['a.exe']), { names: ['a.exe'], foreground: null });
assert.deepEqual(normalizeScan({ names: ['b.exe'], foreground: 'b.exe' }), { names: ['b.exe'], foreground: 'b.exe' });
assert.deepEqual(normalizeScan({ names: ['b.exe'], foreground: '' }), { names: ['b.exe'], foreground: null });
assert.deepEqual(normalizeScan(null), { names: [], foreground: null });

// 10. The anti-cheat list is the same in the Electron main process and the Rust shell.
const cjs = readFileSync(join(here, '../../electron/gameProcessRules.cjs'), 'utf8');
const rust = readFileSync(join(here, '../../../desktop/crates/descall-shell/src/game_procs.rs'), 'utf8');
for (const h of GAME_HELPER_EXES) {
  assert.ok(cjs.includes(`'${h}'`), `electron/gameProcessRules.cjs lists ${h}`);
  assert.ok(rust.includes(`"${h}"`), `game_procs.rs lists ${h}`);
}
assert.ok(cjs.includes(SHIPPING_EXE_RE.source), 'electron uses the same Unreal binary rule');

// 11. useActivity uses the pick (no first-match game rule left).
const hook = readFileSync(join(here, '../hooks/useActivity.js'), 'utf8');
assert.ok(hook.includes('pickActivity(') && !hook.includes('first game wins'), 'useActivity picks through activityPick');
assert.ok(/setGameBusy\?\.\(next, list\)/.test(hook), 'the game exe names go to the shell');

console.log('activityPick.selftest.mjs: ok');
