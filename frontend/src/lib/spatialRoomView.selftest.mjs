// 3D Ses room camera: project / unproject round trip, draft A numbers, 2D map.
// Run from frontend/: node src/lib/spatialRoomView.selftest.mjs
import assert from "node:assert/strict";
import { DRAFT, FLOOR, camera, project, unproject, radarPoint, radarToPolar, avatarPx } from "./spatialRoomView.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ~ ${b}`);
// draft frame: 1036 x 836 with the inspector gives the draft camera (cx 390, cy 440, f 1050)
const c = camera({ w: DRAFT.w, h: DRAFT.h });
near(c.cx, 390); near(c.cy, 440); near(c.f, 1050);
// the listener sits at the screen centre
const me = project(c, 0, 0, 0);
near(me.x, 390); near(me.y, 440);
// further forward = higher on screen, right = right
assert.ok(project(c, 0, 0, 3).y < me.y);
assert.ok(project(c, 2, 0, 0).x > me.x);
// round trip on several planes and rotations
for (const yaw of [0, 24, -130]) {
  const cam = camera({ w: 1200, h: 800, yaw, zoom: 1.2 });
  for (const [x, y, z] of [[2, 0, 0], [-1.5, 1.4, 3], [0.3, FLOOR, -1], [4, -0.8, 4]]) {
    const s = project(cam, x, y, z);
    const w = unproject(cam, s.x, s.y, y);
    near(w.x, x, 1e-6); near(w.y, y, 1e-6); near(w.z, z, 1e-6);
  }
}
// pointing above the horizon misses the plane
assert.equal(unproject(c, 390, -5000, FLOOR), null);
// 2D map
const p = radarPoint(660, 60, 90, 2);
near(p.x, 330 + 120); near(p.y, 330);
const back = radarToPolar(660, 60, p.x, p.y);
near(back.az, 90); near(back.d, 2);
assert.equal(avatarPx(5000), 84);
assert.equal(avatarPx(1), 30);
console.log("spatialRoomView selftest ok");
