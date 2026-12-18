"use strict";

/**
 * 3D Ses (desktop spatial voice): the pure rules for one account's saved layout.
 *
 *   { v: 1, enabled, view: "3d" | "2d", preset: "circle" | "arc" | "row" | "free",
 *     yaw,  // listener head turn, degrees -180..180
 *     cam,  // room rotation, degrees -180..180
 *     positions: { [userId]: { az, h, d } } }
 *        az  degrees -180..180 (0 = in front, + = right)
 *        h   metres -1.2..2.5
 *        d   metres 0.5..8
 *
 * sanitizeLayout never throws: { ok: true, layout } or { ok: false, error }. Numbers are clamped
 * into range and rounded to 2 decimals, unknown keys dropped, missing fields get defaults. A
 * payload over 48 KB of JSON, a non-object, a layout version other than 1, or a positions value
 * that is not an object is refused (so a broken client cannot wipe the saved places).
 */

const VERSION = 1;
const MAX_BYTES = 48 * 1024;
const MAX_POSITIONS = 500;
const VIEWS = Object.freeze(["3d", "2d"]);
const PRESETS = Object.freeze(["circle", "arc", "row", "free"]);
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const RANGES = Object.freeze({
  yaw: [-180, 180],
  cam: [-180, 180],
  az: [-180, 180],
  h: [-1.2, 2.5],
  d: [0.5, 8],
});

function defaultLayout() {
  return { v: VERSION, enabled: false, view: "3d", preset: "circle", yaw: 0, cam: 0, positions: {} };
}

function isPlainObject(x) {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}

function round2(n) {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r; // no -0 in the stored JSON
}

/** A finite number clamped into [min, max] and rounded, else null. */
function clampNum(value, [min, max]) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return round2(Math.min(max, Math.max(min, value)));
}

function jsonBytes(input) {
  try {
    const s = JSON.stringify(input);
    return typeof s === "string" ? Buffer.byteLength(s, "utf8") : -1;
  } catch {
    return -1; // circular / BigInt
  }
}

function sanitizePosition(value) {
  if (!isPlainObject(value)) return null;
  const az = clampNum(value.az, RANGES.az);
  const h = clampNum(value.h, RANGES.h);
  const d = clampNum(value.d, RANGES.d);
  if (az === null || h === null || d === null) return null;
  return { az, h, d };
}

/**
 * @param {unknown} input
 * @returns {{ ok: true, layout: object } | { ok: false, error: string }}
 */
function sanitizeLayout(input) {
  if (!isPlainObject(input)) return { ok: false, error: "not_object" };
  const bytes = jsonBytes(input);
  if (bytes < 0) return { ok: false, error: "not_serializable" };
  if (bytes > MAX_BYTES) return { ok: false, error: "too_large" };
  if (input.v !== undefined && input.v !== VERSION) return { ok: false, error: "unsupported_version" };
  if (input.positions !== undefined && input.positions !== null && !isPlainObject(input.positions)) {
    return { ok: false, error: "bad_positions" };
  }

  const out = defaultLayout();
  if (typeof input.enabled === "boolean") out.enabled = input.enabled;
  if (VIEWS.includes(input.view)) out.view = input.view;
  if (PRESETS.includes(input.preset)) out.preset = input.preset;
  const yaw = clampNum(input.yaw, RANGES.yaw);
  if (yaw !== null) out.yaw = yaw;
  const cam = clampNum(input.cam, RANGES.cam);
  if (cam !== null) out.cam = cam;

  if (isPlainObject(input.positions)) {
    let count = 0;
    for (const key of Object.keys(input.positions)) {
      if (count >= MAX_POSITIONS) break;
      if (!USER_ID_RE.test(key)) continue;
      const pos = sanitizePosition(input.positions[key]);
      if (!pos) continue;
      // defineProperty: a key such as "__proto__" stays an own data property.
      Object.defineProperty(out.positions, key, { value: pos, enumerable: true, writable: true, configurable: true });
      count += 1;
    }
  }
  return { ok: true, layout: out };
}

module.exports = {
  VERSION,
  MAX_BYTES,
  MAX_POSITIONS,
  VIEWS,
  PRESETS,
  RANGES,
  USER_ID_RE,
  defaultLayout,
  sanitizeLayout,
};
