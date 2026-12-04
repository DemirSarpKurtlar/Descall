/**
 * descall.com/d/<handle>-<code>: the team link of "İlk gün planı" (first-week draft A).
 * Resolves the link (public GET /api/onboarding/team/landing/:slug), counts one anonymous open,
 * keeps the code for the sign-up that follows (lib/firstWeek.js, 2 h) and shows the personal
 * invite landing of the inviter (FriendInviteLanding: same sign-up flows, the ?ref= friendship
 * with the inviter). After the sign-up OnboardingProvider sends the kept code to /team/attach,
 * which befriends the inviter's first-week friend too.
 */
import { useEffect, useState } from "react";
import FriendInviteLanding from "../invites/FriendInviteLanding.jsx";
import { getTeamLanding, markTeamStarted, recordTeamOpen } from "../../api/onboarding";
import { parseTeamSlug, rememberTeamCode } from "../../lib/firstWeek";

function visitorKey() {
  try {
    let v = localStorage.getItem("descall:visitor");
    if (!v) {
      v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("descall:visitor", v);
    }
    return v;
  } catch {
    return "";
  }
}

function openedOnce(slug) {
  try {
    const key = `descall:teamOpened:${slug}`;
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, "1");
  } catch {
    /* count it */
  }
  return false;
}

export default function TeamInviteLanding({ slug, search = "", me = null, onSignup, onLogin, onDismiss, appleAvailable = true }) {
  const [landing, setLanding] = useState(null); // null = loading, { inviter } | { invalid: true }
  useEffect(() => {
    const ctrl = new AbortController();
    setLanding(null);
    getTeamLanding(slug, { signal: ctrl.signal })
      .then((d) => {
        if (!d?.inviter?.username) {
          setLanding({ invalid: true });
          return;
        }
        setLanding(d);
        if (!me) {
          try {
            rememberTeamCode(localStorage, { slug, code: d.code });
          } catch {
            /* private mode: the inviter friendship still works */
          }
          if (!openedOnce(slug)) recordTeamOpen({ slug, visitor: visitorKey() }).catch(() => null);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") setLanding({ invalid: true });
      });
    return () => ctrl.abort();
  }, [slug, me]);

  if (!landing) return null;
  // An invalid or not-yet-available link falls back to the handle's personal invite page.
  const username = landing.invalid ? parseTeamSlug(slug)?.handle || "" : landing.inviter.username;
  return (
    <FriendInviteLanding
      username={username}
      search={search}
      me={me}
      appleAvailable={appleAvailable}
      onSignup={() => {
        if (!landing.invalid) void markTeamStarted(slug);
        onSignup?.(username);
      }}
      onLogin={() => onLogin?.(username)}
      onDismiss={onDismiss}
    />
  );
}
