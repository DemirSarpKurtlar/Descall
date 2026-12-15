/**
 * Story editor (draft A), viewer side of the interactive stickers: loads the totals of the story
 * on screen (GET /api/stories/:id/stickers) when it has a poll / slider / question / voice invite,
 * answers them (POST .../stickers/:stickerId) and, for the owner, reloads when someone answers
 * (socket story:sticker -> window event descall:story-sticker). Returns the `interact` object
 * StoryLayers takes, or null when the story has nothing to answer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getStickerResults, answerSticker } from "../../../api/stories.js";
import { answerable } from "../../../lib/stories/layers.js";
import { showToast } from "../../../lib/toastBus.js";

export default function useStickerAnswers(story, { own = false, t, onTyping } = {}) {
  const sid = story?.id ? String(story.id) : "";
  const has = useMemo(() => answerable(story?.body?.layers).length > 0, [story]);
  const [state, setState] = useState({ sid: "", ready: false, results: {} });
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => {
    alive.current = false;
  }, []);

  const load = useCallback((id) => {
    getStickerResults(id)
      .then((data) => {
        if (!alive.current) return;
        setState((s) => (s.sid && s.sid !== id ? s : { sid: id, ready: data?.ready !== false, results: data?.results || {} }));
      })
      .catch(() => {
        if (alive.current) setState((s) => (s.sid === id ? s : { sid: id, ready: false, results: {} }));
      });
  }, []);

  useEffect(() => {
    if (!sid || !has) return;
    setState({ sid, ready: false, results: {} });
    load(sid);
  }, [sid, has, load]);

  useEffect(() => {
    if (!own || !sid || !has || typeof window === "undefined") return undefined;
    const on = (e) => {
      if (String(e?.detail?.storyId || "") === sid) load(sid);
    };
    window.addEventListener("descall:story-sticker", on);
    return () => window.removeEventListener("descall:story-sticker", on);
  }, [own, sid, has, load]);

  const onAnswer = useCallback(async (stickerId, answer) => {
    if (!sid || own) return false;
    setBusy(true);
    try {
      const out = await answerSticker(sid, stickerId, answer);
      if (alive.current) setState((s) => ({ sid, ready: true, results: { ...(s.sid === sid ? s.results : {}), ...(out?.results || {}) } }));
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
  return {
    own,
    ready: state.sid === sid && state.ready,
    busy,
    results: state.sid === sid ? state.results : {},
    onAnswer,
    onTyping,
  };
}
