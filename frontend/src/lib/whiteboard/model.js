/**
 * Ortak beyaz tahta (draft A "Sahnede tahta"): pure board model, shared by the
 * client and the server. The backend copy (backend/lib/whiteboard/model.js) is
 * GENERATED from this file by `node scripts/gen-whiteboard-model.mjs`; never edit
 * it by hand (the selftest fails when the two differ).
 *
 * World space: the default frame is 1600 x 1000 units (16:10). Every client fits
 * that frame into its board (letterboxed, like an SVG "meet"), so a stroke lands
 * on the same spot on every screen size. Coordinates are clamped to a margin
 * around the frame so panning on a phone can still reach the whole board.
 *
 * Item (state and wire):
 *   { id, by, z, tool, color, w, pts, text?, open? }
 *   pen / marker: pts = [x, y, p, x, y, p, ...]  (p = pen pressure 0..1)
 *   rect / ellipse / arrow: pts = [x1, y1, x2, y2]
 *   text: pts = [x, y], text, w = font size
 *
 * Client ops (sanitizeOp): begin, add, set, end, erase, clear, undo, redo.
 * Server ops sent to clients: begin (full item), add, set, end, remove {ids},
 * restore {items}. applyRemote() applies those on a client.
 */

export const FRAME = Object.freeze({ w: 1600, h: 1000 });
export const BOUNDS = Object.freeze({ minX: -1600, maxX: 3200, minY: -1000, maxY: 2000 });

/** The six ink colours of the draft (order = toolbar order). */
export const COLORS = Object.freeze(["#FFFFFF", "#7C97FF", "#5BE08F", "#FFD166", "#FF7FA8", "#FF5A50"]);
/** On a light (paper) board the white ink is drawn as this dark ink. */
export const PAPER_INK = "#1B1D29";

export const TOOLS = Object.freeze(["pen", "marker", "rect", "ellipse", "arrow", "text"]);
const STROKE_TOOLS = new Set(["pen", "marker"]);
const SHAPE_TOOLS = new Set(["rect", "ellipse", "arrow"]);

/** Default and allowed widths per tool (world units; text = font size). */
export const WIDTHS = Object.freeze({
  pen: { def: 4, min: 1.5, max: 14 },
  marker: { def: 16, min: 8, max: 30 },
  rect: { def: 4.5, min: 2, max: 10 },
  ellipse: { def: 4.5, min: 2, max: 10 },
  arrow: { def: 4.5, min: 2, max: 10 },
  text: { def: 40, min: 20, max: 80 },
});

export const LIMITS = Object.freeze({
  items: 1500, // items on one board
  strokePoints: 3000, // points in one pen / marker stroke
  totalPoints: 150000, // points on one board
  batchPoints: 240, // points in one add op
  textLength: 160, // characters in one text item
  opsPerMessage: 32, // ops in one wb:ops message
  idsPerErase: 400, // ids in one erase op
  history: 60, // undo steps kept per person
  messageBytes: 48 * 1024, // JSON size of one wb:ops message
});

const ID_RE = /^[A-Za-z0-9_-]{4,40}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function clampX(v) {
  return round1(Math.min(BOUNDS.maxX, Math.max(BOUNDS.minX, v)));
}

function clampY(v) {
  return round1(Math.min(BOUNDS.maxY, Math.max(BOUNDS.minY, v)));
}

function clampP(v) {
  const n = num(v);
  if (n == null) return 0.5;
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

export function validId(id) {
  return typeof id === "string" && ID_RE.test(id);
}

export function isStrokeTool(tool) {
  return STROKE_TOOLS.has(tool);
}

export function isShapeTool(tool) {
  return SHAPE_TOOLS.has(tool);
}

/** Palette colour or null (case-insensitive, returned in the palette's spelling). */
export function paletteColor(color) {
  if (typeof color !== "string" || !HEX_RE.test(color)) return null;
  const up = color.toUpperCase();
  return COLORS.find((c) => c === up) || null;
}

export function toolWidth(tool, w) {
  const spec = WIDTHS[tool];
  if (!spec) return null;
  const n = num(w);
  if (n == null) return spec.def;
  return round1(Math.min(spec.max, Math.max(spec.min, n)));
}

/** Stroke points: flat [x, y, p] triples, clamped and rounded; null when malformed. */
export function cleanStrokePoints(raw, max = LIMITS.batchPoints) {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length % 3 !== 0) return null;
  if (raw.length / 3 > max) return null;
  const out = new Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) {
    const x = num(raw[i]);
    const y = num(raw[i + 1]);
    if (x == null || y == null) return null;
    out[i] = clampX(x);
    out[i + 1] = clampY(y);
    out[i + 2] = clampP(raw[i + 2]);
  }
  return out;
}

/** Shape points: [x1, y1, x2, y2]; text: [x, y]. */
export function cleanFixedPoints(raw, count) {
  if (!Array.isArray(raw) || raw.length !== count) return null;
  const out = new Array(count);
  for (let i = 0; i < count; i += 2) {
    const x = num(raw[i]);
    const y = num(raw[i + 1]);
    if (x == null || y == null) return null;
    out[i] = clampX(x);
    out[i + 1] = clampY(y);
  }
  return out;
}

export function cleanText(raw) {
  if (typeof raw !== "string") return null;
  // Control and bidi override characters never reach other screens.
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "").replace(/\r\n?/g, "\n");
  const trimmed = text.slice(0, LIMITS.textLength);
  return trimmed.trim() ? trimmed : null;
}

/**
 * One client op, validated. Returns the clean op or null. Never trusts `by`, `z`
 * or any other field the client did not need to send.
 */
export function sanitizeOp(op) {
  if (!op || typeof op !== "object") return null;
  const t = op.t;
  if (t === "begin") {
    if (!validId(op.id) || !TOOLS.includes(op.tool)) return null;
    const color = paletteColor(op.color);
    if (!color) return null;
    const w = toolWidth(op.tool, op.w);
    let pts = null;
    if (isStrokeTool(op.tool)) pts = cleanStrokePoints(op.pts);
    else if (isShapeTool(op.tool)) pts = cleanFixedPoints(op.pts, 4);
    else pts = cleanFixedPoints(op.pts, 2);
    if (!pts) return null;
    const clean = { t, id: op.id, tool: op.tool, color, w, pts };
    if (op.tool === "text") {
      const text = cleanText(op.text);
      if (!text) return null;
      clean.text = text;
    }
    return clean;
  }
  if (t === "add") {
    if (!validId(op.id)) return null;
    const pts = cleanStrokePoints(op.pts);
    return pts ? { t, id: op.id, pts } : null;
  }
  if (t === "set") {
    if (!validId(op.id)) return null;
    const clean = { t, id: op.id };
    if (op.pts != null) {
      const pts = Array.isArray(op.pts) && op.pts.length === 2 ? cleanFixedPoints(op.pts, 2) : cleanFixedPoints(op.pts, 4);
      if (!pts) return null;
      clean.pts = pts;
    }
    if (op.text != null) {
      const text = cleanText(op.text);
      if (!text) return null;
      clean.text = text;
    }
    return clean.pts || clean.text ? clean : null;
  }
  if (t === "end") return validId(op.id) ? { t, id: op.id } : null;
  if (t === "erase") {
    if (!Array.isArray(op.ids) || !op.ids.length || op.ids.length > LIMITS.idsPerErase) return null;
    const ids = [...new Set(op.ids.filter(validId))];
    return ids.length ? { t, ids } : null;
  }
  if (t === "clear" || t === "undo" || t === "redo") return { t };
  return null;
}

/** Points held by an item (pen / marker triples, else 1 per corner / anchor). */
export function itemPointCount(item) {
  if (!item?.pts) return 0;
  return isStrokeTool(item.tool) ? item.pts.length / 3 : item.pts.length / 2;
}

function copyItem(item) {
  const out = { id: item.id, by: item.by, z: item.z, tool: item.tool, color: item.color, w: item.w, pts: item.pts.slice() };
  if (item.text != null) out.text = item.text;
  return out;
}

/** Wire form of an item (no `open` flag unless it is still being drawn). */
export function publicItem(item) {
  const out = copyItem(item);
  if (item.open) out.open = true;
  return out;
}

export function createBoard() {
  return { items: new Map(), seq: 0, points: 0, hist: new Map() };
}

function histOf(board, userId) {
  const key = String(userId);
  let h = board.hist.get(key);
  if (!h) {
    h = { undo: [], redo: [] };
    board.hist.set(key, h);
  }
  return h;
}

function pushHistory(board, userId, entry) {
  const h = histOf(board, userId);
  h.undo.push(entry);
  if (h.undo.length > LIMITS.history) h.undo.shift();
  h.redo.length = 0;
}

export function historyCounts(board, userId) {
  const h = board.hist.get(String(userId));
  return { u: h ? h.undo.length : 0, r: h ? h.redo.length : 0 };
}

function insertItem(board, item) {
  board.items.set(item.id, item);
  board.points += itemPointCount(item);
}

function removeItem(board, id) {
  const item = board.items.get(id);
  if (!item) return null;
  board.items.delete(id);
  board.points -= itemPointCount(item);
  return item;
}

function restoreItems(board, items) {
  const back = [];
  for (const saved of items) {
    if (board.items.has(saved.id)) continue;
    if (board.items.size >= LIMITS.items) break;
    if (board.points + itemPointCount(saved) > LIMITS.totalPoints) break;
    const item = copyItem(saved);
    insertItem(board, item);
    back.push(publicItem(item));
  }
  return back;
}

/**
 * Server reducer: apply one sanitized op from `userId`. Returns
 *   { ok: true, out: [ops for the other viewers], echo: bool (send `out` to the sender too), z? }
 *   { ok: false, code }
 * Ownership: only the author adds to / reshapes / ends an open item; anyone may erase,
 * clear, and undo / redo their own steps (an undo restores what that person erased).
 */
export function applyOp(board, userId, op) {
  const by = String(userId);
  switch (op?.t) {
    case "begin": {
      if (board.items.has(op.id)) return { ok: false, code: "DUPLICATE" };
      if (board.items.size >= LIMITS.items) return { ok: false, code: "BOARD_FULL" };
      const count = isStrokeTool(op.tool) ? op.pts.length / 3 : op.pts.length / 2;
      if (board.points + count > LIMITS.totalPoints) return { ok: false, code: "BOARD_FULL" };
      board.seq += 1;
      const item = { id: op.id, by, z: board.seq, tool: op.tool, color: op.color, w: op.w, pts: op.pts.slice(), open: true };
      if (op.text != null) item.text = op.text;
      insertItem(board, item);
      pushHistory(board, by, { k: "add", ids: [item.id] });
      return { ok: true, out: [{ t: "begin", item: publicItem(item) }], echo: false, z: item.z };
    }
    case "add": {
      const item = board.items.get(op.id);
      if (!item || item.by !== by || !item.open || !isStrokeTool(item.tool)) return { ok: false, code: "NOT_OPEN" };
      const count = op.pts.length / 3;
      if (item.pts.length / 3 + count > LIMITS.strokePoints) return { ok: false, code: "STROKE_FULL" };
      if (board.points + count > LIMITS.totalPoints) return { ok: false, code: "BOARD_FULL" };
      for (const v of op.pts) item.pts.push(v);
      board.points += count;
      return { ok: true, out: [{ t: "add", id: op.id, pts: op.pts }], echo: false };
    }
    case "set": {
      const item = board.items.get(op.id);
      if (!item || item.by !== by || !item.open || isStrokeTool(item.tool)) return { ok: false, code: "NOT_OPEN" };
      const out = { t: "set", id: op.id };
      if (op.pts) {
        const want = item.tool === "text" ? 2 : 4;
        if (op.pts.length !== want) return { ok: false, code: "BAD_OP" };
        item.pts = op.pts.slice();
        out.pts = op.pts;
      }
      if (op.text != null) {
        if (item.tool !== "text") return { ok: false, code: "BAD_OP" };
        item.text = op.text;
        out.text = op.text;
      }
      return { ok: true, out: [out], echo: false };
    }
    case "end": {
      const item = board.items.get(op.id);
      if (!item || item.by !== by) return { ok: false, code: "NOT_OPEN" };
      if (!item.open) return { ok: true, out: [], echo: false };
      delete item.open;
      return { ok: true, out: [{ t: "end", id: op.id }], echo: false };
    }
    case "erase": {
      const gone = [];
      for (const id of op.ids) {
        const item = removeItem(board, id);
        if (item) gone.push(copyItem(item));
      }
      if (!gone.length) return { ok: true, out: [], echo: false };
      pushHistory(board, by, { k: "erase", items: gone });
      return { ok: true, out: [{ t: "remove", ids: gone.map((i) => i.id) }], echo: false };
    }
    case "clear": {
      const gone = [];
      for (const id of [...board.items.keys()]) {
        const item = removeItem(board, id);
        if (item) gone.push(copyItem(item));
      }
      if (!gone.length) return { ok: true, out: [], echo: false };
      pushHistory(board, by, { k: "clear", items: gone });
      return { ok: true, out: [{ t: "remove", ids: gone.map((i) => i.id) }], echo: false };
    }
    case "undo": {
      const h = histOf(board, by);
      const entry = h.undo.pop();
      if (!entry) return { ok: true, out: [], echo: true };
      if (entry.k === "add") {
        const saved = [];
        for (const id of entry.ids) {
          const item = removeItem(board, id);
          if (item) saved.push(copyItem(item));
        }
        h.redo.push({ k: "add", items: saved });
        return { ok: true, out: saved.length ? [{ t: "remove", ids: saved.map((i) => i.id) }] : [], echo: true };
      }
      const back = restoreItems(board, entry.items);
      h.redo.push({ k: entry.k, items: entry.items });
      return { ok: true, out: back.length ? [{ t: "restore", items: back }] : [], echo: true };
    }
    case "redo": {
      const h = histOf(board, by);
      const entry = h.redo.pop();
      if (!entry) return { ok: true, out: [], echo: true };
      if (entry.k === "add") {
        const back = restoreItems(board, entry.items);
        h.undo.push({ k: "add", ids: entry.items.map((i) => i.id) });
        return { ok: true, out: back.length ? [{ t: "restore", items: back }] : [], echo: true };
      }
      const gone = [];
      for (const saved of entry.items) {
        const item = removeItem(board, saved.id);
        if (item) gone.push(item.id);
      }
      h.undo.push({ k: entry.k, items: entry.items });
      return { ok: true, out: gone.length ? [{ t: "remove", ids: gone }] : [], echo: true };
    }
    default:
      return { ok: false, code: "BAD_OP" };
  }
}

/** A person left the board: their open strokes are closed where they stopped. */
export function closeOpenItems(board, userId) {
  const by = String(userId);
  const out = [];
  for (const item of board.items.values()) {
    if (item.by === by && item.open) {
      delete item.open;
      out.push({ t: "end", id: item.id });
    }
  }
  return out;
}

/** Items in paint order (z ascending). */
export function orderedItems(items) {
  const list = items instanceof Map ? [...items.values()] : [...(items || [])];
  return list.sort((a, b) => a.z - b.z);
}

export function snapshot(board) {
  return { seq: board.seq, items: orderedItems(board.items).map(publicItem) };
}

/* ------------------------------------------------------------------ client side */

/** Client board state: { items: Map, seq }. */
export function createClientBoard(snap = null) {
  const state = { items: new Map(), seq: 0 };
  if (snap?.items) {
    for (const item of snap.items) state.items.set(item.id, { ...item, pts: item.pts.slice() });
    state.seq = Number(snap.seq) || 0;
  }
  return state;
}

/**
 * Apply one server op (or one of our own, optimistically) to a client board.
 * Idempotent where it matters: a repeated remove / restore / begin changes nothing.
 */
export function applyRemote(state, op) {
  if (!op || typeof op !== "object") return false;
  switch (op.t) {
    case "begin": {
      const item = op.item;
      if (!item?.id) return false;
      const prev = state.items.get(item.id);
      if (prev && !prev.local) return false;
      state.items.set(item.id, { ...item, pts: item.pts.slice() });
      if (item.z > state.seq) state.seq = item.z;
      return true;
    }
    case "add": {
      const item = state.items.get(op.id);
      if (!item || !Array.isArray(op.pts)) return false;
      for (const v of op.pts) item.pts.push(v);
      return true;
    }
    case "set": {
      const item = state.items.get(op.id);
      if (!item) return false;
      if (op.pts) item.pts = op.pts.slice();
      if (op.text != null) item.text = op.text;
      return true;
    }
    case "end": {
      const item = state.items.get(op.id);
      if (!item) return false;
      delete item.open;
      return true;
    }
    case "remove": {
      let changed = false;
      for (const id of op.ids || []) changed = state.items.delete(id) || changed;
      return changed;
    }
    case "restore": {
      let changed = false;
      for (const item of op.items || []) {
        if (!item?.id || state.items.has(item.id)) continue;
        state.items.set(item.id, { ...item, pts: item.pts.slice() });
        changed = true;
      }
      return changed;
    }
    default:
      return false;
  }
}

/**
 * Outgoing queue merge: consecutive `add`s to one stroke become one op, a later
 * `set` of the same item replaces an earlier one, and ops for an item erased later
 * in the same batch are dropped together with its begin.
 */
export function mergeOps(ops) {
  const out = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    if (op.t === "add" && last?.t === "add" && last.id === op.id && last.pts.length / 3 + op.pts.length / 3 <= LIMITS.batchPoints) {
      last.pts = last.pts.concat(op.pts);
      continue;
    }
    if (op.t === "add" && last?.t === "begin" && last.id === op.id && isStrokeTool(last.tool) && last.pts.length / 3 + op.pts.length / 3 <= LIMITS.batchPoints) {
      last.pts = last.pts.concat(op.pts);
      continue;
    }
    if (op.t === "set") {
      const prevIdx = out.findIndex((o) => o.t === "set" && o.id === op.id);
      if (prevIdx >= 0 && prevIdx === out.length - 1) {
        out[prevIdx] = { ...out[prevIdx], ...op };
        continue;
      }
      if (last?.t === "begin" && last.id === op.id) {
        out[out.length - 1] = { ...last, ...(op.pts ? { pts: op.pts } : {}), ...(op.text != null ? { text: op.text } : {}) };
        continue;
      }
    }
    if (op.t === "erase") {
      const begun = new Set(out.filter((o) => o.t === "begin").map((o) => o.id));
      const local = op.ids.filter((id) => begun.has(id));
      if (local.length) {
        const drop = new Set(local);
        for (let i = out.length - 1; i >= 0; i -= 1) if (drop.has(out[i].id)) out.splice(i, 1);
        const rest = op.ids.filter((id) => !drop.has(id));
        if (rest.length) out.push({ t: "erase", ids: rest });
        continue;
      }
    }
    out.push({ ...op, ...(op.pts ? { pts: op.pts.slice() } : {}) });
  }
  return out;
}

/* ---------------------------------------------------------------- geometry */

/** Text box size in world units (rough Inter metrics: 0.56 em per character). */
export function textBox(item) {
  const size = Number(item.w) || WIDTHS.text.def;
  const lines = String(item.text || "").split("\n");
  const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
  return { w: Math.max(size, longest * size * 0.56), h: lines.length * size * 1.25 };
}

export function itemBounds(item) {
  const pts = item?.pts || [];
  if (!pts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  if (item.tool === "text") {
    const box = textBox(item);
    minX = pts[0];
    maxX = pts[0] + box.w;
    minY = pts[1] - (Number(item.w) || WIDTHS.text.def);
    maxY = minY + box.h;
    return { minX, minY, maxX, maxY };
  }
  const step = isStrokeTool(item.tool) ? 3 : 2;
  for (let i = 0; i < pts.length; i += step) {
    if (pts[i] < minX) minX = pts[i];
    if (pts[i] > maxX) maxX = pts[i];
    if (pts[i + 1] < minY) minY = pts[i + 1];
    if (pts[i + 1] > maxY) maxY = pts[i + 1];
  }
  const pad = (Number(item.w) || 4) / 2 + (item.tool === "arrow" ? 18 : 0);
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Bounds of every item: { x, y, w, h } or null for an empty board. */
export function boardBounds(items) {
  let box = null;
  for (const item of items instanceof Map ? items.values() : items || []) {
    const b = itemBounds(item);
    if (!b) continue;
    if (!box) box = { ...b };
    else {
      box.minX = Math.min(box.minX, b.minX);
      box.minY = Math.min(box.minY, b.minY);
      box.maxX = Math.max(box.maxX, b.maxX);
      box.maxY = Math.max(box.maxY, b.maxY);
    }
  }
  return box ? { x: box.minX, y: box.minY, w: box.maxX - box.minX, h: box.maxY - box.minY } : null;
}

/** The area to export: the content with a margin, never smaller than the frame's look. */
export function exportRect(items, { pad = 60, minW = 800, aspect = FRAME.w / FRAME.h } = {}) {
  const b = boardBounds(items);
  if (!b) return { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
  let w = Math.max(minW, b.w + pad * 2);
  let h = b.h + pad * 2;
  // Keep a calm 16:10 card: widen or heighten around the centre.
  if (w / h > aspect) h = w / aspect;
  else w = h * aspect;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return { x: round1(cx - w / 2), y: round1(cy - h / 2), w: round1(w), h: round1(h) };
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

function hitsItem(item, x, y, r) {
  const b = itemBounds(item);
  if (!b || x < b.minX - r || x > b.maxX + r || y < b.minY - r || y > b.maxY + r) return false;
  const pts = item.pts;
  const reach = r + (Number(item.w) || 4) / 2;
  if (isStrokeTool(item.tool)) {
    if (pts.length === 3) return Math.hypot(x - pts[0], y - pts[1]) <= reach;
    for (let i = 3; i < pts.length; i += 3) {
      if (distToSegment(x, y, pts[i - 3], pts[i - 2], pts[i], pts[i + 1]) <= reach) return true;
    }
    return false;
  }
  if (item.tool === "text") return true;
  const [x1, y1, x2, y2] = pts;
  if (item.tool === "arrow") return distToSegment(x, y, x1, y1, x2, y2) <= reach + 4;
  if (item.tool === "rect") {
    const l = Math.min(x1, x2);
    const rr = Math.max(x1, x2);
    const t = Math.min(y1, y2);
    const bb = Math.max(y1, y2);
    return (
      distToSegment(x, y, l, t, rr, t) <= reach ||
      distToSegment(x, y, rr, t, rr, bb) <= reach ||
      distToSegment(x, y, rr, bb, l, bb) <= reach ||
      distToSegment(x, y, l, bb, l, t) <= reach
    );
  }
  // ellipse outline: normalised radial distance close to 1
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.max(1, Math.abs(x2 - x1) / 2);
  const ry = Math.max(1, Math.abs(y2 - y1) / 2);
  const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
  return Math.abs(d - 1) * Math.min(rx, ry) <= reach;
}

/** Ids under an eraser circle at (x, y) with radius r, topmost first. */
export function hitTest(items, x, y, r = 10) {
  const out = [];
  const list = orderedItems(items);
  for (let i = list.length - 1; i >= 0; i -= 1) if (hitsItem(list[i], x, y, r)) out.push(list[i].id);
  return out;
}

/* ---------------------------------------------------------------- people */

/** Cursor / name tag colours (draft: Ayşe pink, Mert green). */
export const CURSOR_COLORS = Object.freeze(["#FF7FA8", "#2FB86A", "#7C97FF", "#FFB020", "#A98BFF", "#3FA7A0", "#FF8A5B", "#E0457B"]);

export function cursorColor(userId) {
  const s = String(userId || "");
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return CURSOR_COLORS[h % CURSOR_COLORS.length];
}

/* ---------------------------------------------------------------- scope */

const SCOPE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** { kind: "dm", peerId } | { kind: "group", groupId } | { kind: "server", serverId, channelId } */
export function parseScope(raw) {
  if (!raw || typeof raw !== "object") return null;
  const ok = (v) => typeof v === "string" && SCOPE_ID_RE.test(v);
  const id = (v) => (v == null ? "" : String(v));
  if (raw.kind === "dm" && ok(id(raw.peerId))) return { kind: "dm", peerId: id(raw.peerId) };
  if (raw.kind === "group" && ok(id(raw.groupId))) return { kind: "group", groupId: id(raw.groupId) };
  if (raw.kind === "server" && ok(id(raw.serverId)) && ok(id(raw.channelId))) {
    return { kind: "server", serverId: id(raw.serverId), channelId: id(raw.channelId).toLowerCase() };
  }
  return null;
}

/** One key per call: the same on both ends of a DM. */
export function scopeKey(scope, myId) {
  if (!scope) return "";
  if (scope.kind === "dm") {
    const pair = [String(myId), String(scope.peerId)].sort();
    return `dm:${pair[0]}|${pair[1]}`;
  }
  if (scope.kind === "group") return `group:${scope.groupId}`;
  if (scope.kind === "server") return `server:${String(scope.channelId).toLowerCase()}`;
  return "";
}
