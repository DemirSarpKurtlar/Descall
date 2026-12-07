// Who is signed in to the help center: an account (descall.com handoff), a verified-email
// guest, or nobody. One /me check per page load when a token is stored.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, clearToken, getToken, saveToken } from "./api.js";

const SessionCtx = createContext(null);

export function SessionProvider({ children }) {
  const [me, setMe] = useState(null);
  const [checked, setChecked] = useState(() => !getToken());

  useEffect(() => {
    if (!getToken()) return;
    let live = true;
    api("/me", { auth: true })
      .then((out) => live && setMe(out?.me || null))
      .catch(() => live && setMe(null))
      .finally(() => live && setChecked(true));
    return () => {
      live = false;
    };
  }, []);

  const signIn = useCallback((token, who) => {
    saveToken(token, who?.kind);
    setMe(who || null);
    setChecked(true);
  }, []);

  const signOut = useCallback(() => {
    clearToken();
    setMe(null);
  }, []);

  const value = useMemo(() => ({ me, checked, signIn, signOut }), [me, checked, signIn, signOut]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  return useContext(SessionCtx);
}

/** The descall.com page that hands a one-time code back to this site (src/lib/supportHandoff.js). */
export function appSigninUrl(locale, loc = globalThis.location) {
  const host = String(loc?.hostname || "");
  const origin = host === "localhost" || host === "127.0.0.1" ? `${loc.protocol}//${loc.host}` : "https://descall.com";
  return `${origin}/app/support-signin?lang=${encodeURIComponent(String(locale).toLowerCase())}`;
}
