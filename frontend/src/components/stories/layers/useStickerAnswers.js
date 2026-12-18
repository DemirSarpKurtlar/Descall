/**
 * Story editor (draft A), viewer side of the interactive stickers: the totals of a story with a
 * poll / slider / question / voice invite (GET /api/stories/:id/stickers), answering them
 * (POST .../stickers/:stickerId) and, for the owner, reloading when someone answers (socket
 * story:sticker -> window event descall:story-sticker). Returns the `interact` object
 * StoryLayers takes, or null when the story has nothing to answer.
 *
 * Totals live in a small cache shared by every viewer, and the viewer loads them ahead for the
 * stories next to the one on screen (prefetchStickers), so a sticker opens with its numbers and
 * answers at once instead of filling in a moment later. A story whose totals are not there yet
 * can still be answered: the server keeps one answer per person and sends the totals back.
 *
 * Stickers polish (18 Dec 2026, draft A look + draft C voice invite): every sticker has its own
 * pending state (`pending[id]`, so pressing Katıl never freezes the poll next to it), Katıl /
 * Vazgeç and the countdown Hatırlat are optimistic (the card morphs at once, a failure puts it
 * back and says so), `onLeave` (DELETE, Vazgeç / reminder off) and `features` ({ leave, remind }
 * from the backend; an older backend sends none, then the viewer offers neither).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getStickerResults, answerSticker, leaveSticker } from "../../../api/stories.js";
import { answerable } from "../../../lib/stories/layers.js";
import { showToast } from "../../../lib/toastBus.js";

const FRESH_MS = 15000;
const cache = new Map(); // storyId -> { ready, results, at, failed? }
const inflight = new Map(); // storyId -> Promise
const listeners = new Map(); // storyId -> Set<fn>

function put(id, entry) {
  cache.set(id, entry);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  for (const fn of listeners.get(id) || []) fn(entry);
}

function fetchResults(id) {
  if (inflight.has(id)) return inflight.get(id);
  const p = getStickerResults(id)
    .then((data) => put(id, { ready: data?.ready !== false, results: data?.results || {}, features: data?.features || null, at: Date.now() }))
    .catch(() => {
      if (!cache.has(id)) put(id, { ready: true, results: {}, at: 0, failed: true });
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

/** A countdown still running can take a Hatırlat (only once the backend says it can remind). */
const remindable = (layers, now = Date.now()) => (Array.isArray(layers) ? layers : []).some((l) => l?.type === "sticker" && l.kind === "countdown" && Date.parse(l.endsAt || "") > now);
const hasAnswerable = (story) => answerable(story?.body?.layers).length > 0 || remindable(story?.body?.layers);

/** Load the totals of a story ahead (no-op when it has nothing to answer or they are fresh). */
export function prefetchStickers(story) {
  const id = story?.id ? String(story.id) : "";
  if (!id || !hasAnswerable(story)) return;
  const c = cache.get(id);
  if (c && Date.now() - c.at < FRESH_MS) return;
  fetchResults(id);
}

/** What the cache holds for a story (tests, the viewer). */
export const cachedStickers = (id) => cache.get(String(id || "")) || null;

/** Tests: forget everything. */
export function __resetStickerCache() {
  cache.clear();
  inflight.clear();
  listeners.clear();
}

/** Optimistic look of an entry while the request runs (voice join / leave, countdown reminder). */
function optimistic(entry, kind, answer, leaving) {
  const e = { ...(entry || {}), kind };
  if (kind === "countdown") return { ...e, mine: !leaving };
  if (kind === "voice") {
    const was = Boolean(entry?.mine);
    const total = Math.max(0, Number(entry?.total) || 0);
    if (leaving) {
      const out = { ...e, total: was ? Math.max(0, total - 1) : total, remind: false };
      delete out.mine;
      return out;
    }
    return { ...e, mine: true, total: was ? total : total + 1 };
  }
  return entry;
}

export default function useStickerAnswers(story, { own = false, t, onTyping, onOpenResults, onMention, onEnterVoice } = {}) {
  const sid = story?.id ? String(story.id) : "";
  const has = useMemo(() => hasAnswerable(story), [story]);
  const [, setTick] = useState(0);
  const [pending, setPending] = useState({}); // stickerId -> "answer" | "leave"
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Follow the cache for this story; load (or refresh) it in the background.
  useEffect(() => {
    if (!sid || !has) return undefined;
    const on = () => {
      if (alive.current) setTick((n) => n + 1);
    };
    if (!listeners.has(sid)) listeners.set(sid, new Set());
    listeners.get(sid).add(on);
    const c = cache.get(sid);
    if (!c || own || Date.now() - c.at >= FRESH_MS) fetchResults(sid);
    return () => {
      const set = listeners.get(sid);
      set?.delete(on);
      if (set && !set.size) listeners.delete(sid);
    };
  }, [sid, has, own]);

  useEffect(() => {
    if (!own || !sid || !has || typeof window === "undefined") return undefined;
    const on = (e) => {
      if (String(e?.detail?.storyId || "") === sid) fetchResults(sid);
    };
    window.addEventListener("descall:story-sticker", on);
    return () => window.removeEventListener("descall:story-sticker", on);
  }, [own, sid, has]);

  const mark = useCallback((stickerId, v) => {
    if (!alive.current) return;
    setPending((p) => {
      const next = { ...p };
      if (v) next[stickerId] = v;
      else delete next[stickerId];
      return next;
    });
  }, []);

  const run = useCallback(async (stickerId, answer, { leaving = false } = {}) => {
    if (!sid || own) return false;
    const layer = (story?.body?.layers || []).find((l) => l && l.id === stickerId) || null;
    const kind = layer?.kind || "";
    const before = cache.get(sid) || { ready: true, results: {}, at: 0 };
    const prev = before.results?.[stickerId] || null;
    if (kind === "voice" || kind === "countdown") {
      put(sid, { ...before, results: { ...before.results, [stickerId]: optimistic(prev, kind, answer, leaving) } });
    }
    mark(stickerId, leaving ? "leave" : "answer");
    try {
      const out = leaving ? await leaveSticker(sid, stickerId) : await answerSticker(sid, stickerId, answer);
      const cur = cache.get(sid) || before;
      const results = { ...(cur.results || {}), ...(out?.results || {}) };
      if (out && !out.results && out.result) results[stickerId] = out.result;
      put(sid, { ...cur, ready: true, results, features: out?.features || cur.features || null, at: Date.now() });
      return true;
    } catch (err) {
      const cur = cache.get(sid) || before;
      put(sid, { ...cur, results: { ...(cur.results || {}), [stickerId]: prev } });
      const code = String(err?.code || "");
      let key = "stoe.err.answer";
      if (code === "not_ready") key = kind === "countdown" ? "stkp.err.remind" : "stoe.err.answerNotReady";
      else if (code === "not_found") key = leaving ? "stkp.err.leave" : "stov.gone";
      else if (code === "ended") key = "stkp.err.ended";
      else if (leaving) key = "stkp.err.leave";
      else if (kind === "countdown") key = "stkp.err.remind";
      if (code === "ended") fetchResults(sid);
      showToast(t ? t(key) : "", "error");
      return false;
    } finally {
      mark(stickerId, null);
    }
  }, [sid, own, story, t, mark]);

  const onAnswer = useCallback((stickerId, answer) => run(stickerId, answer), [run]);
  const onLeave = useCallback((stickerId) => run(stickerId, null, { leaving: true }), [run]);

  if (!has) return null;
  const cur = cache.get(sid) || null;
  return {
    own,
    storyId: sid,
    // Answering never waits for the totals; only a server without the answers table says no.
    ready: cur ? cur.ready : true,
    loaded: Boolean(cur && !cur.failed),
    busy: Object.keys(pending).length > 0,
    pending,
    features: cur?.features || null,
    results: cur ? cur.results : {},
    onAnswer,
    onLeave,
    onTyping,
    onMention: onMention || null,
    onEnterVoice: onEnterVoice || null,
    onOpenResults: own ? onOpenResults || null : null,
  };
}
