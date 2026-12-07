import { useEffect, useState } from "react";
import { api } from "./api.js";

const cache = new Map();
const TTL_MS = 60 * 1000;

/** GET an /api/support path: { data, error, loading, reload }. Public reads are cached for a minute. */
export function useApi(path, { auth = false, skip = false } = {}) {
  const key = `${auth ? "a" : "p"}|${path}`;
  const hit = !auth && cache.get(key);
  const fresh = hit && Date.now() - hit.at < TTL_MS ? hit.data : null;
  const [state, setState] = useState({ data: fresh, error: null, loading: !fresh && !skip });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (skip || !path) return undefined;
    const c = !auth && cache.get(key);
    if (c && Date.now() - c.at < TTL_MS && tick === 0) {
      setState({ data: c.data, error: null, loading: false });
      return undefined;
    }
    const ctrl = new AbortController();
    setState((s) => ({ data: s.data, error: null, loading: true }));
    api(path, { auth, signal: ctrl.signal })
      .then((data) => {
        if (!auth) cache.set(key, { at: Date.now(), data });
        setState({ data, error: null, loading: false });
      })
      .catch((error) => {
        if (error?.name === "AbortError") return;
        setState({ data: null, error, loading: false });
      });
    return () => ctrl.abort();
  }, [key, skip, tick]);

  return { ...state, reload: () => setTick((n) => n + 1) };
}

export function forget(prefix) {
  for (const k of cache.keys()) if (k.includes(prefix)) cache.delete(k);
}
