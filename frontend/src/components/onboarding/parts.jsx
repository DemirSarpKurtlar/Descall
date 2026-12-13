/** Small pieces shared by the "Başla panosu" screens (avatars, server icons, sparklines, toasts). */
import "../../styles/onboarding.css";
import { useId } from "react";
import { avatarTone, initial, serverInitials, serverTone, sparkArea, sparkPath, splitRich, RICH } from "../../lib/onboarding";
import { Award, Coins, Users, Calendar, Copy, Sparkles } from "../ui/Icon.jsx";
import { showToast } from "../../lib/toastBus.js";

const PLAN_TOAST = new Set(["friend", "first_message", "team", "voice", "reach"]);
const INFO_ICON = { team: Users, plan: Calendar, copy: Copy, live: Sparkles };

export function Avatar({ name, src, size = 32, online = false, speaking = false, toneKey }) {
  return (
    <span className={`onb-av ${src ? "" : avatarTone(toneKey || name)}${speaking ? " is-speaking" : ""}`} style={{ "--s": `${size}px` }} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : initial(name)}
      {online ? <i /> : null}
    </span>
  );
}

export function ServerIcon({ server, size = 36, official = false }) {
  const name = server?.name || "";
  if (official) {
    return (
      <span className="onb-si is-official" style={{ "--s": `${size}px` }} aria-hidden="true">
        <img src={server?.iconUrl || "/brand/descall-icon-small.svg"} alt="" />
      </span>
    );
  }
  return (
    <span className={`onb-si ${server?.iconUrl ? "" : serverTone(server?.id || name)}`} style={{ "--s": `${size}px` }} aria-hidden="true">
      {server?.iconUrl ? <img src={server.iconUrl} alt="" loading="lazy" decoding="async" /> : serverInitials(name)}
    </span>
  );
}

export function Spark({ values, color = "#8FA6FF", w = 120, h = 24, label }) {
  const gid = useId().replace(/:/g, "");
  const d = sparkPath(values, w, h);
  if (!d) return <svg className="onb-spark" viewBox={`0 0 ${w} ${h}`} aria-hidden="true" />;
  return (
    <svg className="onb-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"}>
      <defs>
        <linearGradient id={`g${gid}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.32" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={sparkArea(values, w, h)} fill={`url(#g${gid})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Coin({ size = 16 }) {
  return <span className="onb-coin" style={{ width: size, height: size }} aria-hidden="true" />;
}

/** "Descall'da şu an {count} çevrimiçi" with the count in bold. */
export function Rich({ text, bold, className }) {
  const [a, b] = splitRich(text);
  return (
    <span className={className}>
      {a}
      <b className="tnum">{bold}</b>
      {b}
    </span>
  );
}
export { RICH };

/**
 * Start screen notices (DesCoin earned, badge, info, error) go to the shared toast stack
 * (draft A "Cam kart", context/ToastContext.jsx). `t` = the caller's translator.
 */
export function showOnbToast(t, x) {
  if (!x) return null;
  const meta = { className: "is-onb" };
  if (x.ms) meta.duration = x.ms;
  if (x.kind === "badge") {
    meta.icon = Award;
    meta.subtitle = t("onb.toast.badgeSub", { n: x.amount });
    return showToast(t("onb.toast.badgeTitle"), "success", meta);
  }
  if (x.kind === "error") return showToast(x.text, "error", meta);
  if (x.kind === "info") {
    meta.icon = INFO_ICON[x.icon] || Sparkles;
    return showToast(x.text, "info", meta);
  }
  meta.icon = Coins;
  const text = x.capped
    ? t("onb.toast.capped")
    : t(`${PLAN_TOAST.has(x.step) ? "fw" : "onb"}.toast.step.${x.step}`, { n: x.amount });
  return showToast(text, "success", meta);
}
