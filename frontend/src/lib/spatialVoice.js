/**
 * 3D Ses (spatial voice, Dec 2026, owner pick draft A "Oda paneli", docs/design/3d-ses/).
 *
 * Each listener places the other people of a voice chat around themselves: direction
 * (az, degrees, 0 = in front, + = right), height (h, metres, 0 = ear level) and
 * distance (d, metres). The listener stays in the centre and can turn their head
 * (yaw). Distance only lowers the volume (Web Audio "inverse" model, refDistance 2 m:
 * 100 % up to 2 m, 50 % at 4 m); there is no room reverb.
 *
 * Desktop only: the Rust / Tauri app (isTauriShell). Web, Electron, iOS and Android
 * never turn it on. Positions are keyed by user id, so a friend sits in the same spot
 * in every voice chat (server voice, group and DM calls). Screen-share audio is not
 * placed (owner: "şimdilik sadece konuşma sesleri").
 *
 * State lives in localStorage ("descall:spatialVoice") and is synced to the account
 * (GET/PUT /api/voice-spatial) when the server has the table; before that it stays on
 * this computer. voiceGain.js reads it to put a PannerNode (HRTF) on every tagged
 * remote voice; the UI is components/voice/spatial/SpatialRoom.jsx.
 */
import { isTauriShell } from "./desktopShell.js";

export const STORAGE_KEY = "descall:spatialVoice";
export const PRESETS = Object.freeze(["circle", "arc", "row", "free"]);
export const RANGES = Object.freeze({
  az: [-180, 180],
  h: [-1.2, 2.5],
  d: [0.5, 8],
  yaw: [-180, 180],
  cam: [-180, 180],
});
/** Web Audio PannerNode settings (inverse distance, no reverb). */
export const PANNER = Object.freeze({
  panningModel: "HRTF",
  distanceModel: "inverse",
  refDistance: 2,
  rolloffFactor: 1,
  maxDistance: 100,
  coneInnerAngle: 360,
  coneOuterAngle: 360,
  coneOuterGain: 1,
});
/** Circle radius (the layout the mode opens with). */
export const CIRCLE_RADIUS = 2;
/** Seconds the panner glides to a new spot (smooth movement, no zipper noise). */
export const GLIDE_SECONDS = 0.12;

let supportOverride = null;

/** The 3D Ses mode exists on this platform (Tauri desktop only). */
export function spatialSupported() {
  if (supportOverride != null) return supportOverride;
  return isTauriShell();
}

/** Test hook. */
export function __setSpatialSupported(value) {
  supportOverride = value == null ? null : Boolean(value);
}

const round2 = (n) => Math.round(n * 100) / 100;
export function clamp(value, [lo, hi]) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(hi, Math.max(lo, n));
}
/** Any angle to -180..180. */
export function wrapDeg(value) {
  const n = Number(value) || 0;
  let a = ((n + 180) % 360 + 360) % 360 - 180;
  if (a === -180 && n > 0) a = 180;
  return round2(a);
}

export function normalizePosition(pos) {
  if (!pos || typeof pos !== "object") return null;
  const az = Number(pos.az);
  const h = clamp(pos.h, RANGES.h);
  const d = clamp(pos.d, RANGES.d);
  if (!Number.isFinite(az) || h == null || d == null) return null;
  return { az: wrapDeg(az), h: round2(h), d: round2(d) };
}

export function defaultLayout() {
  return { v: 1, enabled: false, view: "3d", preset: "circle", yaw: 0, cam: 0, positions: {} };
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function normalizeLayout(input) {
  const base = defaultLayout();
  if (!input || typeof input !== "object") return base;
  const out = {
    v: 1,
    enabled: input.enabled === true,
    view: input.view === "2d" ? "2d" : "3d",
    preset: PRESETS.includes(input.preset) ? input.preset : "circle",
    yaw: Number.isFinite(Number(input.yaw)) ? wrapDeg(input.yaw) : 0,
    cam: Number.isFinite(Number(input.cam)) ? wrapDeg(input.cam) : 0,
    positions: {},
  };
  const src = input.positions && typeof input.positions === "object" ? input.positions : {};
  let n = 0;
  for (const id of Object.keys(src)) {
    if (n >= 500) break;
    if (!ID_RE.test(id)) continue;
    const p = normalizePosition(src[id]);
    if (!p) continue;
    out.positions[id] = p;
    n += 1;
  }
  return out;
}

// ── geometry ─────────────────────────────────────────────────────────────────

const RAD = Math.PI / 180;

/** Listener-centred metres: x right, y up, z forward (+ = in front). */
export function toXYZ(pos) {
  const p = normalizePosition(pos) || { az: 0, h: 0, d: CIRCLE_RADIUS };
  return { x: p.d * Math.sin(p.az * RAD), y: p.h, z: p.d * Math.cos(p.az * RAD) };
}

/** Back from a floor point (x right, z forward) to az / d, keeping the height. */
export function fromFloor(x, z, h = 0) {
  const d = Math.hypot(x, z);
  const az = d < 1e-6 ? 0 : Math.atan2(x, z) / RAD;
  return normalizePosition({ az, h, d: Math.max(RANGES.d[0], d) });
}

/** Web Audio coordinates (right-handed, listener looks at -z by default). */
export function toWebAudio(pos) {
  const { x, y, z } = toXYZ(pos);
  return { x, y, z: -z };
}

/** Listener forward vector for a head turn (yaw degrees, + = right). */
export function listenerForward(yaw) {
  const a = (Number(yaw) || 0) * RAD;
  return { x: Math.sin(a), y: 0, z: -Math.cos(a) };
}

/** What the panner does to the level (inverse model, refDistance 2): 0..100. */
export function volumePercent(d) {
  const dist = Math.max(PANNER.refDistance, Number(d) || PANNER.refDistance);
  const g = PANNER.refDistance / (PANNER.refDistance + PANNER.rolloffFactor * (dist - PANNER.refDistance));
  return Math.round(100 * Math.min(1, g));
}

/** Eight compass words for a direction relative to the head (az - yaw). */
export function directionKey(az) {
  const a = ((Number(az) % 360) + 360) % 360;
  if (a < 22.5 || a >= 337.5) return "front";
  if (a < 67.5) return "frontRight";
  if (a < 112.5) return "right";
  if (a < 157.5) return "backRight";
  if (a < 202.5) return "back";
  if (a < 247.5) return "backLeft";
  if (a < 292.5) return "left";
  return "frontLeft";
}

/** Positions of `ids` (in order) for a preset; "free" returns {}. */
export function presetPositions(preset, ids) {
  const list = (ids || []).map(String).filter((id) => ID_RE.test(id));
  const n = list.length;
  const out = {};
  if (!n || preset === "free") return out;
  list.forEach((id, k) => {
    let pos;
    if (preset === "arc") {
      const az = n === 1 ? 0 : -70 + (140 * k) / (n - 1);
      pos = { az, h: 0, d: CIRCLE_RADIUS };
    } else if (preset === "row") {
      const gap = n === 1 ? 0 : Math.min(1, 6 / (n - 1));
      const x = (k - (n - 1) / 2) * gap;
      pos = fromFloor(x, CIRCLE_RADIUS, 0);
    } else {
      // circle: nobody straight ahead / behind once there are 2+ (draft: 30, 90, 150 ...)
      const az = n === 1 ? 0 : ((k + 0.5) * 360) / n;
      pos = { az, h: 0, d: CIRCLE_RADIUS };
    }
    out[id] = normalizePosition(pos);
  });
  return out;
}

// ── store ────────────────────────────────────────────────────────────────────

let state = null;
const listeners = new Set();
let saveTimer = null;
let remote = { loaded: false, ready: null, pending: null };
let api = null;

function storage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function load() {
  if (state) return state;
  let parsed = null;
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  state = normalizeLayout(parsed);
  return state;
}

function emit() {
  for (const fn of [...listeners]) {
    try {
      fn(state);
    } catch {
      /* a listener must not break the others */
    }
  }
}

function persist() {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* quota / private mode: keep the in-memory state */
  }
  scheduleRemoteSave();
}

function commit(next, { save = true } = {}) {
  state = normalizeLayout(next);
  if (save) persist();
  emit();
  return state;
}

/** Account sync (injected so tests and non-desktop builds never call the network). */
export function __setSpatialApi(value) {
  api = value || null;
  remote = { loaded: false, ready: null, pending: null };
}

async function defaultApi() {
  if (api) return api;
  const mod = await import("../api/voiceSpatial.js");
  api = { get: mod.getVoiceSpatialLayout, put: mod.saveVoiceSpatialLayout };
  return api;
}

function scheduleRemoteSave() {
  if (!spatialSupported() || remote.ready === false) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushRemoteSave();
  }, 800);
}

export async function flushRemoteSave() {
  if (!spatialSupported() || remote.ready === false) return false;
  try {
    const a = await defaultApi();
    const res = await a.put(state || load());
    if (res && res.ready === false) remote.ready = false;
    else remote.ready = true;
    return true;
  } catch (err) {
    if (err?.status === 503 || err?.code === "not_ready") remote.ready = false;
    return false;
  }
}

/** Reads the account copy once (desktop only). The newer edit wins: a local change made before it arrives stays. */
export async function loadRemoteLayout() {
  if (!spatialSupported() || remote.loaded) return state || load();
  remote.loaded = true;
  const before = JSON.stringify(state || load());
  try {
    const a = await defaultApi();
    const res = await a.get();
    if (!res || res.ready === false) {
      remote.ready = false;
      return state;
    }
    remote.ready = true;
    // Only take the server copy when nothing changed locally meanwhile.
    if (JSON.stringify(state) === before && res.layout) {
      const server = normalizeLayout(res.layout);
      const local = state;
      const hasLocal = Object.keys(local.positions).length > 0;
      if (!hasLocal || Object.keys(server.positions).length > 0) commit(server, { save: false });
      try {
        storage()?.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        /* ignore */
      }
    }
  } catch {
    remote.loaded = false; // try again next time the mode is used
  }
  return state;
}

export function getSpatialState() {
  return load();
}

export function subscribeSpatial(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The mode is on for this listener (and the platform allows it). */
export function spatialActive() {
  return spatialSupported() && load().enabled === true;
}

/**
 * Turn the mode on / off. On: everyone in `ids` without a spot (or all of them while a
 * preset other than "free" is chosen) goes to the preset, so it opens as a circle.
 * Off: nothing is placed any more (everyone back in the centre, plain voice).
 */
export function setSpatialEnabled(enabled, ids = []) {
  const cur = load();
  const next = { ...cur, enabled: Boolean(enabled), positions: { ...cur.positions } };
  if (next.enabled) Object.assign(next.positions, missingPositions(next, ids));
  return commit(next);
}

function missingPositions(layout, ids) {
  const list = (ids || []).map(String);
  if (layout.preset !== "free") return presetPositions(layout.preset, list);
  const missing = list.filter((id) => !layout.positions[id]);
  if (!missing.length) return {};
  const slots = presetPositions("circle", list);
  const out = {};
  for (const id of missing) out[id] = slots[id];
  return out;
}

/** People who joined while the mode is on get their spot (preset or a circle slot). */
export function ensurePositions(ids) {
  const cur = load();
  const add = missingPositions(cur, ids);
  const changed = Object.keys(add).some((id) => {
    const a = add[id];
    const b = cur.positions[id];
    return !b || a.az !== b.az || a.h !== b.h || a.d !== b.d;
  });
  if (!changed) return cur;
  return commit({ ...cur, positions: { ...cur.positions, ...add } });
}

export function applyPreset(preset, ids) {
  const cur = load();
  const name = PRESETS.includes(preset) ? preset : "circle";
  return commit({ ...cur, preset: name, positions: { ...cur.positions, ...presetPositions(name, ids) } });
}

/** A drag / slider move: the layout becomes "free". */
export function setPosition(id, pos, { save = true } = {}) {
  const p = normalizePosition(pos);
  if (!p || !ID_RE.test(String(id))) return load();
  const cur = load();
  return commit({ ...cur, preset: "free", positions: { ...cur.positions, [String(id)]: p } }, { save });
}

export function resetPosition(id, ids) {
  const cur = load();
  const slots = presetPositions("circle", ids && ids.length ? ids : [id]);
  const p = slots[String(id)] || { az: 0, h: 0, d: CIRCLE_RADIUS };
  return commit({ ...cur, positions: { ...cur.positions, [String(id)]: p } });
}

export function setView(view) {
  const cur = load();
  return commit({ ...cur, view: view === "2d" ? "2d" : "3d" });
}

export function setYaw(yaw, { save = true } = {}) {
  const cur = load();
  return commit({ ...cur, yaw: wrapDeg(yaw) }, { save });
}

export function setCam(cam, { save = true } = {}) {
  const cur = load();
  return commit({ ...cur, cam: wrapDeg(cam) }, { save });
}

/** Saves what a drag left in memory (drags commit with save:false while moving). */
export function saveNow() {
  persist();
}

/** Test hook: forget the in-memory state (next read comes from storage). */
export function __resetSpatialState() {
  state = null;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  listeners.clear();
}

// ── voice element tags (who a remote <audio> belongs to) ───────────────────

const tags = new WeakMap();

/** The hooks tag each remote voice element with its user id; screen audio is never tagged. */
export function tagVoiceElement(el, userId) {
  if (!el) return;
  if (userId == null || userId === "") tags.delete(el);
  else tags.set(el, String(userId));
}

export function voiceElementUser(el) {
  return el ? tags.get(el) || null : null;
}

/** The user id whose spot this element plays from, or null (mode off / untagged / no spot). */
export function spatialTargetFor(el) {
  if (!spatialActive()) return null;
  const id = voiceElementUser(el);
  if (!id) return null;
  return load().positions[id] ? id : null;
}
