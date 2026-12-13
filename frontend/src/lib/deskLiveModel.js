/** Pure reducers of lib/deskLive.js (typing per DM / group, group calls). No React, no DOM. */
export const TYPING_CLEAR_MS = 3500;

/** Pure state: { typing: { "dm:<id>": Set<userId>, "group:<id>": Set<userId> }, calls: { [groupId]: count } } */
export function emptyDeskLive() {
  return { typing: {}, calls: {} };
}

/** Next state for one typing event (or the same object when nothing changes). */
export function reduceTyping(state, { context, fromUser, typing, groupId } = {}, meId = null) {
  const uid = fromUser?.id != null ? String(fromUser.id) : "";
  if (!uid || (meId != null && uid === String(meId))) return state;
  let key = "";
  if (context === "dm") key = `dm:${uid}`;
  else if (context === "group" && groupId != null) key = `group:${groupId}`;
  if (!key) return state;
  const cur = state.typing[key];
  const has = Boolean(cur && cur.has(uid));
  if (Boolean(typing) === has) return state;
  const next = new Set(cur || []);
  if (typing) next.add(uid);
  else next.delete(uid);
  const typingMap = { ...state.typing };
  if (next.size) typingMap[key] = next;
  else delete typingMap[key];
  return { ...state, typing: typingMap };
}

/** Next state for a call banner (count 0 / null = no call). */
export function reduceCall(state, groupId, count) {
  if (groupId == null) return state;
  const id = String(groupId);
  const n = Math.max(0, Number(count) || 0);
  if ((state.calls[id] || 0) === n) return state;
  const calls = { ...state.calls };
  if (n) calls[id] = n;
  else delete calls[id];
  return { ...state, calls };
}
