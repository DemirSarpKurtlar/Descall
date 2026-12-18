/**
 * Live facts around the sign-up card: the one live line under the card (owner pick draft A
 * "Odak", 18 Dec 2026; replaced the growth 1B ribbon and side snippet cards, which repeated
 * the same numbers 2-3 times and stretched with the window) and the "N people here" pill of
 * the web site's sign-up modal. Real data only (GET /api/public-pages/live: shown public
 * pages and platform aggregates, no names, no messages). Empty or unreachable: nothing
 * renders.
 */
import { useEffect, useMemo, useState } from "react";
import { useLocale, useT } from "../../../context/localeContextInstance";
import { Users, UserPlus } from "../../ui/Icon.jsx";
import { liveLineModel, nextLiveIndex, LIVE_LINE_ROTATE_MS } from "./liveLine.js";

export function fmtNumber(n, locale) {
  try {
    return new Intl.NumberFormat(locale || "en").format(Number(n) || 0);
  } catch {
    return String(Number(n) || 0);
  }
}

function hueOf(s) {
  let h = 0;
  for (const c of String(s || "")) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

export function initials(name, locale) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  const pick = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
  try {
    return pick.toLocaleUpperCase(locale || undefined);
  } catch {
    return pick.toUpperCase();
  }
}

export function eventTime(iso, locale, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sameDay = d.toDateString() === now.toDateString();
  try {
    return new Intl.DateTimeFormat(locale || "en", sameDay ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(11, 16);
  }
}

function ServerIcon({ s, locale, size }) {
  return (
    <span className="asu-sv" style={{ "--h": hueOf(s.slug || s.name), ...(size ? { "--sv": `${size}px` } : null) }} aria-hidden="true">
      {s.iconUrl ? <img src={s.iconUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : initials(s.name, locale)}
    </span>
  );
}

/** Sentence with one bold part: the phrase is translated whole, the part goes in by a marker. */
function withBold(text, bold) {
  const parts = String(text).split("\u0001");
  return parts.flatMap((part, i) => (i === 0 ? [part] : [<b key={i}>{bold}</b>, part]));
}

/**
 * The second line's index: moves on every LIVE_LINE_ROTATE_MS while there are 2+ servers,
 * the window is visible and the app is not idle / backgrounded (html.app-idle,
 * html.app-backgrounded: lib/appVisibility.js). A plain timer, never a CSS loop.
 */
function useRotation(length) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!(length > 1)) return undefined;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined") {
        if (document.visibilityState === "hidden") return;
        const cl = document.documentElement.classList;
        if (cl.contains("app-idle") || cl.contains("app-backgrounded")) return;
      }
      setIndex((i) => nextLiveIndex(i, length));
    }, LIVE_LINE_ROTATE_MS);
    return () => window.clearInterval(id);
  }, [length]);
  return length > 0 ? index % length : 0;
}

function ItemText({ item, t, locale }) {
  const n = (v) => fmtNumber(v, locale);
  const what =
    item.kind === "voice"
      ? t("{count} in voice", { count: n(item.count) })
      : item.kind === "online"
        ? t("{count} online", { count: n(item.count) })
        : item.kind === "event"
          ? `${item.title}${item.startsAt ? ` ${eventTime(item.startsAt, locale)}` : ""}`
          : t("{members} members", { members: n(item.count) });
  return (
    <>
      <b>{item.name}</b>
      <span className="asu-ll-sep"> · </span>
      {what}
    </>
  );
}

/**
 * The live line under the card (owner pick draft A "Odak", 18 Dec 2026): overlapping icons
 * of the servers it names, "N people online right now" with a green dot (pulses twice, then
 * still), the busiest public server on the second line (the next one every 6 s), and
 * "+N today" on the right. Each fact once, nowhere else on the page. Nothing live at all: not
 * drawn. `reserve` (phone): until the first answer, a still placeholder of the same size
 * holds the place, so the card does not move when it arrives.
 */
export function LiveLine({ data, reserve = false, phone = false }) {
  const t = useT();
  const { locale } = useLocale();
  const model = useMemo(() => liveLineModel(data), [data]);
  const index = useRotation(model.items.length);
  if (!data) {
    if (!reserve) return null;
    return <div className="asu-ll is-wait" aria-hidden="true" data-testid="asu-live-wait" />;
  }
  if (model.empty) return null;
  const item = model.items[index] || null;
  const people = t("{count, plural, one {# person} other {# people}}", { count: model.online });
  return (
    <div className="asu-ll" data-testid="asu-live-line" role="group" aria-label={t("Live on Descall")}>
      {model.icons.length ? (
        <span className="asu-ll-stack">
          {/* Phone: only the server the second line names (room for the text, as in the draft). */}
          {(phone && item ? [item.icon] : model.icons).map((s) => (
            <ServerIcon key={s.slug || s.name} s={s} locale={locale} size={phone ? 30 : 28} />
          ))}
        </span>
      ) : (
        <span className="asu-ll-solo" aria-hidden="true">
          <Users size={phone ? 16 : 15} />
        </span>
      )}
      <div className="asu-ll-tx">
        {model.online ? (
          <div className="asu-ll-l1">
            <i className="asu-dot is-twice" aria-hidden="true" />
            <span>{withBold(t("{people} online right now", { people: "\u0001" }), people)}</span>
          </div>
        ) : null}
        {item ? (
          <div className={`asu-ll-l2${model.online ? "" : " is-main"}`} key={item.key} data-testid="asu-live-item">
            <ItemText item={item} t={t} locale={locale} />
          </div>
        ) : null}
      </div>
      {model.joined ? (
        <span className="asu-ll-today" title={t("{count} joined today", { count: fmtNumber(model.joined, locale) })}>
          <UserPlus size={14} aria-hidden="true" />
          <span>{withBold(t("+{count} today", { count: "\u0001" }), fmtNumber(model.joined, locale))}</span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * "N people are here right now". `reserve`: until the first count arrives, a quiet placeholder
 * of the same size holds its place (phone bottom strip), so nothing pops in or moves.
 */
export function HerePill({ data, short = false, reserve = false, withJoined = false }) {
  const t = useT();
  const { locale } = useLocale();
  const online = Number(data?.platform?.online) || 0;
  if (online <= 0) {
    if (!reserve || data) return null;
    return (
      <span className={`${short ? "asu-livepill" : "asu-herepill"} is-wait`} aria-hidden="true" data-testid="asu-here-wait">
        <i className="asu-dot" />
        <span className="asu-skel" />
      </span>
    );
  }
  const count = fmtNumber(online, locale);
  const pill = (
    <span className={short ? "asu-livepill" : "asu-herepill"} role="status">
      <i className="asu-dot is-pulse" aria-hidden="true" />
      {short ? t("{count} here", { count }) : t("{count} people are here right now", { count })}
    </span>
  );
  // withJoined (desktop title, no server snippets beside the card): today's sign-ups next to
  // the live count, so the number is still on the page without a lone side card.
  const joined = Number(data?.platform?.joinedToday) || 0;
  if (short || !withJoined || joined <= 0) return pill;
  return (
    <span className="asu-herepills">
      {pill}
      <span className="asu-herepill is-joined" data-testid="asu-joined-pill">
        <Users size={12} aria-hidden="true" />
        {t("{count} joined today", { count: fmtNumber(joined, locale) })}
      </span>
    </span>
  );
}
