import { useEffect, useState } from "react";
import { fetchLiveSnippets } from "../../../api/adaptiveSignup.js";
import { normalizeLiveSnippets, readLiveCache, writeLiveCache } from "./liveSnippetsCache.js";

const REFRESH_MS = 60 * 1000;
let lastGood = null; // survives a remount (card -> 2FA -> back)

/**
 * Live snippets around the sign-up card (GET /api/public-pages/live). Loaded after the card
 * is on screen (never delays it), refreshed every minute while the page is visible, the last
 * good answer kept when offline. Starts from the last answer of an earlier launch (local
 * cache, marked `cached`), so "N people are here" is there with the card instead of popping
 * in a moment later. null until there is any answer; { servers: [], ... } when there is
 * nothing public to show. `failed` (second value) is true once a load failed with nothing
 * to show, so the page can stop reserving the counter's place.
 */
export function useLiveSnippetsState({ enabled = true, delayMs = 400, fetcher = fetchLiveSnippets } = {}) {
  const [data, setData] = useState(() => lastGood || readLiveCache());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let timer = null;
    let ctl = null;
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        timer = setTimeout(load, REFRESH_MS);
        return;
      }
      ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      try {
        const next = await fetcher({ signal: ctl?.signal });
        if (alive && next && typeof next === "object") {
          lastGood = normalizeLiveSnippets(next);
          writeLiveCache(lastGood);
          setData(lastGood);
          setFailed(false);
        }
      } catch {
        /* keep the last answer */
        if (alive) setFailed(true);
      }
      if (alive) timer = setTimeout(load, REFRESH_MS);
    };
    timer = setTimeout(load, delayMs);
    return () => {
      alive = false;
      clearTimeout(timer);
      ctl?.abort();
    };
  }, [enabled, delayMs, fetcher]);
  return [data, failed];
}

export default function useLiveSnippets(options) {
  return useLiveSnippetsState(options)[0];
}

/** Tests only. */
export function __resetLiveSnippets() {
  lastGood = null;
}
