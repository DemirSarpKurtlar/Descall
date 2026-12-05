// Satış düzeni (set rotation) editor: pure helpers, tested by rotationView.selftest.mjs.

/** Editable copy of GET /admin/shop2/rotation: { order, skip: Set, pins: Set }. */
export function rotationDraft(data) {
  return {
    order: Array.isArray(data?.order) ? [...data.order] : [],
    skip: new Set(Array.isArray(data?.skip) ? data.skip : []),
    pins: new Set(Array.isArray(data?.pins) ? data.pins : []),
  };
}

const sameSet = (a, b) => a.size === b.size && [...a].every((k) => b.has(k));

/** True when the draft would store something else than the server has. */
export function draftDiffers(data, draft) {
  const base = rotationDraft(data);
  if (!draft) return false;
  if (base.order.join("\u0000") !== draft.order.join("\u0000")) return true;
  return !sameSet(base.skip, draft.skip) || !sameSet(base.pins, draft.pins);
}

/** `order` with `key` moved by `step` (-1 up, +1 down); unchanged at the ends. */
export function moveKey(order, key, step) {
  const list = [...(order || [])];
  const i = list.indexOf(key);
  const j = i + step;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}

/** First period of a schedule that sells `key` ({ number, startsAt }), or null. */
export function firstPeriodOf(schedule, key) {
  for (const p of schedule || []) if ((p.keys || []).includes(key)) return p;
  return null;
}
