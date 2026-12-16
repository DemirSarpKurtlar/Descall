/**
 * The person's own live activity (song / game) for the composer's "Şu an" card. AppLayout owns
 * the activity hook; it publishes here so the lazily loaded composer can read it without a
 * second process scan. Only music and game count (composerModel.nowFromActivity).
 */
import { useSyncExternalStore } from "react";
import { nowFromActivity } from "./composerModel.js";

let current = null;
let key = "";
const listeners = new Set();

export function publishNowActivity(activity) {
  const next = nowFromActivity(activity);
  const nextKey = next ? `${next.type}|${next.title}|${next.subtitle}|${next.startedAt || ""}` : "";
  if (nextKey === key) return;
  key = nextKey;
  current = next;
  for (const fn of listeners) fn();
}

export const getNowActivity = () => current;

export function useNowActivity() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getNowActivity,
    getNowActivity,
  );
}
