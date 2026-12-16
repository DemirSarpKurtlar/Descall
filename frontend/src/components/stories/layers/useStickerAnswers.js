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
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getStickerResults, answerSticker } from "../../../api/stories.js";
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
    .then((data) => put(id, { ready: data?.ready !== false, results: data?.results || {}, at: Date.now() }))
    .catch(() => {
      if (!cache.has(id)) put(id, { ready: true, results: {}, at: 0, failed: true });
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

const hasAnswerable = (story) => answerable(story?.body?.layers).length > 0;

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

export default function useStickerAnswers(story, { own = false, t, onTyping, onOpenResults } = {}) {
  const sid = story?.id ? String(story.id) : "";
  const has = useMemo(() => hasAnswerable(story), [story]);
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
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

  const onAnswer = useCallback(async (stickerId, answer) => {
    if (!sid || own) return false;
    setBusy(true);
    try {
      const out = await answerSticker(sid, stickerId, answer);
      const before = cache.get(sid)?.results || {};
      put(sid, { ready: true, results: { ...before, ...(out?.results || {}) }, at: Date.now() });
      return true;
    } catch (err) {
      const code = String(err?.code || "");
      showToast(t ? t(code === "not_ready" ? "stoe.err.answerNotReady" : code === "not_found" ? "stov.gone" : "stoe.err.answer") : "", "error");
      return false;
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [sid, own, t]);

  if (!has) return null;
  const cur = cache.get(sid) || null;
  return {
    own,
    // Answering never waits for the totals; only a server without the answers table says no.
    ready: cur ? cur.ready : true,
    loaded: Boolean(cur && !cur.failed),
    busy,
    results: cur ? cur.results : {},
    onAnswer,
    onTyping,
    onOpenResults: own ? onOpenResults || null : null,
  };
}
