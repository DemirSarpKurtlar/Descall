'use strict';

/**
 * Main-process game detection for the update holds (Dec 2026, owner report: ping rose in
 * games because the app updated itself during play). The renderer's activity scan reports a
 * running game (game:set-busy), but at a cold start there is no renderer yet: the splash
 * update gate used to check and download a release while a game was already open. Main
 * therefore recognises a game from the process list itself:
 *  - an Unreal Engine packaged binary (`<Game>-Win64-Shipping.exe`), same rule as
 *    src/lib/activityPick.js;
 *  - an anti-cheat service that runs only while a protected game is open;
 *  - every game exe the renderer reported before (userData/known-games.json), so a game
 *    that is only in the renderer's process database is known here after the first time.
 * Pure helpers; main.cjs owns the file and the scan. The Rust shell has the same rules in
 * descall_shell::game_procs (src/lib/activityPick.selftest.mjs compares the lists).
 */

const SHIPPING_EXE_RE = /^(.+?)-(win64|wingdk|win32)-shipping\.exe$/;

const GAME_HELPER_EXES = Object.freeze([
  'easyanticheat.exe',
  'easyanticheat_eos.exe',
  'beservice.exe',
  'beservice_x64.exe',
]);

/** Most remembered game exes; the oldest go first. */
const MAX_KNOWN_GAMES = 200;
const KNOWN_GAMES_FILE = 'known-games.json';

/** Lowercase `name.exe` (no path, no control characters, <= 128 chars) or null. */
function sanitizeExeName(value) {
  const s = String(value == null ? '' : value).trim().toLowerCase();
  if (!s || s.length > 128 || !s.endsWith('.exe')) return null;
  if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(s)) return null;
  return s;
}

/** Previous list + newly reported names: unique, newest last, capped. */
function mergeKnownGames(previous, added, max = MAX_KNOWN_GAMES) {
  const out = [];
  for (const v of [...(Array.isArray(previous) ? previous : []), ...(Array.isArray(added) ? added : [])]) {
    const s = sanitizeExeName(v);
    if (!s) continue;
    const at = out.indexOf(s);
    if (at !== -1) out.splice(at, 1);
    out.push(s);
  }
  return out.length > max ? out.slice(out.length - max) : out;
}

function isGameExe(name, known) {
  const s = sanitizeExeName(name);
  if (!s) return false;
  if (GAME_HELPER_EXES.includes(s) || SHIPPING_EXE_RE.test(s)) return true;
  return Boolean(known && (known instanceof Set ? known.has(s) : known.includes(s)));
}

/** The first running process that says a game is open, or null. */
function findRunningGame(names, known) {
  const set = known instanceof Set ? known : new Set(Array.isArray(known) ? known : []);
  for (const n of names || []) {
    if (isGameExe(n, set)) return String(n).toLowerCase();
  }
  return null;
}

/** known-games.json body -> list (anything malformed reads as empty). */
function parseKnownGames(text) {
  try {
    const v = JSON.parse(String(text || ''));
    return mergeKnownGames([], Array.isArray(v?.games) ? v.games : []);
  } catch (_) {
    return [];
  }
}

function serializeKnownGames(list) {
  return JSON.stringify({ games: mergeKnownGames([], list) });
}

module.exports = {
  SHIPPING_EXE_RE,
  GAME_HELPER_EXES,
  MAX_KNOWN_GAMES,
  KNOWN_GAMES_FILE,
  sanitizeExeName,
  mergeKnownGames,
  isGameExe,
  findRunningGame,
  parseKnownGames,
  serializeKnownGames,
};
