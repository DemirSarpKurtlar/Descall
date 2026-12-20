import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchProfileShared } from "../../lib/profileCache.js";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Avatar } from "../ui/Avatar";
import StatusBadge from "../ui/StatusBadge";
import { pickAvatarUrl, resolveDisplayName } from "../../lib/userProfile";
import { cssUrl } from "../../lib/cssUrl";
import AdminBadge from "./AdminBadge";
import ProfileLinks from "./ProfileLinks.jsx";
import StreakBest from "../streaks/StreakBest.jsx";
import PremiumBadge from "../../premium/PremiumBadge.jsx";
import { NameEffectText, CountryBadge } from "../ui/Cosmetics";
import { artUrl } from "../../lib/stillArt.js";
import { useLocale, useT } from "../../context/LocaleContext";
import { apiBase } from "../../lib/nodeRouting";
import { getToken } from "../../lib/storage";
import { acceptProfilePayload } from "../../lib/profileModalState";
import { trDative } from "../../lib/trSuffix";
import { formatDate } from "../../i18n/format";
import {
  instantHoverProfile,
  cachedMutual,
  currentActivity,
  hoverCardModel,
  loadHoverProfile,
  loadMutual,
  mergeHoverProfile,
} from "../../lib/hoverProfile";
import { useHoverCardContext } from "./HoverCardContext";
import { cachedGlance, formatDuration, glanceQuery, loadGlance, presenceFromRow } from "../../lib/privacyTab";
import { Gamepad2, Volume2, Monitor, Send, Clock } from "../ui/Icon.jsx";
import StoryRing, { StoryNewChip } from "../stories/StoryRing.jsx";
import { CloseChip, CloseHoverActions } from "../closeFriends/CloseFriendBits.jsx";
import "../../styles/user-hover-card.css";
import FriendSince from "../anniversary/FriendSince.jsx";

// Descall+ game status card (the member's perk; the server decides who may see it).
const PremiumGameCard = lazy(() => import("../../premium/gaming/PremiumGameCard.jsx"));

/*
 * Desktop hover profile card, design C "Detaylı" (3.7.13, owner pick).
 * Banner, avatar with the name below the banner seam (it used to touch it),
 * badges, "Şu an" (voice channel or shared activity), Hakkında, Üyelik ·
 * Ortak (mutual friends + servers) and a message box that sends a DM
 * without leaving the chat. Shop items come from the full profile
 * (lib/hoverProfile.js). The card is interactive: MessageList keeps it open
 * while the pointer travels to it or is on it.
 */

const STATUS_CLASS = { online: "st-online", idle: "st-idle", dnd: "st-dnd", invisible: "st-invisible", offline: "st-offline" };
const CARD_WIDTH = 340;
const PAD = 8;

function clampPos(anchor, cardH = 360) {
  if (!anchor) return { left: PAD, top: PAD };
  let left = typeof anchor.x === "number" ? anchor.x : PAD;
  let top = typeof anchor.y === "number" ? anchor.y : PAD;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (left + CARD_WIDTH > vw - PAD) left = Math.max(PAD, (anchor.flipX ?? left) - CARD_WIDTH);
  if (left < PAD) left = PAD;
  if (top + cardH > vh - PAD) top = Math.max(PAD, vh - cardH - PAD);
  if (top < PAD) top = PAD;
  return { left, top };
}

function fallbackBanner(seed) {
  const hues = [220, 260, 280, 200, 340, 180, 30];
  let h = 0;
  for (const ch of String(seed || "user")) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const hue = hues[Math.abs(h) % hues.length];
  return `linear-gradient(135deg, hsl(${hue}, 65%, 30%) 0%, hsl(${(hue + 40) % 360}, 55%, 18%) 100%)`;
}

const authHeaders = () => ({ Authorization: `Bearer ${getToken()}` });

async function requestPublicProfile(id) {
  const res = await fetch(`${apiBase()}/auth/users/${encodeURIComponent(id)}`, { headers: authHeaders() });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return acceptProfilePayload(id, data?.user);
}

// Through the shared profile cache, so a profile window opened after a hover shows the real
// look at once (lib/profileCache.js).
const fetchPublicProfile = (id) => fetchProfileShared(id, requestPublicProfile);

// What this viewer may see of the person right now (Ayarlar › Gizlilik rules, server side):
// the live activity for server members too when the person shares it with them, and the
// "Descall'da bugün" time.
async function fetchGlance(id) {
  const res = await fetch(`${apiBase()}/api/activity/user/${encodeURIComponent(id)}/glance?${glanceQuery()}`, { headers: authHeaders() });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

async function fetchMutual(username) {
  const res = await fetch(`${apiBase()}/friends/mutual/${encodeURIComponent(username)}`, { headers: authHeaders() });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

function memberSinceLabel(iso, locale) {
  if (!iso) return "";
  return formatDate(iso, locale, { day: "numeric", month: "short", year: "numeric" });
}

function ActivityIcon({ kind }) {
  if (kind === "voice") return <Volume2 size={20} weight="bold" />;
  if (kind === "game") return <Gamepad2 size={20} weight="bold" />;
  return <Monitor size={20} weight="bold" />;
}

const LOOK_WAIT_MS = 700;

export default function UserHoverCard({ user, anchor, onPointerEnter, onPointerLeave, onClose, onOpenProfile }) {
  const t = useT();
  const { locale } = useLocale();
  const ctx = useHoverCardContext();
  const ref = useRef(null);
  const inputRef = useRef(null);
  const userId = user?.id;
  const [full, setFull] = useState(() => instantHoverProfile(userId));
  // The card waits (invisible) for the real profile instead of painting the base look and
  // swapping a moment later; after LOOK_WAIT_MS it shows what it has (slow network).
  const [lookReady, setLookReady] = useState(() => Boolean(instantHoverProfile(userId)));
  const [mutual, setMutual] = useState(() => (user?.username ? cachedMutual(user.username) : null));
  const [glance, setGlance] = useState(() => (userId ? cachedGlance(userId) : null));
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState(false);
  const [pos, setPos] = useState(() => clampPos(anchor));

  useEffect(() => {
    if (!userId) return undefined;
    let live = true;
    const instant = instantHoverProfile(userId);
    setFull(instant);
    setLookReady(Boolean(instant));
    setDraft("");
    setSent(false);
    const wait = instant ? null : setTimeout(() => { if (live) setLookReady(true); }, LOOK_WAIT_MS);
    loadHoverProfile(userId, fetchPublicProfile).then((data) => {
      if (!live) return;
      if (data) setFull(data);
      setLookReady(true);
    });
    return () => {
      live = false;
      if (wait) clearTimeout(wait);
    };
  }, [userId]);

  const isSelf = Boolean(ctx.meId && userId && String(ctx.meId) === String(userId));
  const username = user?.username || full?.username || "";
  useEffect(() => {
    if (!username || isSelf) return undefined;
    let live = true;
    setMutual(cachedMutual(username));
    loadMutual(username, fetchMutual).then((data) => {
      if (live && data) setMutual(data);
    });
    return () => {
      live = false;
    };
  }, [username, isSelf]);

  useEffect(() => {
    if (!userId || isSelf) return undefined;
    let live = true;
    setGlance(cachedGlance(userId));
    loadGlance(userId, fetchGlance).then((data) => {
      if (live) setGlance(data);
    });
    return () => {
      live = false;
    };
  }, [userId, isSelf]);

  // Escape closes; a click outside closes.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    const onDown = (e) => {
      // The close-friends "…" menu (CloseHoverActions) lives in document.body: part of the card.
      if (e.target?.closest?.(".clf-hc-menu")) return;
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [onClose]);

  const merged = mergeHoverProfile(user, full);
  const model = hoverCardModel(merged);
  const glancePresence = presenceFromRow(glance?.presence, userId);
  const activity =
    currentActivity(userId, ctx, Date.now(), { t, locale }) ||
    (glancePresence ? currentActivity(userId, { friendPresence: { [String(userId)]: glancePresence } }, Date.now(), { t, locale }) : null);
  const usageToday = !isSelf && glance?.usage && glance.usage.todaySec >= 60 ? glance.usage.todaySec : 0;

  useLayoutEffect(() => {
    if (!anchor) return;
    const h = ref.current?.offsetHeight || 360;
    setPos(clampPos(anchor, h));
  }, [anchor, userId, full, mutual, activity?.title, sent]);

  if (!merged || !anchor || !model) return null;

  const statusKey = merged.status && STATUS_CLASS[merged.status] ? merged.status : "offline";
  const statusLabel = { online: t("Online"), idle: t("Idle"), dnd: t("Do Not Disturb"), invisible: t("Invisible"), offline: t("Offline") }[statusKey];
  const display = resolveDisplayName(merged);
  const memberSince = memberSinceLabel(model.createdAt, locale);
  const mutualFriends = mutual?.friends || [];
  const mutualServers = mutual?.servers || [];
  const canMessage = !isSelf && typeof ctx.sendDm === "function" && userId;
  // Turkish needs the dative ("@Ayşe'ye mesaj gönder"); other languages use {name}.
  const messageVars = { name: `@${display}`, nameDat: locale === "tr" ? `@${trDative(display)}` : `@${display}` };

  const send = () => {
    const text = draft.trim();
    if (!text || !canMessage) return;
    ctx.sendDm(userId, text);
    setDraft("");
    setSent(true);
  };

  // Keep the card while someone is typing in it, even if the pointer wanders off.
  const leave = () => {
    if (document.activeElement === inputRef.current || draft.trim()) return;
    if (typeof document !== "undefined" && document.querySelector(".clf-hc-menu")) return;
    onPointerLeave?.();
  };

  const node = (
    <motion.div
      ref={ref}
      role="dialog"
      aria-label={display}
      className={["user-hover-card", "uhc2", "uhc3", model.auraClass, model.colorClass].filter(Boolean).join(" ")}
      data-testid="user-hover-card"
      style={{
        ...(model.colorStyle || {}),
        position: "fixed",
        left: pos.left,
        top: pos.top,
        zIndex: 4000,
        width: CARD_WIDTH,
        maxWidth: `calc(100vw - ${PAD * 2}px)`,
        maxHeight: `calc(100vh - ${PAD * 2}px)`,
        pointerEvents: lookReady ? undefined : "none",
      }}
      onPointerEnter={onPointerEnter}
      // React runs the header's onMouseLeave (which schedules the close) after this card's
      // onPointerEnter when the pointer lands on the card in one move: cancel again on the mouse
      // events, which React dispatches after that leave.
      onMouseEnter={onPointerEnter}
      onMouseMove={onPointerEnter}
      onPointerLeave={leave}
      initial={{ opacity: 0, scale: 0.96, y: 4 }}
      animate={lookReady ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.96, y: 4 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
    >
      <div
        className="uhc3-banner"
        style={{ background: model.bannerUrl ? `${cssUrl(artUrl(model.bannerUrl))} center/cover no-repeat` : fallbackBanner(merged.username || display) }}
      />
      <StoryNewChip userId={merged.id} className="uhc3-story" />
      <div className="uhc3-top">
        <button type="button" className="uhc3-avatar" onClick={() => onOpenProfile?.(merged)} aria-label={t("profile.hoverOpenProfile")}>
          <StoryRing userId={merged.id} size={84} testId="sto-ring-hover">
            <Avatar name={display} size={84} user={merged} imageUrl={pickAvatarUrl(merged)} animate="always" loading="eager" />
          </StoryRing>
          <StatusBadge status={statusKey} user={merged} />
        </button>
        <div className="uhc3-id">
          <button type="button" className="uhc3-name" onClick={() => onOpenProfile?.(merged)}>
            <NameEffectText user={merged}>{display}</NameEffectText>
            <AdminBadge user={merged} variant="inline" />
            <PremiumBadge user={merged} variant="inline" />
            {!isSelf ? <CloseChip userId={merged.id} className="uhc3-clf" /> : null}
          </button>
          <div className="uhc3-handle">
            @{merged.username || t("user")}
            <span className={`uhc3-status ${STATUS_CLASS[statusKey]}`}>
              <span className="uhc3-dot" /> {statusLabel}
            </span>
          </div>
        </div>
      </div>

      {!isSelf ? <FriendSince userId={merged.id} variant="hover" /> : null}
      {/* Yakın arkadaşlar (draft A): Hikâyeyi gör / Mesaj / "…" menu with add / remove, friends only. */}
      {!isSelf ? (
        <CloseHoverActions
          user={merged}
          onOpenProfile={(u) => onOpenProfile?.(u)}
          onMessage={(u) => {
            onClose?.();
            ctx.openDm?.(u);
          }}
          onClose={onClose}
        />
      ) : null}
      <div className="uhc-badges uhc3-badges"><CountryBadge user={merged} /></div>
      {model.customStatus ? <div className="uhc3-custom">{model.customStatus}</div> : null}
      {usageToday ? (
        <div className="uhc3-usage" data-testid="hover-usage">
          <Clock size={14} aria-hidden="true" />
          <span>{t("s4g.usageToday", { time: formatDuration(usageToday, t) })}</span>
        </div>
      ) : null}

      {activity ? (
        <div className="uhc3-sec" data-testid="hover-activity">
          <div className="uhc3-label">{t("profile.hoverNow")}</div>
          <div className="uhc3-act">
            <span className={`uhc3-act-ic is-${activity.kind}`}>
              {activity.iconUrl ? <img src={activity.iconUrl} alt="" /> : <ActivityIcon kind={activity.kind} />}
            </span>
            <span className="uhc3-act-text">
              <b>{activity.title}{activity.kind === "voice" && activity.subtitle ? ` · ${activity.subtitle}` : ""}</b>
              <span>
                {activity.kind === "voice"
                  ? t("profile.hoverPeople", { count: activity.count || 1 })
                  : activity.subtitle}
              </span>
            </span>
          </div>
        </div>
      ) : userId ? (
        <Suspense fallback={null}><PremiumGameCard userId={userId} /></Suspense>
      ) : null}

      {/* DM serisi: "En uzun seri" (nothing for 0 or when the owner hides it). */}
      {userId ? <StreakBest userId={userId} self={isSelf} compact className="uhc3-streak" /> : null}

      {/* Settings v4 "Profil": the person's links (only the ones they show this viewer). */}
      {model.links.length ? (
        <div className="uhc3-sec" data-testid="hover-links">
          <ProfileLinks links={model.links} variant="chip" />
        </div>
      ) : null}

      {model.bio || memberSince || mutualFriends.length || mutualServers.length ? (
        <div className="uhc3-sec">
          {model.bio ? (
            <>
              <div className="uhc3-label">{t("profile.about")}</div>
              <p className="uhc3-bio">{model.bio}</p>
            </>
          ) : null}
          {memberSince || mutualFriends.length || mutualServers.length ? (
            <>
              <div className="uhc3-label" style={model.bio ? { marginTop: 12 } : undefined}>
                {isSelf ? t("profile.memberSince") : t("profile.hoverMemberMutual")}
              </div>
              <div className="uhc3-meta">
                <span>{memberSince}</span>
                <span className="uhc3-mutual">
                  {mutualServers.length ? <em>{t("profile.hoverMutualServers", { count: mutualServers.length })}</em> : null}
                  {mutualFriends.length ? (
                    <span className="uhc3-faces" title={mutualFriends.map((f) => f.username).join(", ")}>
                      {mutualFriends.slice(0, 4).map((f) => (
                        <Avatar key={f.id} name={f.username} size={24} user={f} imageUrl={f.avatarUrl || null} />
                      ))}
                    </span>
                  ) : null}
                </span>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {canMessage ? (
        sent ? (
          <div className="uhc3-sent" role="status">
            <span>{t("profile.hoverSent")}</span>
            <button type="button" onClick={() => { onClose?.(); ctx.openDm?.(merged); }}>{t("profile.hoverGoChat")}</button>
          </div>
        ) : (
          <form
            className="uhc3-msg"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input
              ref={inputRef}
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t("shell.hover.message", messageVars)}
              aria-label={t("shell.hover.message", messageVars)}
            />
            <button type="submit" disabled={!draft.trim()} aria-label={t("shell.hover.message", messageVars)}>
              <Send size={18} weight="fill" />
            </button>
          </form>
        )
      ) : (
        <button type="button" className="uhc3-open" onClick={() => onOpenProfile?.(merged)}>{t("profile.hoverOpenProfile")}</button>
      )}
    </motion.div>
  );

  if (typeof document === "undefined") return node;
  return createPortal(node, document.body);
}
