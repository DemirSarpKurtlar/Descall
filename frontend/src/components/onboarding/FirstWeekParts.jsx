/**
 * "İlk gün planı": the pieces the desktop page (StartDashboard, first-week-v2 draft B,
 * docs/design/first-week-v2/draft-b.html), the phone page (PhoneStart, first-week draft A,
 * docs/design/first-week/draft-a.html) and the sidebar row share.
 * Every action lives in OnboardingContext; these only render. Styles: styles/first-week.css.
 */
import "../../styles/first-week.css";
import { useT } from "../../context/LocaleContext";
import { useOnboarding } from "./OnboardingContext";
import { trAccusative, trDative, trGenitive, trLocative } from "../../lib/trSuffix";
import { formatRelativeTime } from "../../i18n/format";
import { displayLink, hourLabel, PLAN_HOURS, ringDash, rowReward, tanidikMeta, teamSeats } from "../../lib/firstWeek";
import { Calendar, Camera, Check, Copy, Download, Link2, MessageCircle, Phone, Plus, QrCode, Upload, UserPlus, Users, X } from "../ui/Icon.jsx";

/** Name cases the copy needs: Turkish suffixes, the plain name elsewhere. */
export function nameVars(locale, name) {
  const tr = locale === "tr";
  return {
    name,
    nameGen: tr ? trGenitive(name) : name,
    nameDat: tr ? trDative(name) : name,
    nameAcc: tr ? trAccusative(name) : name,
  };
}

function hue(key) {
  const s = String(key || "");
  // FNV-1a, so ids that differ in one digit still land far apart on the wheel.
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 360;
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  const pick = (w) => Array.from(w)[0] || "";
  const two = parts.length > 1 ? pick(parts[0]) + pick(parts[parts.length - 1]) : Array.from(parts[0] || "?").slice(0, 2).join("");
  return two.toLocaleUpperCase();
}

/** Round avatar: photo, else initials on a stable hue; dot = online / off. */
export function FwAvatar({ user, size = 34, dot = null }) {
  const name = user?.displayName || user?.username || "";
  const src = user?.avatarUrl || null;
  return (
    <span className="fw-av" style={{ "--s": `${size}px`, "--h": hue(user?.id || name) }} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : initials(name)}
      {dot ? <i className={`fw-dot${dot === "off" ? " is-off" : ""}`} /> : null}
    </span>
  );
}

export function FwCoin({ n, plus = true, big = false }) {
  return (
    <span className={`fw-coin${big ? " is-big" : ""}`}>
      <i aria-hidden="true" />
      {plus ? `+${n}` : n}
    </span>
  );
}

export function FwCheck({ state }) {
  return (
    <span className={`fw-check${state === "done" ? " is-done" : state === "now" ? " is-now" : ""}`} aria-hidden="true">
      {state === "done" ? <Check size={14} weight="bold" /> : null}
    </span>
  );
}

export function FwRing({ done, total, size = 74 }) {
  const t = useT();
  const r = (size - 12) / 2;
  return (
    <div className="fw-ring" style={{ width: size, height: size }} role="img" aria-label={t("fw.plan.ringAria", { done, total })}>
      <svg width={size} height={size} aria-hidden="true">
        <defs>
          <linearGradient id="fw-ring-g">
            <stop offset="0" stopColor="#8aa2ff" />
            <stop offset="1" stopColor="#587af5" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--fw-ring-track)" strokeWidth="7" fill="none" />
        {/* At 0 the round cap would draw a dot: keep the arc (it animates) but hide it. */}
        <circle cx={size / 2} cy={size / 2} r={r} stroke="url(#fw-ring-g)" strokeWidth="7" fill="none" strokeLinecap="round" strokeOpacity={done > 0 ? 1 : 0} strokeDasharray={ringDash(done, total, r)} />
      </svg>
      <b className="tnum">
        {done}/{total}
      </b>
    </div>
  );
}

/** Subtitle of a plan row. */
export function stepSubtitle(t, o, item, { phone = false } = {}) {
  const name = o.pairName;
  const v = nameVars(o.locale, name);
  const plan = o.plan || {};
  switch (item.id) {
    case "friend":
      return item.done && name ? t("fw.step.friend.sDone", v) : t("fw.step.friend.s");
    case "first_message": {
      if (!name) return t("fw.step.first_message.sNoPair");
      if (item.done && o.pair?.replyAt) return t("fw.step.first_message.sReply", { ...v, ago: formatRelativeTime(o.pair.replyAt, o.locale) });
      if (item.done) return t("fw.step.first_message.sSent", v);
      return t("fw.step.first_message.s", v);
    }
    case "team":
      if (item.done) return t("fw.step.team.sDone");
      if (!name) return t("fw.step.team.sNoPair");
      return phone ? t("fw.step.team.sShort", v) : t("fw.step.team.s", v);
    case "voice": {
      if (item.done) return t("fw.step.voice.sDone");
      if (!name) return t("fw.step.voice.sNoPair");
      const vp = plan.voicePlan;
      if (phone && vp) return t(vp.tomorrow ? "fw.step.voice.plannedTomorrow" : "fw.step.voice.planned", { ...v, time: hourLabel(vp.hour) });
      return t("fw.step.voice.s", v);
    }
    case "reach":
      return item.done ? t("fw.step.reach.sDone") : t("fw.step.reach.s");
    default:
      return "";
  }
}

/** Team link + Kopyala. */
export function LinkBox({ compact = false }) {
  const t = useT();
  const o = useOnboarding();
  const url = o.plan?.teamLink?.url || "";
  return (
    <div className={`fw-lnk${compact ? " is-compact" : ""}`} role="group" aria-label={t("fw.link.aria")}>
      <Link2 size={compact ? 14 : 16} aria-hidden="true" />
      <span className="fw-grow fw-ellip" data-testid="fw-link">{url ? displayLink(url) : t("fw.link.none")}</span>
      <button type="button" className="fw-btn sm" onClick={() => void o.shareTeam("copy")} disabled={!url}>
        {compact ? null : <Copy size={14} aria-hidden="true" />}
        {t("fw.link.copy")}
      </button>
    </div>
  );
}

const SHARES = [
  { id: "wa", Icon: MessageCircle, tone: "wa" },
  { id: "ig", Icon: Camera, tone: "ig" },
  { id: "qr", Icon: QrCode, tone: "mute" },
  { id: "other", Icon: Upload, tone: "mute" },
];

export function ShareTiles({ phone = false }) {
  const t = useT();
  const o = useOnboarding();
  const disabled = !o.plan?.teamLink?.url;
  return (
    <>
      <div className="fw-shr" role="group">
        {SHARES.map(({ id, Icon, tone }) => (
          <button
            key={id}
            type="button"
            className={`fw-s${id === "qr" && o.qr ? " is-on" : ""}`}
            disabled={disabled}
            aria-expanded={id === "qr" ? Boolean(o.qr) : undefined}
            onClick={() => void o.shareTeam(id)}
            data-share={id}
          >
            <span className={`fw-bx is-${tone}`} aria-hidden="true">
              <Icon size={14} />
            </span>
            {t(id === "qr" ? (phone ? "fw.share.qrShort" : "fw.share.qr") : `fw.share.${id}`)}
          </button>
        ))}
      </div>
      {o.qr ? (
        <div className="fw-qr" data-testid="fw-qr">
          {o.qr.state === "ready" ? (
            // Server-rendered SVG of our own link (qrcode package, no script, no external refs).
            <span className="fw-qr-img" dangerouslySetInnerHTML={{ __html: o.qr.svg }} />
          ) : (
            <span className="fw-qr-img is-empty" />
          )}
          <div className="fw-grow">
            <b>{t("fw.share.qr")}</b>
            <small>{o.qr.state === "error" ? t("fw.err.generic") : t("fw.share.qrHint")}</small>
          </div>
          <button type="button" className="fw-btn ghost icon sm" onClick={o.closeQr} aria-label={t("fw.share.close")}>
            <X size={14} />
          </button>
        </div>
      ) : null}
    </>
  );
}

/** "Bağlantın 2 kez açıldı. Biri şu an kayıt oluyor." */
export function LiveLine({ phone = false }) {
  const t = useT();
  const o = useOnboarding();
  const link = o.plan?.teamLink;
  if (!link) return null;
  const opens = Number(link.opens) || 0;
  const parts = [opens > 0 ? t("fw.live.opens", { n: opens }) : t("fw.live.none")];
  if (!phone && link.signingUp) parts.push(t("fw.live.signingUp"));
  return (
    <div className={`fw-live${link.signingUp ? " is-hot" : ""}`} role="status" data-testid="fw-live">
      <span className="fw-pl" aria-hidden="true" />
      <span className="fw-grow">{phone ? parts[0].replace(/\.$/, "") : parts.join(" ")}</span>
      {!phone && link.signingUp ? (
        <span className="fw-ghostav sm" aria-hidden="true">
          <UserPlus size={14} />
        </span>
      ) : null}
    </div>
  );
}

/** 20:00 / 21:00 / 22:00. `seg` = the desktop segment look (first-week-v2 draft B), else pills (phone). */
export function HourChips({ seg = false }) {
  const t = useT();
  const o = useOnboarding();
  const on = o.plan?.voicePlan?.hour ?? null;
  const off = Boolean(o.busy.plan) || !o.pair;
  return (
    <div className={`fw-hours${seg ? " is-seg" : ""}${seg && off ? " is-off" : ""}`} role="group" aria-label={t("fw.step.voice.t")}>
      {PLAN_HOURS.map((h) => (
        <button
          key={h}
          type="button"
          className={`fw-chip sm${on === h ? " is-on" : ""}`}
          aria-pressed={on === h}
          aria-label={t("fw.remind.hourAria", { time: hourLabel(h) })}
          disabled={off}
          onClick={() => void o.setPlanHour(h)}
        >
          {hourLabel(h)}
        </button>
      ))}
    </div>
  );
}

/** "Mert'in tanıdıkları": desktop rows, phone cards. Counts only, the server filtered privacy. */
export function Tanidiklar({ phone = false }) {
  const t = useT();
  const o = useOnboarding();
  const list = (o.plan?.tanidiklar || []).slice(0, 3);
  if (!list.length || !o.pairName) return null;
  const v = nameVars(o.locale, o.pairName);
  const row = (p) => {
    const meta = tanidikMeta(p, { compact: phone });
    const server = meta.vars?.server || "";
    const text = t(meta.key, { ...v, ...(meta.vars || {}), serverLoc: o.locale === "tr" ? trLocative(server) : server });
    const req = o.friendReq[p.id];
    const name = p.displayName || p.username;
    const btn = (
      <button
        type="button"
        className={`fw-btn sm${p.viaPair ? "" : " ghost"}${phone ? " is-wide" : ""}`}
        disabled={req === "sending" || req === "requested"}
        aria-label={t("fw.fof.addAria", nameVars(o.locale, name))}
        onClick={() => void o.addKnown(p)}
      >
        {req === "requested" ? t("fw.fof.requested") : t("fw.fof.add")}
      </button>
    );
    return phone ? (
      <div key={p.id} className="fw-glass fw-fof-c">
        <FwAvatar user={p} size={44} dot={p.online ? "on" : "off"} />
        <div className="fw-n">{name}</div>
        <div className="fw-m">{text}</div>
        {btn}
      </div>
    ) : (
      <div key={p.id} className="fw-sg">
        <FwAvatar user={p} size={34} dot={p.online ? "on" : "off"} />
        <div className="fw-grow">
          <div className="fw-n fw-ellip">{name}</div>
          <div className="fw-m fw-clamp2">{text}</div>
        </div>
        {btn}
      </div>
    );
  };
  if (phone) {
    return (
      <>
        <div className="fw-sec-t fw-psec">{t("fw.fof.title", v)}</div>
        <div className="fw-fof" data-testid="fw-fof">{list.map(row)}</div>
      </>
    );
  }
  return (
    <section className="fw-card fw-pad" data-testid="fw-fof">
      <div className="fw-sec-t" style={{ marginBottom: 6 }}>{t("fw.fof.title", v)}</div>
      <div className="fw-sg-list">{list.map(row)}</div>
    </section>
  );
}

/** The hero's right half (first-week-v2 draft B): Ekibin · Akşam ekibi, seats, Grup kur + link. */
export function HeroTeam() {
  const t = useT();
  const o = useOnboarding();
  const team = o.plan?.team || [];
  const others = team.filter((p) => String(p.id) !== String(o.me?.id));
  const names = others.map((p) => p.displayName || p.username).filter(Boolean);
  const meUser = team.find((p) => String(p.id) === String(o.me?.id)) || { id: o.me?.id, username: o.me?.username, displayName: o.myName, avatarUrl: o.me?.avatarUrl };
  const seats = teamSeats([meUser, ...others]);
  const hasGroup = Boolean(o.plan?.groupId);
  return (
    <div className="fw-hteam" data-testid="fw-team">
      <div className="fw-row fw-hteam-top">
        <span className="fw-sec-t">{t("fw.team.title")}</span>
        <span className="fw-team-n">· {t("fw.team.name")}</span>
      </div>
      <div className="fw-row fw-seats">
        {seats.map((s, i) =>
          s.kind === "person" ? (
            <FwAvatar key={s.person.id || i} user={s.person} size={40} dot={i > 0 && (s.person.online || (o.pair && String(o.pair.id) === String(s.person.id) && o.pair.online)) ? "on" : null} />
          ) : (
            <span key={`slot-${i}`} className={`fw-slot${s.kind === "later" ? " is-later" : ""}`} role="img" aria-label={t("fw.team.seat")}>
              <Plus size={16} />
            </span>
          )
        )}
      </div>
      <div className="fw-muted fw-team-s">
        {!names.length ? t("fw.team.solo") : names.length === 1 ? t("fw.team.ready", { name: names[0] }) : t("fw.team.readyMany", { names: names.join(", ") })}
      </div>
      <div className="fw-row fw-hteam-acts">
        <button type="button" className="fw-btn sm fw-grow" disabled={!names.length || Boolean(o.busy.group)} onClick={() => void o.createTeamGroup()}>
          <Users size={16} aria-hidden="true" />
          {hasGroup ? t("fw.team.openGroup") : t("fw.team.createGroup")}
        </button>
        <button
          type="button"
          className="fw-btn ghost icon sm"
          onClick={() => void o.copyTeamGroupLink()}
          disabled={Boolean(o.busy.groupLink) || !o.plan?.teamLink?.url}
          aria-label={hasGroup ? t("fw.team.groupLink") : t("fw.link.copy")}
          title={hasGroup ? t("fw.team.groupLink") : t("fw.link.copy")}
        >
          <Link2 size={15} />
        </button>
      </div>
    </div>
  );
}

export function PairCard() {
  const t = useT();
  const o = useOnboarding();
  const p = o.pair;
  if (!p) return null;
  const name = o.pairName;
  return (
    <section className="fw-card fw-pad-sm" data-testid="fw-pair">
      <div className="fw-row">
        <FwAvatar user={p} size={40} dot={p.online ? "on" : "off"} />
        <div className="fw-grow">
          <div className="fw-strong">{p.online ? t("fw.pair.online", { name }) : t("fw.pair.offline", { name })}</div>
          <div className="fw-dim fw-small">{p.online ? (p.onStart ? t("fw.pair.onStart") : t("fw.pair.here")) : t("fw.pair.offlineSub")}</div>
        </div>
        {p.online ? (
          <button type="button" className="fw-btn ok sm" onClick={o.callPair}>
            <Phone size={14} aria-hidden="true" />
            {t("fw.pair.call")}
          </button>
        ) : (
          <button type="button" className="fw-btn ghost sm" onClick={o.callPair}>
            <MessageCircle size={14} aria-hidden="true" />
            {t("fw.pair.message")}
          </button>
        )}
      </div>
    </section>
  );
}

export function PlanCard() {
  const t = useT();
  const o = useOnboarding();
  const vp = o.plan?.voicePlan;
  if (!vp || !o.pairName) return null;
  const time = hourLabel(vp.hour);
  return (
    <section className="fw-card fw-pad-sm" data-testid="fw-plan">
      <div className="fw-row">
        <span className="fw-cal" aria-hidden="true">
          <Calendar size={20} />
        </span>
        <div className="fw-grow">
          <div className="fw-strong">{t(vp.tomorrow ? "fw.remind.tomorrow" : "fw.remind.today", { time })}</div>
          <div className="fw-dim fw-small">{t("fw.remind.line", { name: o.pairName })}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={vp.remind !== false}
          aria-label={t("fw.remind.aria")}
          className={`fw-toggle${vp.remind !== false ? " is-on" : ""}`}
          disabled={Boolean(o.busy.remind)}
          onClick={() => void o.toggleRemind()}
        />
      </div>
    </section>
  );
}

/** The row's right side: what it pays. */
export function RowReward({ item }) {
  return <FwCoin n={rowReward(item)} />;
}

export { Download };
