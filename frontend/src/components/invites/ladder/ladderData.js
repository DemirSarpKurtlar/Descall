/**
 * Davet merdiveni data: the full dashboard (GET /api/invites/me) for the page and the small
 * summary (?summary=1: milestones, badge steps, the two rewards) for the desk-nav row and its
 * mini card. One request per kind is shared by every mounted reader for a minute; the socket
 * relay ("descall:invites-update") and a nudge refetch at once.
 */
import { useCallback, useEffect, useState } from "react";
import { getInviteDashboard, getInviteLadderSummary } from "../../../api/invites.js";
import { INVITES_UPDATE_EVENT } from "../../../lib/inviteShare.js";

const TTL_MS = 60_000;
const caches = { full: { at: 0, data: null, promise: null }, summary: { at: 0, data: null, promise: null } };
const FETCH = { full: () => getInviteDashboard(), summary: () => getInviteLadderSummary() };

export function loadLadder(kind = "full", force = false) {
  const c = caches[kind];
  const now = Date.now();
  if (!force && c.data && now - c.at < TTL_MS) return Promise.resolve(c.data);
  if (c.promise) return c.promise;
  c.promise = FETCH[kind]()
    .then((data) => {
      caches[kind] = { at: Date.now(), data: data || null, promise: null };
      // The page's full answer holds everything the summary has.
      if (kind === "full" && data) caches.summary = { at: Date.now(), data: { summary: true, milestones: data.milestones, badgeSteps: data.badgeSteps, rules: data.rules }, promise: null };
      return caches[kind].data;
    })
    .catch((err) => {
      caches[kind] = { ...caches[kind], promise: null };
      throw err;
    });
  return c.promise;
}

/** Local change (a nudge): patch the cached rows so the next reader sees it. */
export function patchLadder(fn) {
  const c = caches.full;
  if (c.data) c.data = fn(c.data) || c.data;
}

export function useInviteLadder(kind = "full", { enabled = true } = {}) {
  const [state, setState] = useState(() => ({ data: caches[kind].data, error: null, at: caches[kind].at || Date.now() }));
  const refresh = useCallback(
    (force) =>
      loadLadder(kind, force)
        .then((data) => setState({ data, error: null, at: caches[kind].at || Date.now() }))
        .catch((error) => setState((s) => ({ ...s, error }))),
    [kind],
  );
  useEffect(() => {
    if (!enabled) return undefined;
    void refresh(false);
    const onUpdate = () => void refresh(true);
    window.addEventListener(INVITES_UPDATE_EVENT, onUpdate);
    return () => window.removeEventListener(INVITES_UPDATE_EVENT, onUpdate);
  }, [enabled, refresh]);
  const setData = useCallback((fn) => {
    patchLadder(fn);
    setState((s) => ({ ...s, data: s.data ? fn(s.data) || s.data : s.data }));
  }, []);
  return { ...state, refresh, setData };
}
