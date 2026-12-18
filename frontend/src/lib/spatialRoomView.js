/**
 * 3D Ses room drawing (draft A "Oda paneli", docs/design/3d-ses/): the same small
 * perspective camera the draft was drawn with, its inverse for dragging, and the 2D
 * (top-down) map. Pure functions, no DOM.
 *
 * World: metres, listener at the origin, x right, y up (0 = ear level), z forward.
 * The floor is FLOOR metres below the ears. The camera orbits the listener: `yaw`
 * (room rotation, degrees), `pitch` (looking down, degrees), `dist` (metres), focal
 * length `f` (px) and the screen centre (cx, cy).
 */

export const FLOOR = -1.2;
export const ROOM_RINGS = 5;
/** Draft A frame size and camera (main area 1036 x 836, inspector 268 px on the right). */
export const DRAFT = Object.freeze({ w: 1036, h: 836, cx: 390, cy: 440, f: 1050, pitch: 36, dist: 9 });

const RAD = Math.PI / 180;

export function camera({ w = DRAFT.w, h = DRAFT.h, yaw = 0, zoom = 1, pitch = DRAFT.pitch, inspector = true } = {}) {
  const k = Math.min(w / DRAFT.w, h / DRAFT.h);
  const cx = inspector ? (w - 290) / 2 + 17 : w / 2;
  return { yaw, pitch, dist: DRAFT.dist, f: DRAFT.f * k * zoom, cx, cy: h * (DRAFT.cy / DRAFT.h), ty: 0 };
}

export function project(c, x, y, z) {
  const yc = c.yaw * RAD;
  const pt = c.pitch * RAD;
  const Y = y - (c.ty || 0);
  const x1 = x * Math.cos(yc) - z * Math.sin(yc);
  const z1 = x * Math.sin(yc) + z * Math.cos(yc);
  const y2 = Y * Math.cos(pt) + z1 * Math.sin(pt);
  const z2 = -Y * Math.sin(pt) + z1 * Math.cos(pt);
  const depth = z2 + c.dist;
  return { x: c.cx + (c.f * x1) / depth, y: c.cy - (c.f * y2) / depth, depth, k: c.f / depth };
}

/**
 * The world point under a screen point on the horizontal plane y = planeY (used while
 * dragging: a person keeps their height and slides on their own level). null when the
 * ray misses the plane (pointing at the sky).
 */
export function unproject(c, sx, sy, planeY = 0) {
  const u = (sx - c.cx) / c.f;
  const v = (sy - c.cy) / c.f;
  const pt = c.pitch * RAD;
  const yc = c.yaw * RAD;
  const denom = -v * Math.cos(pt) - Math.sin(pt);
  if (Math.abs(denom) < 1e-9) return null;
  const D = (planeY - (c.ty || 0) - c.dist * Math.sin(pt)) / denom;
  // camera space point at depth D: (u D, -v D, D - dist)
  const camX = u * D;
  const camY = -v * D;
  const camZ = D - c.dist;
  if (D <= 0.05) return null;
  const Y = camY * Math.cos(pt) - camZ * Math.sin(pt);
  const z1 = camY * Math.sin(pt) + camZ * Math.cos(pt);
  const X = camX * Math.cos(yc) + z1 * Math.sin(yc);
  const Z = -camX * Math.sin(yc) + z1 * Math.cos(yc);
  return { x: X, y: Y + (c.ty || 0), z: Z };
}

export function polar(az, d) {
  return { x: d * Math.sin(az * RAD), z: d * Math.cos(az * RAD) };
}

/** Polyline points (string) of a floor ring of radius r. */
export function ringPoints(c, r, step = 5) {
  const pts = [];
  for (let a = 0; a <= 360; a += step) {
    const q = polar(a, r);
    const s = project(c, q.x, FLOOR, q.z);
    pts.push(`${s.x.toFixed(1)},${s.y.toFixed(1)}`);
  }
  return pts.join(" ");
}

/** The listener's view cone on the floor (head turn `face`, half angle 32°, 2.6 m). */
export function conePoints(c, face) {
  const pts = [project(c, 0, FLOOR, 0)];
  for (let a = face - 32; a <= face + 32; a += 4) {
    const q = polar(a, 2.6);
    pts.push(project(c, q.x, FLOOR, q.z));
  }
  return pts.map((s) => `${s.x.toFixed(1)},${s.y.toFixed(1)}`).join(" ");
}

/** Avatar size on screen for a person at this depth (draft: 0.56 m, listener 0.62 m). */
export function avatarPx(k, me = false) {
  return Math.max(30, Math.min(84, k * (me ? 0.62 : 0.56)));
}

// ── 2D (top-down) map ──
export const RADAR = Object.freeze({ px: 60, rings: 5 });

export function radarPoint(size, px, az, d) {
  const q = polar(az, d);
  return { x: size / 2 + q.x * px, y: size / 2 - q.z * px };
}

/** Screen point on the map back to az / d (metres). */
export function radarToPolar(size, px, sx, sy) {
  const x = (sx - size / 2) / px;
  const z = -(sy - size / 2) / px;
  const d = Math.hypot(x, z);
  const az = d < 1e-6 ? 0 : Math.atan2(x, z) / RAD;
  return { az, d };
}
