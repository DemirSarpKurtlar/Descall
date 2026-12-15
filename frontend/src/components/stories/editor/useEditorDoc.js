/**
 * Story editor (draft A): the undoable document of the composer = { layers, media, bg }.
 * Every edit is one undo step; a drag / pinch / slider is one step from where it started
 * (live() while it moves, commit() when it ends); typing into the same field within a second
 * joins the previous step.
 *
 * The start of a live gesture is taken from the last rendered document (synchronously, not
 * inside a state updater), so live() + commit() in the same event make exactly one step.
 */
import { useCallback, useRef, useState } from "react";
import { createHistory, record, undo as undoH, redo as redoH, HISTORY_MAX } from "../../../lib/stories/layers.js";

export default function useEditorDoc(initial) {
  const [hist, setHist] = useState(() => createHistory(initial));
  const present = useRef(hist.present);
  present.current = hist.present;
  const base = useRef(null); // the state a live gesture started from
  const last = useRef({ key: null, at: 0 });

  /** One undo step. key = coalesce typing into the same field (within 1 s). */
  const set = useCallback((next, { key = null } = {}) => {
    const now = Date.now();
    const join = Boolean(key) && last.current.key === key && now - last.current.at < 1000;
    last.current = { key, at: now };
    setHist((h) => {
      const value = typeof next === "function" ? next(h.present) : next;
      if (join) return { ...h, present: value, future: [] };
      return record(h, value);
    });
  }, []);

  /** While a gesture moves: change the present without a step (the first call remembers the start). */
  const live = useCallback((next) => {
    if (!base.current) base.current = present.current;
    setHist((h) => ({ ...h, present: typeof next === "function" ? next(h.present) : next }));
  }, []);

  /** The gesture ended: one step from where it started (none when nothing changed). */
  const commit = useCallback(() => {
    const start = base.current;
    base.current = null;
    last.current = { key: null, at: 0 };
    if (!start) return;
    setHist((h) => {
      if (JSON.stringify(start) === JSON.stringify(h.present)) return h;
      const past = [...h.past, start];
      if (past.length > HISTORY_MAX) past.shift();
      return { past, present: h.present, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    base.current = null;
    last.current = { key: null, at: 0 };
    setHist((h) => undoH(h));
  }, []);
  const redo = useCallback(() => {
    base.current = null;
    last.current = { key: null, at: 0 };
    setHist((h) => redoH(h));
  }, []);
  const reset = useCallback((value) => {
    base.current = null;
    last.current = { key: null, at: 0 };
    setHist(createHistory(value));
  }, []);

  return { doc: hist.present, set, live, commit, undo, redo, reset, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0 };
}
