// App-level glue for special badges: socket events (granted / revoked / equipped on another
// device), the badge toast, the "Rozet kazandın" celebration for automatic grants
// (BadgeCelebration, lib/badgeCelebration.js) and the promo-code bridge in the current language.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { BadgeToast, showBadgeToast } from "./BadgeToast.jsx";
import { registerSpecialPromoBadges } from "./promoBridge.jsx";
import { ART_BY_ID } from "./specialBadgeArt.jsx";
import { equipMine, formatSerial, invalidateUser, loadCatalog, loadUserBadges, noteEquipped, userBadgesState } from "../../lib/specialBadges";
import { hapticImpactMedium, hapticSuccess, hapticWarning } from "../../lib/fluid/haptics";
import { translate } from "../../i18n";
import { openFeedbackModal } from "../../lib/feedbackNudge";
import { bugHuntToast } from "./bugHuntToast.js";
import {
  BADGE_PREFS_EVENT,
  badgeSharePreview,
  badgeShareToken,
  celebrationItem,
  dropIds,
  enqueue,
  markSeen,
  readBadgePrefs,
  shouldNotifyDesktop,
  wasSeen,
} from "../../lib/badgeCelebration.js";
import { OPEN_FORWARD_EVENT } from "../../lib/forwardMessage";

const BadgeCelebration = lazy(() => import("./BadgeCelebration.jsx"));
const CELEBRATED_CHANNEL = "descall-badge-celebrated";

const pageVisible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
// The popup waits until the window is in front: Electron never reports `hidden`, so a grant that
// lands while Descall sits behind other windows waits for focus (the desktop notice says so).
const pageInFront = () => pageVisible() && (typeof document === "undefined" || typeof document.hasFocus !== "function" || document.hasFocus());
const isPhoneLayout = () => {
  if (typeof window === "undefined") return false;
  try {
    return document.documentElement.classList.contains("glass-ui") || window.matchMedia("(max-width: 599px)").matches;
  } catch {
    return false;
  }
};
const prefersReducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

export default function SpecialBadgeHost({ socket, meId, meUsername = null, meDisplayName = null, meCreatedAt = null, meAvatarUrl = null }) {
  const { locale } = useLocale();
  const loc = useRef(locale);
  loc.current = locale;
  const [prefs, setPrefs] = useState(() => readBadgePrefs());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [queue, setQueue] = useState([]);
  const [visible, setVisible] = useState(pageInFront);
  const [enabledAuto, setEnabledAuto] = useState([]);
  const shown = useRef(new Set());
  const channel = useRef(null);

  useEffect(() => {
    const onPrefs = (e) => setPrefs(e?.detail && typeof e.detail === "object" ? e.detail : readBadgePrefs());
    const onVis = () => setVisible(pageInFront());
    // "Kartı aç" (the desktop notification): the card is already queued, just bring it up.
    const onNotif = (e) => {
      const d = e?.detail?.data && typeof e.detail.data === "object" ? e.detail.data : e?.detail;
      if (d?.type === "special-badge") setVisible(true);
    };
    window.addEventListener(BADGE_PREFS_EVENT, onPrefs);
    window.addEventListener("descall:notification-click", onNotif);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    window.addEventListener("blur", onVis);
    return () => {
      window.removeEventListener(BADGE_PREFS_EVENT, onPrefs);
      window.removeEventListener("descall:notification-click", onNotif);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      window.removeEventListener("blur", onVis);
    };
  }, []);

  // Seen on another tab of this browser: drop it here too (other devices: socket relay below).
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return undefined;
    const ch = new BroadcastChannel(CELEBRATED_CHANNEL);
    channel.current = ch;
    ch.onmessage = (e) => {
      const ids = Array.isArray(e?.data?.ids) ? e.data.ids : [];
      setQueue((q) => dropIds(q, ids.filter((id) => !shown.current.has(id))));
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, []);

  // Once on screen it stays (clicking another window must not restart the scene).
  const latched = useRef(false);
  const open = queue.length > 0 && (visible || latched.current);
  latched.current = open;
  // The "Sıradaki" card needs the switched-on automatic rules (60 s server cache).
  useEffect(() => {
    if (!open) return;
    import("../../api/specialBadges.js")
      .then((m) => m.getEnabledAutoBadges())
      .then((r) => setEnabledAuto(Array.isArray(r?.enabled) ? r.enabled : []))
      .catch(() => {});
  }, [open]);

  useEffect(() => { registerSpecialPromoBadges(locale); }, [locale]);
  useEffect(() => { if (meId) loadCatalog().catch(() => {}); }, [meId]);

  useEffect(() => {
    if (!socket || !meId) return undefined;
    const t = (k, v) => translate(loc.current, k, v);
    const nameOf = (id) => {
      const v = t(`badges.names.${id}`);
      return v && v !== `badges.names.${id}` ? v : id;
    };
    const onGranted = (p = {}) => {
      const id = p.id || p.badgeId;
      if (!ART_BY_ID[id]) return;
      invalidateUser(meId);
      loadUserBadges(meId, { fresh: true }).catch(() => {});
      loadCatalog({ fresh: true }).catch(() => {});
      hapticSuccess();
      const serial = formatSerial(p.serial);
      const fromName = p.from?.displayName || p.from?.username;
      // Automatic rules (lib/autoBadges) send why: { key: "badges.auto.<id>", vars }. With the
      // celebration switched off the toast carries that reason line.
      const reason = p.via === "auto" && /^badges\.auto\.[a-z0-9]{2,32}$/.test(String(p.reason?.key || ""))
        ? { key: p.reason.key, vars: p.reason.vars && typeof p.reason.vars === "object" ? p.reason.vars : {} }
        : null;
      // "Rozet kazandın": automatic grants open the celebration instead of the toast
      // (CELEBRATE_VIAS is the one switch; promo / admin grants keep the toast below).
      const item = celebrationItem(p, { prefs: prefsRef.current, known: (x) => Boolean(ART_BY_ID[x]) });
      if (item) {
        if (wasSeen(item)) return;
        setQueue((q) => enqueue(q, item));
        if (shouldNotifyDesktop(prefsRef.current, { visible: pageVisible(), focused: typeof document !== "undefined" && document.hasFocus() })) {
          import("../../lib/notificationService.js")
            .then(({ default: ns }) => ns.show({
              title: t("bcel.notify.title", { name: nameOf(id) }),
              body: t("bcel.notify.body"),
              tag: `special-badge-${id}`,
              data: { type: "special-badge", badgeId: id },
            }))
            .catch(() => {});
        }
        return;
      }
      const reasonText = reason ? t(reason.key, reason.vars) : "";
      const sub = p.via === "promo" ? t("badges.grantedVia", { serial })
        : p.via === "auto" ? (reasonText && reasonText !== reason.key ? `${reasonText} · ${serial}` : serial)
        : fromName ? t("badges.grantedBy", { name: fromName, serial }) : t("badges.grantedTeam", { serial });
      showBadgeToast({
        id,
        text: `${t("badges.newBadge")}: ${nameOf(id)} · ${sub}`,
        action: {
          label: t("badges.wearNow"),
          run: () => equipMine(meId, id).then(() => {
            hapticSuccess();
            showBadgeToast({ id, text: t("badges.toastOn", { name: nameOf(id) }) });
          }).catch(() => showBadgeToast({ text: t("badges.errEquip"), tone: "err" })),
        },
      });
    };
    const onRevoked = (p = {}) => {
      const id = p.id || p.badgeId;
      if (!ART_BY_ID[id]) return;
      if (userBadgesState(meId).data?.equipped === id) noteEquipped(meId, null);
      invalidateUser(meId);
      loadUserBadges(meId, { fresh: true }).catch(() => {});
      hapticWarning();
      showBadgeToast({ id, tone: "err", text: `${t("badges.revokedTitle")} · ${t("badges.revokedBody", { name: nameOf(id) })}` });
    };
    const onEquipped = (p = {}) => {
      const id = p.badgeId ?? null;
      if (id && !ART_BY_ID[id]) return;
      const serial = userBadgesState(meId).data?.badges?.find((b) => b.id === id)?.serial || 0;
      noteEquipped(meId, id ? { id, serial } : null);
    };
    // Bug Avcısı: an admin confirmed my bug (or shipped the fix). The thread card is in the
    // feedback window; this toast carries the badge (with its level) and opens the thread.
    const onBugHunt = (p = {}) => {
      if (!p.feedbackId || !p.entry) return;
      try { window.dispatchEvent(new CustomEvent("descall:feedback-live", { detail: { feedbackId: p.feedbackId, kind: "bughunt" } })); } catch { /* ignore */ }
      if (p.badge?.id) {
        invalidateUser(meId);
        loadUserBadges(meId, { fresh: true }).catch(() => {});
      }
      hapticSuccess();
      const toast = bugHuntToast(p, t, nameOf);
      showBadgeToast({
        ...toast,
        action: { label: t("bhunt.open"), run: () => openFeedbackModal({ feedbackId: p.feedbackId, source: "bughunt" }) },
      });
    };
    // Another device of mine opened these cards: drop the ones not on screen here.
    const onCelebrated = (p = {}) => {
      const ids = Array.isArray(p.ids) ? p.ids : [];
      setQueue((q) => dropIds(q, ids.filter((x) => !shown.current.has(x))));
    };
    socket.on("special-badge:celebrated", onCelebrated);
    socket.on("feedback:bughunt", onBugHunt);
    socket.on("special-badge:granted", onGranted);
    socket.on("special-badge:revoked", onRevoked);
    socket.on("special-badge:equipped", onEquipped);
    return () => {
      socket.off("special-badge:celebrated", onCelebrated);
      socket.off("feedback:bughunt", onBugHunt);
      socket.off("special-badge:granted", onGranted);
      socket.off("special-badge:revoked", onRevoked);
      socket.off("special-badge:equipped", onEquipped);
    };
  }, [socket, meId]);

  const t = useCallback((k, v) => translate(loc.current, k, v), []);
  const nameOf = useCallback((id) => {
    const v = t(`badges.names.${id}`);
    return v && v !== `badges.names.${id}` ? v : id;
  }, [t]);

  const onShown = useCallback((ids) => {
    const items = queue.filter((x) => ids.includes(x.id));
    ids.forEach((id) => shown.current.add(id));
    markSeen(items);
    try { socket?.emit?.("special-badge:celebrated", { ids }); } catch { /* ignore */ }
    try { channel.current?.postMessage({ ids }); } catch { /* ignore */ }
  }, [queue, socket]);
  const onClose = useCallback(() => {
    shown.current.clear();
    setQueue([]);
  }, []);
  const onFlip = useCallback(() => {
    hapticImpactMedium();
    if (prefsRef.current.sound) {
      import("../../lib/audioManager.js").then((m) => m.playSound("notification")).catch(() => {});
    }
  }, []);
  const onWear = useCallback(async (id) => {
    try {
      const res = await equipMine(meId, id);
      hapticSuccess();
      onClose();
      const prev = res?.previous || null;
      showBadgeToast({
        id,
        text: t("badges.toastOn", { name: nameOf(id) }),
        undo: prev && prev !== id ? () => equipMine(meId, prev).catch(() => {}) : undefined,
      });
    } catch {
      showBadgeToast({ text: t("badges.errEquip"), tone: "err" });
    }
  }, [meId, nameOf, onClose, t]);
  const onProfile = useCallback(() => {
    onClose();
    try {
      window.dispatchEvent(new CustomEvent("descall:open-profile", {
        detail: { user: { id: meId, username: meUsername, displayName: meDisplayName, avatarUrl: meAvatarUrl } },
      }));
    } catch { /* ignore */ }
  }, [meId, meUsername, meDisplayName, meAvatarUrl, onClose]);
  // Paylaş › Sohbete gönder: the "İlet" sheet with the badge card token, sent as a normal
  // message (not marked forwarded). The chat checks the sender really owns that badge.
  const onShareChat = useCallback((item) => {
    const token = badgeShareToken(item?.id, item?.serial);
    if (!token) return;
    onClose();
    try {
      window.dispatchEvent(new CustomEvent(OPEN_FORWARD_EVENT, {
        detail: {
          message: {
            id: `badge-${item.id}`,
            text: token,
            plain: true,
            sheetTitle: t("bcel.chat.sheetTitle"),
            sheetPreview: badgeSharePreview(token, { t, nameOf }),
          },
        },
      }));
    } catch { /* ignore */ }
  }, [onClose, t, nameOf]);

  const owned = (userBadgesState(meId).data?.badges || []).map((b) => b.id);
  return (
    <>
      <BadgeToast />
      {open && meId ? (
        <Suspense fallback={null}>
          <BadgeCelebration
            items={queue}
            me={{ id: meId, username: meUsername, displayName: meDisplayName, createdAt: meCreatedAt }}
            prefs={prefs}
            enabledAuto={enabledAuto}
            owned={owned}
            phone={isPhoneLayout()}
            reducedMotion={prefersReducedMotion()}
            onClose={onClose}
            onWear={onWear}
            onProfile={onProfile}
            onShareChat={onShareChat}
            onFlip={onFlip}
            onShown={onShown}
          />
        </Suspense>
      ) : null}
    </>
  );
}
