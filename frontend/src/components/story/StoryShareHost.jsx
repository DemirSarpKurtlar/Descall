// App-level host of the streak story ("Seri ve rozet hikâyesi", draft A). A DM streak milestone
// (socket dm:streak:milestone, queued by lib/dmStreakStore.js) shows one compact toast with
// "Hikâyende paylaş" once the window is in front: once per pair + milestone on this device
// (localStorage descall:story-prompted). The toast, the celebration sheet's button and the
// window event descall:story-share ({ peerId, milestone, count }) open the share window.
// Badges open the same window from the "Rozet kazandın" popup (BadgeCelebration.jsx).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { useDmStreaks, dismissCelebration } from "../../lib/dmStreakStore";
import { resolveAvatarUrl, resolveDisplayName } from "../../lib/userProfile";
import { showToast } from "../../lib/toastBus.js";
import { STORY_SHARE_EVENT, markPrompted, promptKey, readPrompted } from "../../lib/storyShare.js";
import { buildAnniversaryStory, buildStreakStory } from "./storyScenes.js";
import { elapsed, elapsedLabel } from "../../lib/friendAnniversary.js";

const StoryShareWindow = lazy(() => import("./StoryShareWindow.jsx"));

const pageInFront = () => {
  if (typeof document === "undefined") return true;
  if (document.visibilityState === "hidden") return false;
  return typeof document.hasFocus !== "function" || document.hasFocus();
};
const isPhoneLayout = () => {
  try {
    return document.documentElement.classList.contains("glass-ui") || window.matchMedia("(max-width: 599px)").matches;
  } catch {
    return false;
  }
};
const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

function person(user) {
  if (!user) return null;
  return {
    username: user.username || "",
    displayName: resolveDisplayName(user) || user.username || "",
    avatarUrl: resolveAvatarUrl(user) || "",
    profileHidden: Array.isArray(user.profileHidden) ? user.profileHidden : [],
    unavailable: Boolean(user.unavailable),
    frozen: Boolean(user.frozen),
  };
}

export default function StoryShareHost({ friends = [], me = null }) {
  const { t, locale } = useLocale();
  const { celebrations, byPeer } = useDmStreaks();
  const [open, setOpen] = useState(null);
  const friendsRef = useRef(friends);
  friendsRef.current = friends;

  const friendOf = useCallback((peerId) => (friendsRef.current || []).find((f) => f && String(f.id) === String(peerId)) || null, []);

  // Toast once per pair + milestone, when the window is in front.
  useEffect(() => {
    const st = storage();
    const seen = new Set(readPrompted(st));
    const fresh = celebrations.filter((c) => !seen.has(promptKey(c.peerId, c.milestone)));
    if (!fresh.length) return undefined;
    let timer = 0;
    const fire = () => {
      if (!pageInFront()) return false;
      for (const c of fresh) {
        if (!markPrompted(st, promptKey(c.peerId, c.milestone))) continue;
        const friend = friendOf(c.peerId);
        const name = friend ? resolveDisplayName(friend) : "";
        const n = Number(c.count || c.milestone) || c.milestone;
        showToast(name ? t("sts.toastTitle", { name, n }) : t("sts.titleStreak", { n }), "success", {
          subtitle: t("sts.toastSub"),
          actionLabel: t("sts.shareStory"),
          onOpen: () => {
            // Same moment as the celebration sheet: the share window replaces it (like its own button).
            if (c.id) dismissCelebration(c.id);
            setOpen({ kind: "streak", peerId: c.peerId, milestone: c.milestone, count: n });
          },
        });
      }
      return true;
    };
    if (fire()) return undefined;
    const onFront = () => {
      if (fire()) cleanup();
    };
    const cleanup = () => {
      window.removeEventListener("focus", onFront);
      document.removeEventListener("visibilitychange", onFront);
      clearInterval(timer);
    };
    window.addEventListener("focus", onFront);
    document.addEventListener("visibilitychange", onFront);
    timer = setInterval(onFront, 4000);
    return cleanup;
  }, [celebrations, friendOf, t]);

  useEffect(() => {
    const onEvent = (e) => {
      const d = e?.detail || {};
      if (d.kind === "anniversary" && d.peerId && d.since) setOpen({ kind: "anniversary", peerId: String(d.peerId), since: String(d.since), day: String(d.day || "") });
      if (d.kind === "streak" && d.peerId) setOpen({ kind: "streak", peerId: String(d.peerId), milestone: Number(d.milestone) || null, count: Number(d.count) || Number(d.milestone) || 0 });
    };
    window.addEventListener(STORY_SHARE_EVENT, onEvent);
    return () => window.removeEventListener(STORY_SHARE_EVENT, onEvent);
  }, []);

  const story = useMemo(() => {
    if (open?.kind === "anniversary" && me) {
      const peer = person(friendOf(open.peerId));
      if (!peer) return null;
      const el = elapsed(open.since, open.day);
      const lab = elapsedLabel(el);
      return buildAnniversaryStory({ t, locale, me: person(me), peer, since: open.since, day: open.day, elapsedText: t(lab.key, lab.vars) });
    }
    if (!open || open.kind !== "streak" || !me) return null;
    const view = byPeer?.[String(open.peerId)] || null;
    const peer = person(friendOf(open.peerId));
    if (!peer) return null;
    const days = Math.max(Number(open.count) || 0, Number(view?.count) || 0, Number(open.milestone) || 0);
    return buildStreakStory({ t, locale, me: person(me), peer, days, milestone: open.milestone, startedOn: view?.startedOn || null });
    // The story is fixed once the window is open (a streak update must not restart the video).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, me?.id, locale]);

  if (!story) return null;
  return (
    <Suspense fallback={null}>
      <StoryShareWindow scene={story.scene} meta={story.meta} phone={isPhoneLayout()} onClose={() => setOpen(null)} />
    </Suspense>
  );
}
