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
/** A request that has not answered by then fails (the page shows "Tekrar dene", never an endless "yükleniyor"). */
export const LADDER_TIMEOUT_MS = 15_000;
const caches = { full: { at: 0, data: null, promise: null }, summary: { at: 0, data: null, promise: null } };

function withTimeout(call, ms = LADDER_TIMEOUT_MS) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { ctrl?.abort(); } catch { /* ignore */ }
      const err = new Error("Invite ladder request timed out");
      err.code = "LADDER_TIMEOUT";
      reject(err);
    }, ms);
  });
  return Promise.race([call(ctrl ? { signal: ctrl.signal } : undefined), timeout]).finally(() => clearTimeout(timer));
}

const FETCH = {
  full: () => withTimeout((opts) => getInviteDashboard(opts)),
  summary: () => withTimeout((opts) => getInviteLadderSummary(opts)),
};

/**
 * A server without the ?summary=1 branch answers the whole dashboard there: that answer is
 * the page's data too (no second request, the page opens at once).
 */
export function isFullDashboard(data) {
  return Boolean(data && typeof data === "object" && !data.summary && data.milestones && (data.rules || data.username));
}

let fullWaiter = null;

export function loadLadder(kind = "full", force = false) {
  const c = caches[kind];
  const now = Date.now();
  if (!force && c.data && now - c.at < TTL_MS) return Promise.resolve(c.data);
  if (c.promise) return c.promise;
  const sum = caches.summary;
  if (kind === "full" && !force && isFullDashboard(sum.data) && now - sum.at < TTL_MS) {
    caches.full = { at: sum.at, data: sum.data, promise: null };
    return Promise.resolve(sum.data);
  }
  // A full answer that arrives through the summary request (older server) settles a pending
  // full request too, whichever of the two started first.
  const source =
    kind === "full"
      ? new Promise((resolve, reject) => {
          let done = false;
          const settle = (fn) => (v) => {
            if (done) return;
            done = true;
            fullWaiter = null;
            fn(v);
          };
          fullWaiter = settle(resolve);
          FETCH.full().then(settle(resolve), settle(reject));
        })
      : FETCH[kind]();
  c.promise = source
    .then((data) => {
      caches[kind] = { at: Date.now(), data: data || null, promise: null };
      if (kind === "summary" && isFullDashboard(data)) {
        if (fullWaiter) fullWaiter(data);
        else if (!caches.full.data) caches.full = { at: Date.now(), data, promise: null };
      }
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
