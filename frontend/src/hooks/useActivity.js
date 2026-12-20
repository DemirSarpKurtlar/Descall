import { useState, useEffect, useRef, useCallback } from 'react';
import { hasDesktopBridge } from "../lib/desktopShell.js";
import { normalizeScan, scanIsUsable, pickActivity, resolveProcessEntry, runningGameExes, GAME_HELPER_EXES } from '../lib/activityPick';
// Descall+ game_status: extra game list for members only (null for everyone else).
import { premiumProcessEntries } from '../premium/gaming/extraGames.js';
import { getToken } from '../lib/storage';
import { apiBase } from '../lib/nodeRouting';
import { fetchFriendPresence, createPresenceHydrator } from '../lib/friendPresenceBatch';
import { createEventBatch, applyActivityEvents } from '../lib/socketBatch';
import { mergePresenceSnapshot, prunePresence } from '../lib/presenceMerge';
import {
  closeActivityScan,
  groupActivitySessions,
  shouldLogSession,
  stepActivityScan,
} from '../../backend/lib/activitySessions.mjs';
// Ayarlar › Gizlilik: the same rules the server applies (kinds, "never share" list).
import { activityShareable, normalizeHiddenApps } from '../../backend/lib/privacyRules.mjs';

// 3.7.15 idle CPU: every scan spawns tasklist.exe (+ conhost) on Windows; 10 s plus every
// focus was a steady cost. 30 s is well inside SESSION_GAP_MS, so sessions are unchanged.
const SCAN_INTERVAL_MS    = 30_000;
const DESCALL_APP_NAME    = 'Descall';
const SETTINGS_STORAGE_KEY  = 'descall_activity_settings';
const MANUAL_STORAGE_KEY    = 'descall_manual_status';
const isElectron = hasDesktopBridge();

// The process database (~128 KB) is only needed by the Electron scan: load it on demand
// so web and iOS never download it. Session logging only runs after a scan, by which
// time the module is loaded; until then PROCESS_DB reads as empty (same fallbacks).
let processDb = null;
let processDbPromise = null;
function loadProcessDb() {
  if (!processDbPromise) {
    processDbPromise = import('../lib/processDatabase').then(
      (m) => { processDb = m; return m; },
      (err) => { processDbPromise = null; throw err; },
    );
  }
  return processDbPromise;
}
const currentProcessDb = () => processDb?.PROCESS_DB || {};

const DEFAULT_SETTINGS = {
  privacy: 'friends',
  show_game_activity: true,
  show_app_activity: true,
  show_browser: false,
  show_descall_time: true,
  hidden_apps: [],
};

function loadStoredSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function persistSettings(s) {
  try { localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(s)); } catch {}
}

function loadStoredManual() {
  try {
    const raw = localStorage.getItem(MANUAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.displayName) return null;
    // If it had an expiry, check whether it's already passed
    if (parsed.expiresIn && parsed.startedAt) {
      const msMap = { '1h': 3_600_000, '4h': 14_400_000 };
      const ttl = msMap[parsed.expiresIn];
      if (ttl && Date.now() - new Date(parsed.startedAt).getTime() >= ttl) {
        localStorage.removeItem(MANUAL_STORAGE_KEY);
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

function persistManual(override) {
  try {
    if (override) localStorage.setItem(MANUAL_STORAGE_KEY, JSON.stringify(override));
    else localStorage.removeItem(MANUAL_STORAGE_KEY);
  } catch {}
}

const JUNK_ACTIVITY_NAMES = new Set([
  'Command Prompt',
  'PowerShell',
  'Windows Terminal',
  'File Explorer',
  'Explorer',
  'Notepad',
]);

function isJunkResolvedEntry(entry) {
  if (!entry) return false;
  if (entry.category === 'terminal') return true;
  return JUNK_ACTIVITY_NAMES.has(entry.name);
}

function isJunkHistoryRow(row) {
  if (!row) return false;
  const fields = [row.app_name, row.display_name];
  return fields.some((value) => {
    if (!value) return false;
    const raw = String(value);
    if (/notepad\+\+/i.test(raw)) return false;
    const s = raw.toLowerCase();
    if (s.includes('command prompt')) return true;
    if (s.includes('powershell')) return true;
    if (s.includes('windows terminal')) return true;
    if (s.includes('file explorer')) return true;
    if (s.includes('calculator')) return true;
    if (s.includes('cmd.exe')) return true;
    if (s.includes('explorer.exe')) return true;
    if (/\bnotepad\b/i.test(raw)) return true;
    if (/\bexplorer\b/i.test(raw) && !/explorerpatcher/i.test(raw)) return true;
    return false;
  });
}

function filterHistory(list) {
  return groupActivitySessions((list || []).filter((row) => !isJunkHistoryRow(row)));
}

/** Every known app / game running right now (unique by name), for the "never share" picker. */
function resolveRunning(processList, { PROCESS_DB, PROCESS_BLOCKLIST }) {
  const extra = premiumProcessEntries(PROCESS_DB);
  const byName = new Map();
  for (const proc of processList || []) {
    const lc = String(proc).toLowerCase();
    if (PROCESS_BLOCKLIST.has(lc)) continue;
    const entry = resolveProcessEntry(proc, PROCESS_DB, extra);
    if (!entry || isJunkResolvedEntry(entry)) continue;
    if (!byName.has(entry.name)) byName.set(entry.name, { name: entry.name, type: entry.type });
  }
  return [...byName.values()];
}

/**
 * Resolve the detected app from running process names (lib/activityPick.js): a game always
 * wins; among games the one in front, then the one already shown, then the newest.
 */
function resolveActivity(processList, { PROCESS_DB, PROCESS_BLOCKLIST }, keep = null, { foreground = null, current = null } = {}) {
  const extra = premiumProcessEntries(PROCESS_DB);
  const top = pickActivity(processList, PROCESS_DB, {
    extra,
    blocklist: PROCESS_BLOCKLIST,
    foreground,
    current,
    keep: (e) => !isJunkResolvedEntry(e) && (!keep || keep(e)),
  });
  if (!top) return null;
  return {
    appName:     top.name,
    appType:     top.type,
    displayName: buildDisplayName(top),
    category:    top.category,
    icon:        top.icon,
  };
}

let lastGameReport = null;
/**
 * Tell the desktop shell whether a game runs (only on change). `exes` = the running games'
 * exe names: the shell remembers them, so a later cold start already knows a game is open
 * before this page has scanned (no update check / download under the player).
 */
export function reportGameRunning(running, exes = []) {
  const next = Boolean(running);
  const list = next ? [...new Set((exes || []).map((e) => String(e).toLowerCase()))].sort().slice(0, 16) : [];
  const key = `${next}|${list.join('\u0001')}`;
  if (key === lastGameReport) return;
  lastGameReport = key;
  try { window.electronAPI?.setGameBusy?.(next, list); } catch { /* older desktop build */ }
}

function buildDisplayName({ type, name }) {
  if (type === 'game')         return `Playing ${name}`;
  if (type === 'music')        return `Listening to ${name}`;
  if (type === 'browser')      return `Browsing with ${name}`;
  if (type === 'dev')          return `Coding in ${name}`;
  if (type === 'creative')     return `Creating in ${name}`;
  if (type === 'communication') return `Using ${name}`;
  if (type === 'media')        return `Watching with ${name}`;
  if (type === 'launcher')     return `In ${name}`;
  return `Using ${name}`;
}

export function useActivity({ socket, me, friends = [] }) {
  const [manualOverride, setManualOverride]   = useState(loadStoredManual);
  const [currentActivity, setCurrentActivity] = useState(() => {
    const m = loadStoredManual();
    return m
      ? { appName: 'manual', appType: 'manual', displayName: m.displayName, startedAt: m.startedAt, icon: null }
      : null;
  });
  const [friendPresence, setFriendPresence]   = useState({});
  const [history, setHistory]                 = useState([]);
  // UI audit #91: the history list shows skeleton rows until the first load settles.
  const [historyLoaded, setHistoryLoaded]     = useState(false);
  const [settings, setSettings]               = useState(loadStoredSettings);
  // Gizlilik: the server says whether the "never share" list and the "servers" audience
  // exist yet (migration 20261130g). Unknown until the settings load.
  const [settingsReady, setSettingsReady]     = useState(null);
  // What this device detects right now, shared or not (the Gizlilik preview explains why
  // something is not shown) and every known app open now (the "never share" picker).
  const [detectedActivity, setDetectedActivity] = useState(null);
  const [runningApps, setRunningApps]         = useState([]);

  const scanStateRef      = useRef({ active: null, paused: null });
  const lastDetectedRef   = useRef(null);
  const manualRef         = useRef(manualOverride);
  const focusStartRef     = useRef(null);
  const focusAccumRef     = useRef(0);
  const manualTimerRef    = useRef(null);
  const scanIntervalRef   = useRef(null);
  const scanAndEmitRef    = useRef(null);
  const clearManualRef    = useRef(null);
  const logSessionRef     = useRef(null);
  const friendsRef        = useRef(friends);  // always current friends list without triggering re-renders
  useEffect(() => { friendsRef.current = friends; }, [friends]);

  // ─── Load initial data ──────────────────────────────────────────────────────
  useEffect(() => {
    const token = getToken();
    if (!token) { setHistoryLoaded(true); return; }

    Promise.all([
      fetch(`${apiBase()}/api/activity/history`,  { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${apiBase()}/api/activity/settings`, { headers: { Authorization: `Bearer ${token}` } }),
    ]).then(async ([histRes, setRes]) => {
      if (histRes.ok) {
        const { history: h } = await histRes.json();
        setHistory(filterHistory(h || []));
      }
      if (setRes.ok) {
        const { settings: s, ready } = await setRes.json();
        if (ready && typeof ready === 'object') setSettingsReady(ready);
        if (s) {
          const merged = { ...DEFAULT_SETTINGS, ...s };
          setSettings(merged);
          persistSettings(merged);
        }
      }
    }).catch(() => {}).finally(() => setHistoryLoaded(true));
  }, []);

  // ─── Hydrate friend presence from REST ───────────────────────────────────
  // Called on mount (once friends are available) AND on every socket connect
  // so that a page refresh on the viewer side always shows current presence.
  // One POST for every friend (lib/friendPresenceBatch.js; was one GET per friend at
  // boot and on every reconnect). Coalesced: boot fires it from both the friends list
  // and the socket connect, and a reconnect within 15 s of a hydrate is skipped.
  const hydratorRef = useRef(null);
  const presenceClearedAtRef = useRef({});
  if (!hydratorRef.current) {
    hydratorRef.current = createPresenceHydrator(async () => {
      const currentFriends = friendsRef.current;
      if (!currentFriends.length) return false;
      const token = getToken();
      if (!token) return false;
      const since = Date.now();

      const byId = await fetchFriendPresence(currentFriends.map((f) => f.id), { base: apiBase(), token });

      const snapshot = {};
      for (const f of currentFriends) {
        const p = byId[f.id];
        if (!p?.display_name) continue;  // null presence = no activity
        snapshot[f.id] = {
          userId:      f.id,
          username:    f.username,
          appName:     p.app_name,
          appType:     p.app_type,
          displayName: p.display_name,
          startedAt:   p.started_at,
          isManual:    p.is_manual,
        };
      }

      // The snapshot is the truth; only live updates / clears newer than this
      // request win, and ids that are no longer friends go (polish world-social-08).
      setFriendPresence(prev => mergePresenceSnapshot(prev, snapshot, {
        friendIds: currentFriends.map((f) => f.id),
        since,
        clearedAt: presenceClearedAtRef.current,
      }));
      return true;
    });
  }
  const hydratePresence = useCallback(() => hydratorRef.current(), []);  // stable, uses friendsRef

  useEffect(() => {
    if (friends.length) hydratePresence();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friends.length]);  // trigger when friends list first populates after mount

  // A removed or blocked friend's activity leaves with them (polish world-social-08).
  useEffect(() => {
    setFriendPresence((prev) => prunePresence(prev, friends.map((f) => f.id)));
  }, [friends]);

  // ─── Focused-time tracking ──────────────────────────────────────────────────
  useEffect(() => {
    const onFocus = () => { focusStartRef.current = Date.now(); };
    const onBlur  = () => {
      if (focusStartRef.current) {
        focusAccumRef.current += (Date.now() - focusStartRef.current) / 1000;
        focusStartRef.current = null;
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur',  onBlur);
    if (document.hasFocus()) focusStartRef.current = Date.now();
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur',  onBlur);
    };
  }, []);

  // ─── Process scanning (Electron only) ──────────────────────────────────────
  const lastScanAtRef = useRef(0);
  const scanAndEmit = useCallback(async () => {
    if (!isElectron || !socket) return;
    if (manualRef.current) return;  // manual override takes precedence
    // Nothing would be shown: do not spawn the process scanner at all.
    if (!settings.show_game_activity && !settings.show_app_activity && !settings.show_browser) {
      // No scan: the main process still asks Windows whether a full-screen game is in front.
      reportGameRunning(false);
      setDetectedActivity(null);
      setRunningApps([]);
      const closed = closeActivityScan(scanStateRef.current, Date.now());
      scanStateRef.current = { active: null, paused: null };
      if (shouldLogSession(closed.log)) logSessionRef.current?.(closed.log);
      if (lastDetectedRef.current) {
        lastDetectedRef.current = null;
        setCurrentActivity(null);
        socket.emit('activity:clear');
      }
      return;
    }
    lastScanAtRef.current = Date.now();

    // scanProcessDetails (newer shells): names newest first + the foreground window's exe.
    let scan;
    try {
      const api = window.electronAPI;
      const details = api.scanProcessDetails ? await api.scanProcessDetails() : null;
      // A shell (or bridge proxy) that has the method but answers nothing usable falls back
      // to the plain name list, so detection never goes silent.
      scan = scanIsUsable(details) ? normalizeScan(details) : normalizeScan(await api.scanProcesses());
    } catch { return; }
    const processList = scan.names;

    let db;
    try {
      db = await loadProcessDb();
    } catch { return; }

    // Gizlilik: a kind that is switched off or an app on the "never share" list is skipped
    // (the next app that may be shared wins); with none left nothing is sent or logged and
    // what was shared before is cleared.
    const ranking = { foreground: scan.foreground, current: lastDetectedRef.current?.appName ?? null };
    const detected = resolveActivity(processList, db, (e) => activityShareable({ appName: e.name, appType: e.type }, settings), ranking);
    const found = detected || resolveActivity(processList, db, null, ranking);
    const running = resolveRunning(processList, db);
    setRunningApps(running);
    setDetectedActivity(found);
    // A game is open: the desktop app holds automatic update checks, downloads and restarts
    // (main updateDeferral / descall_shell::deferral). Any game counts, also one the privacy
    // settings keep from friends, and an anti-cheat service of a game we cannot name.
    const gameExes = runningGameExes(processList, db.PROCESS_DB, premiumProcessEntries(db.PROCESS_DB));
    const helper = processList.some((p) => GAME_HELPER_EXES.includes(String(p).toLowerCase()));
    reportGameRunning(gameExes.length > 0 || helper, gameExes);

    const step = stepActivityScan(scanStateRef.current, {
      appName: detected?.appName ?? null,
      nowMs: Date.now(),
      meta: detected
        ? { appType: detected.appType, displayName: detected.displayName }
        : null,
    });
    scanStateRef.current = step.state;

    if (shouldLogSession(step.log)) logSessionRef.current?.(step.log);

    if (step.emit === 'update' && detected) {
      lastDetectedRef.current = detected;
      // Descall+ smart game notifications follow the detected game (no extra scan).
      try { window.dispatchEvent(new CustomEvent('descall:activity', { detail: { appType: detected.appType, appName: detected.appName, displayName: detected.displayName } })); } catch { /* ignore */ }
      const startedAt = step.startedAt;
      setCurrentActivity({ ...detected, startedAt });
      socket.emit('activity:update', {
        appName:     detected.appName,
        appType:     detected.appType,
        displayName: detected.displayName,
        startedAt,
      });
    } else if (step.emit === 'clear') {
      lastDetectedRef.current = null;
      setCurrentActivity(null);
      try { window.dispatchEvent(new CustomEvent('descall:activity', { detail: null })); } catch { /* ignore */ }
      socket.emit('activity:clear');
    }
  }, [socket, settings]);

  // Keep a stable ref so clearManual and onFocus always call the latest version
  useEffect(() => { scanAndEmitRef.current = scanAndEmit; }, [scanAndEmit]);

  // Gizlilik: a switch or the "never share" list changed: apply it now, not at the next scan.
  const privacyKey = `${settings.show_game_activity}|${settings.show_app_activity}|${settings.show_browser}|${(settings.hidden_apps || []).join('\u0001')}`;
  const privacyKeyRef = useRef(privacyKey);
  useEffect(() => {
    if (privacyKeyRef.current === privacyKey) return;
    privacyKeyRef.current = privacyKey;
    if (isElectron) scanAndEmitRef.current?.();
  }, [privacyKey]);

  useEffect(() => {
    if (!isElectron) return;
    scanAndEmitRef.current();
    scanIntervalRef.current = setInterval(() => scanAndEmitRef.current(), SCAN_INTERVAL_MS);

    // Focus re-scan at most once per interval (alt-tab used to spawn tasklist every time).
    const onFocus = () => {
      if (Date.now() - lastScanAtRef.current >= SCAN_INTERVAL_MS) scanAndEmitRef.current();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      clearInterval(scanIntervalRef.current);
      window.removeEventListener('focus', onFocus);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);  // intentionally empty, scanAndEmitRef.current is always current

  // ─── Log a completed session to backend ────────────────────────────────────
  const logSession = useCallback(async ({ appName, startedAt, endedAt, durationSec, meta }) => {
    const token = getToken();
    if (!token || !appName || !startedAt || !shouldLogSession({ durationSec })) return;

    const entry = Object.values(currentProcessDb()).find(e => e.name === appName);

    await fetch(`${apiBase()}/api/activity/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        app_name:     appName,
        app_type:     meta?.appType ?? entry?.type ?? 'app',
        display_name: meta?.displayName || buildDisplayName(entry ?? { type: 'app', name: appName }),
        started_at:   startedAt,
        ended_at:     endedAt || new Date().toISOString(),
        duration_sec: durationSec,
        is_manual:    false,
      }),
    }).catch(() => {});

    // Refresh history
    const res = await fetch(`${apiBase()}/api/activity/history`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (res?.ok) {
      const { history: h } = await res.json();
      setHistory(filterHistory(h || []));
    }
  }, []);

  logSessionRef.current = logSession;

  const flushOpenSession = useCallback((keepalive) => {
    const closed = closeActivityScan(scanStateRef.current, Date.now());
    scanStateRef.current = { active: null, paused: null };
    if (!shouldLogSession(closed.log)) return;
    const token = getToken();
    if (!token) return;
    const { appName, startedAt, endedAt, durationSec, meta } = closed.log;
    const entry = Object.values(currentProcessDb()).find(e => e.name === appName);
    fetch(`${apiBase()}/api/activity/session`, {
      method: 'POST',
      keepalive: !!keepalive,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        app_name: appName,
        app_type: meta?.appType ?? entry?.type ?? 'app',
        display_name: meta?.displayName || buildDisplayName(entry ?? { type: 'app', name: appName }),
        started_at: startedAt,
        ended_at: endedAt,
        duration_sec: durationSec,
        is_manual: false,
      }),
    }).catch(() => {});
  }, []);

  // ─── Log Descall focused time on unload ────────────────────────────────────
  useEffect(() => {
    const sessionStart = new Date().toISOString();

    const flush = () => {
      if (focusStartRef.current) {
        focusAccumRef.current += (Date.now() - focusStartRef.current) / 1000;
        focusStartRef.current = null;
      }
      const secs = Math.round(focusAccumRef.current);
      if (secs < 60 || !settings.show_descall_time) return;

      const token = getToken();
      if (!token) return;

      // fetch with keepalive is reliable on unload AND supports Authorization headers
      // (sendBeacon cannot send auth headers, intentionally avoided)
      fetch(`${apiBase()}/api/activity/session`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          app_name: DESCALL_APP_NAME, app_type: 'app',
          display_name: `Using ${DESCALL_APP_NAME}`,
          started_at: sessionStart,
          ended_at: new Date().toISOString(),
          duration_sec: secs, is_manual: false,
        }),
      }).catch(() => {});
    };

    const flushAll = () => {
      flush();
      flushOpenSession(true);
    };

    window.addEventListener('beforeunload', flushAll);
    return () => window.removeEventListener('beforeunload', flushAll);
  }, [settings.show_descall_time, flushOpenSession]);

  // ─── Socket event listeners + re-emit own activity on reconnect ─────────────
  useEffect(() => {
    if (!socket) return;

    // One state update per PRESENCE_BATCH_MS window (lib/socketBatch.js): every event
    // used to re-render AppLayout and the whole app under it.
    const batch = createEventBatch((items) => {
      setFriendPresence((prev) => applyActivityEvents(prev, items));
    });

    const onFriendUpdate = (data) => {
      if (!data?.userId) return;
      batch.push({ type: 'update', data, at: Date.now() });
    };

    const onFriendClear = ({ userId } = {}) => {
      if (!userId) return;
      presenceClearedAtRef.current[userId] = Date.now();
      batch.push({ type: 'clear', userId });
    };

    const onConnect = () => {
      // Events queued before the drop land first; the fresh snapshot below
      // then has the last word.
      batch.flushNow();
      // Re-fetch friend presence for the viewer side
      hydratePresence();

      // Re-broadcast own presence for the sharer side
      const stored = loadStoredManual();
      if (stored) {
        socket.emit('activity:manual', {
          displayName: stored.displayName,
          expiresIn:   stored.expiresIn ?? null,
        });
      } else {
        const active = scanStateRef.current?.active;
        const detected = lastDetectedRef.current;
        if (active && detected) {
          socket.emit('activity:update', {
            appName: detected.appName,
            appType: detected.appType,
            displayName: detected.displayName,
            startedAt: new Date(active.startedAtMs).toISOString(),
          });
        }
        scanAndEmitRef.current?.();
      }
    };

    socket.on('activity:friend:update', onFriendUpdate);
    socket.on('activity:friend:clear',  onFriendClear);
    socket.on('connect',                onConnect);

    // If socket is already connected when this effect runs (e.g. after refresh
    // where socket reconnects before React mounts this hook), hydrate immediately
    if (socket.connected) hydratePresence();

    return () => {
      socket.off('activity:friend:update', onFriendUpdate);
      socket.off('activity:friend:clear',  onFriendClear);
      socket.off('connect',                onConnect);
      batch.flushNow();
    };
  }, [socket, hydratePresence]);

  // ─── Manual override ────────────────────────────────────────────────────────
  const setManual = useCallback((displayName, expiresIn) => {
    if (manualTimerRef.current) clearTimeout(manualTimerRef.current);
    manualRef.current = { displayName, expiresIn, startedAt: new Date().toISOString() };
    flushOpenSession(false);

    const startedAt = manualRef.current.startedAt;
    const override  = manualRef.current;
    setManualOverride(override);
    setCurrentActivity({ appName: 'manual', appType: 'manual', displayName, startedAt, icon: null });
    persistManual(override);

    socket?.emit('activity:manual', { displayName, expiresIn: expiresIn ?? null });

    if (expiresIn) {
      const ms = expiresIn === '1h' ? 3_600_000 : 14_400_000;
      manualTimerRef.current = setTimeout(() => clearManualRef.current?.(), ms);
    }
  }, [socket, flushOpenSession]);

  const clearManual = useCallback(() => {
    if (manualTimerRef.current) clearTimeout(manualTimerRef.current);
    manualRef.current = null;
    setManualOverride(null);
    setCurrentActivity(null);
    persistManual(null);
    scanAndEmitRef.current?.();
  }, []);

  useEffect(() => { clearManualRef.current = clearManual; }, [clearManual]);

  // ─── Privacy update ─────────────────────────────────────────────────────────
  const updatePrivacy = useCallback(async (privacy) => {
    setSettings(prev => {
      const next = { ...prev, privacy };
      persistSettings(next);
      return next;
    });
    socket?.emit('activity:privacy', { privacy });

    const token = getToken();
    if (!token) return;
    await fetch(`${apiBase()}/api/activity/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ privacy }),
    }).catch(() => {});
  }, [socket]);

  /**
   * Save part of the settings. Applied at once; rolled back when the server refuses it.
   * Resolves { ok: true } or { ok: false, error: 'not_ready' | 'failed' | 'offline' }.
   */
  const updateSettings = useCallback(async (patch) => {
    const clean = { ...patch };
    if ('hidden_apps' in clean) clean.hidden_apps = normalizeHiddenApps(clean.hidden_apps);
    let before = null;
    setSettings(prev => {
      before = prev;
      const next = { ...prev, ...clean };
      persistSettings(next);
      return next;
    });
    const rollback = () => {
      setSettings(prev => {
        const next = { ...prev };
        for (const k of Object.keys(clean)) next[k] = before ? before[k] : DEFAULT_SETTINGS[k];
        persistSettings(next);
        return next;
      });
    };
    const token = getToken();
    if (!token) return { ok: true };
    try {
      const res = await fetch(`${apiBase()}/api/activity/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(clean),
      });
      if (res.ok) return { ok: true };
      rollback();
      const body = await res.json().catch(() => null);
      if (res.status === 503 && body?.error === 'not_ready') {
        setSettingsReady({ hiddenApps: false, audienceServers: false });
        return { ok: false, error: 'not_ready' };
      }
      return { ok: false, error: 'failed' };
    } catch {
      rollback();
      return { ok: false, error: 'offline' };
    }
  }, []);

  return {
    currentActivity,
    friendPresence,
    history,
    historyLoaded,
    settings,
    settingsReady,
    detectedActivity,
    runningApps,
    manualOverride,
    isElectron,
    setManual,
    clearManual,
    updatePrivacy,
    updateSettings,
  };
}
