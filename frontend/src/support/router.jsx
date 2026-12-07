// A small history router for the help center (a handful of pages, no app router needed).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { parsePath } from "./routes.mjs";

const RouterCtx = createContext(null);

/** "/__support" on the dev server, "" in production. */
export function basePath(pathname = globalThis.location?.pathname || "") {
  return pathname === "/__support" || pathname.startsWith("/__support/") ? "/__support" : "";
}

function readLocation(base) {
  const loc = globalThis.location;
  const path = loc.pathname.slice(base.length) || "/";
  const query = new URLSearchParams(loc.search);
  return { path, query, hash: loc.hash, route: parsePath(path) };
}

export function RouterProvider({ children }) {
  const base = useMemo(() => basePath(), []);
  const [state, setState] = useState(() => readLocation(base));

  useEffect(() => {
    const onPop = () => setState(readLocation(base));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [base]);

  const navigate = useCallback(
    (to, { replace = false, keepScroll = false } = {}) => {
      const url = `${base}${to}`;
      if (replace) history.replaceState(null, "", url);
      else history.pushState(null, "", url);
      setState(readLocation(base));
      if (!keepScroll) window.scrollTo({ top: 0 });
    },
    [base],
  );

  const value = useMemo(() => ({ ...state, base, navigate }), [state, base, navigate]);
  return <RouterCtx.Provider value={value}>{children}</RouterCtx.Provider>;
}

export function useRouter() {
  return useContext(RouterCtx);
}

/** An <a> that navigates in place for plain left clicks (new tab / modifiers keep the browser default). */
export function Link({ to, children, onClick, ...rest }) {
  const { base, navigate } = useRouter();
  const handle = (e) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={`${base}${to}`} onClick={handle} {...rest}>
      {children}
    </a>
  );
}
