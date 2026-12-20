/**
 * Which running app is "the" activity (Dec 2026, owner report: with a game and another app
 * open, friends often saw the other app; games must always win). Pure, shared by
 * hooks/useActivity.js and its selftest.
 *
 * Why games lost before:
 *  - A game missing from the process database was invisible, so the next known app (music
 *    player, browser, editor) won. Many current games run as an Unreal Engine binary named
 *    `<Game>-Win64-Shipping.exe` (the database mostly lists the small `<game>.exe` stub, and
 *    some popular titles can never be listed by name in our sources). Such a binary is a game
 *    by itself; its name comes from the process, never from our copy.
 *  - The first game of the scanner's list won, and that order is arbitrary (Electron:
 *    tasklist order, Rust shell: alphabetical). A launcher listed as a game (`*launcher.exe`)
 *    or a game left open in the background could beat the game being played.
 *
 * Order now: a game always beats every other kind; among games the one in front (foreground
 * window) first, then the one already shown (no flapping between two open games), then the
 * most recently started (the scanner lists newest first when it can). Other apps keep the
 * TYPE_PRIORITY order with the same tie-breaks.
 */
import { TYPE_PRIORITY } from './activityTypePriority.js';

/** Unreal Engine packaged game binary (also the Game Development Kit build). */
export const SHIPPING_EXE_RE = /^(.+?)-(win64|wingdk|win32)-shipping\.exe$/;

/**
 * Anti-cheat services that run only while a protected game is open. They say "a game runs"
 * (update holds) but never name an activity. Kept in step with
 * electron/gameProcessRules.cjs and descall_shell::game_procs (selftests compare them).
 */
export const GAME_HELPER_EXES = Object.freeze([
  'easyanticheat.exe',
  'easyanticheat_eos.exe',
  'beservice.exe',
  'beservice_x64.exe',
]);

/** Descall itself and helpers that are never anyone's activity. */
export const NEVER_ACTIVITY_EXES = new Set([
  'descall.exe',
  'descall dev.exe',
  'descall-capture-host.exe',
  'descallsetup.exe',
  'descallmigrator.exe',
  'unrealcefsubprocess.exe',
  'crashreportclient.exe',
]);

const LAUNCHER_RE = /launcher/;

/** "my_cool-game" -> "My Cool Game"; keeps a mixed-case stem as it came. */
export function prettyProcessName(stem) {
  const raw = String(stem || '').trim();
  if (!raw) return '';
  const words = raw.split(/[\s_.]+/).filter(Boolean);
  if (raw !== raw.toLowerCase()) return words.join(' ');
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/**
 * Database entry for one process (lowercase exe name), or null. `extra` = Descall+ extra games.
 * A `*-Win64-Shipping.exe` binary uses the entry of its `<stem>.exe` when that is a game,
 * otherwise it is a game named after the process. A game entry whose exe is a launcher is a
 * launcher (it never beats a real game).
 */
export function resolveProcessEntry(proc, db, extra = null) {
  const raw = String(proc || '').trim();
  const lc = raw.toLowerCase();
  if (!lc || NEVER_ACTIVITY_EXES.has(lc)) return null;
  const known = (db && db[lc]) || (extra && extra[lc]) || null;
  if (known) {
    if (known.type === 'game' && LAUNCHER_RE.test(lc)) return { ...known, type: 'launcher' };
    return known;
  }
  const m = SHIPPING_EXE_RE.exec(lc);
  if (!m) return null;
  const base = (db && db[`${m[1]}.exe`]) || (extra && extra[`${m[1]}.exe`]) || null;
  if (base && base.type === 'game') return base;
  // The scanner may keep the process's own casing ("MyGame-Win64-Shipping.exe"): show that.
  const name = prettyProcessName(raw.slice(0, m[1].length));
  if (!name) return null;
  return { name, type: 'game', category: 'game', icon: null, generic: true };
}

/** A process that says a game runs (database game, Unreal binary or anti-cheat service). */
export function isGameProcess(proc, db, extra = null) {
  const lc = String(proc || '').toLowerCase();
  if (GAME_HELPER_EXES.includes(lc)) return true;
  return resolveProcessEntry(lc, db, extra)?.type === 'game';
}

/** Lowercase exe names of the running games (for the desktop shell's update hold), max 16. */
export function runningGameExes(processList, db, extra = null) {
  const out = [];
  for (const proc of processList || []) {
    const lc = String(proc || '').toLowerCase();
    if (!lc || out.includes(lc)) continue;
    if (GAME_HELPER_EXES.includes(lc)) continue; // a signal, not something to learn
    if (resolveProcessEntry(lc, db, extra)?.type === 'game') out.push(lc);
    if (out.length >= 16) break;
  }
  return out;
}

function typeRank(type) {
  const i = TYPE_PRIORITY.indexOf(type);
  return i === -1 ? 999 : i;
}

/**
 * The activity among the running processes, or null.
 * @param {string[]} processList scanner order (newest first when the scanner can tell)
 * @param {object} db PROCESS_DB
 * @param {object} [opts]
 * @param {(entry) => boolean} [opts.keep] privacy filter (activityShareable)
 * @param {object} [opts.extra] Descall+ extra games
 * @param {string|null} [opts.foreground] exe name of the foreground window's process
 * @param {string|null} [opts.current] appName shown right now
 * @param {object} [opts.blocklist] Set of exe names to ignore
 */
export function pickActivity(processList, db, opts = {}) {
  const { keep = null, extra = null, foreground = null, current = null, blocklist = null } = opts;
  const front = foreground ? String(foreground).toLowerCase() : null;
  const seen = new Set();
  const candidates = [];
  (processList || []).forEach((proc, order) => {
    const lc = String(proc || '').toLowerCase();
    if (!lc || seen.has(lc)) return;
    seen.add(lc);
    if (blocklist && blocklist.has(lc)) return;
    const entry = resolveProcessEntry(proc, db, extra);
    if (!entry) return;
    if (keep && !keep(entry)) return;
    candidates.push({ ...entry, exe: lc, order });
  });
  if (!candidates.length) return null;
  // The foreground process counts for every exe of the same app (stub + shipping binary).
  const frontName = front ? candidates.find((c) => c.exe === front)?.name ?? null : null;
  const tier = (c) => (frontName != null && c.name === frontName ? 0 : current != null && c.name === current ? 1 : 2);
  candidates.sort((a, b) => (typeRank(a.type) - typeRank(b.type)) || (tier(a) - tier(b)) || (a.order - b.order));
  return candidates[0];
}

/**
 * Scanner answer, old or new shape: a plain list (older shells) or
 * `{ names, foreground }` (scanProcessDetails, names newest first).
 */
/** True when a scanProcessDetails answer carries a name list (array or { names }). */
export function scanIsUsable(raw) {
  return Array.isArray(raw) || Boolean(raw && typeof raw === 'object' && Array.isArray(raw.names));
}

export function normalizeScan(raw) {
  if (Array.isArray(raw)) return { names: raw.map(String), foreground: null };
  if (raw && typeof raw === 'object' && Array.isArray(raw.names)) {
    const fg = typeof raw.foreground === 'string' && raw.foreground ? raw.foreground : null;
    return { names: raw.names.map(String), foreground: fg };
  }
  return { names: [], foreground: null };
}
