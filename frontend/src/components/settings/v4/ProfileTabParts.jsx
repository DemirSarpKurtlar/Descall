// Settings v4 "Profil" (owner pick draft A): the summary tiles, the links card and the
// "Kimler ne görür" card. State lives in ProfileTab.jsx; these only render and call back.
import { useRef, useState } from "react";
import { useT, useLocale } from "../../../context/LocaleContext";
import { formatNumber, formatDate, formatTime } from "../../../i18n/format.js";
import GlassActionMenu from "../../ui/GlassActionMenu.jsx";
import {
  Gauge, BarChart3, Clock, Eye, ChevronRight, ChevronDown, TrendingUp, TrendingDown, Link2, Plus,
  MoreHorizontal, Check, ExternalLink, Pencil, Trash2, ChevronUp, ShieldCheck,
} from "../../ui/Icon.jsx";
import { LinkKindIcon, useLinkKindName } from "../../social/ProfileLinks.jsx";
import { MAX_LINKS, sparkHeights, remainingParts, VIS_FIELDS } from "../../../lib/profileV4.js";

/** Native select styled as the draft's "sel-box" (keyboard, screen readers and the iOS picker for free). */
export function S4pSelect({ id, value, onChange, options, label, disabled = false, selectRef, testId }) {
  return (
    <span className={`s4p-sel${disabled ? " is-off" : ""}`}>
      <select id={id} ref={selectRef} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} disabled={disabled} data-testid={testId}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </span>
  );
}

export function S4pSwitch({ checked, onChange, label, disabled = false, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`s4p-tg${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
      data-testid={testId}
    />
  );
}

function Ring({ percent, size }) {
  return (
    <span className="s4p-ring" style={{ "--p": `${percent}%`, "--rs": `${size}px` }} aria-hidden="true">
      <b className="tnum">{formatNumber(percent / 100, undefined, { style: "percent" })}</b>
    </span>
  );
}

/** "3 sa 40 dk" from { d, h, m }. */
export function useDurationText() {
  const t = useT();
  return (parts) => {
    if (!parts) return "";
    if (parts.d > 0) return t("s4p.durDH", { d: parts.d, h: parts.h });
    if (parts.h > 0) return t("s4p.durHM", { h: parts.h, m: parts.m });
    return t("s4p.durM", { m: Math.max(1, parts.m) });
  };
}

export function ProfileTiles({ complete, onComplete, stepLabel, views, statusText, expiresAt, now, onTimer, onAddStatus, visSummary, onVisibility, extrasReady }) {
  const t = useT();
  const { locale } = useLocale();
  const dur = useDurationText();
  const pct = (n) => formatNumber(n / 100, locale, { style: "percent" });
  const missingLabels = complete.missing.map(stepLabel);
  const left = complete.missing.length;
  const remaining = statusText ? remainingParts(expiresAt, now) : null;
  const heights = views?.ready && Array.isArray(views.days) ? sparkHeights(views.days) : [];
  return (
    <div className="s4p-tiles" data-testid="s4p-tiles">
      <article className="s4p-card s4p-stat" data-testid="s4p-tile-complete">
        <div className="s4p-th"><span className="s4p-ti c-brand"><Gauge size={15} /></span><span className="w">{t("s4p.completeTitle")}</span><span className="n">{t("s4p.completeShort")}</span></div>
        <div className="s4p-ring-row">
          <span role="img" aria-label={t("s4p.completeAria", { pct: pct(complete.percent) })}><Ring percent={complete.percent} size={56} /></span>
          <span className="s4p-sub">
            {left === 0 ? t("s4p.completeDone") : (
              <>
                <span className="w">{t("s4p.stepsLeftList", { n: left, list: missingLabels.join(", ") })}</span>
                <span className="n">{t("s4p.stepsLeft", { n: left })}</span>
              </>
            )}
          </span>
        </div>
        {left > 0 ? (
          <div className="s4p-ft"><button type="button" className="s4p-lnk" onClick={onComplete} data-testid="s4p-complete-next">{t("s4p.completeCta")} <ChevronRight size={13} /></button></div>
        ) : null}
      </article>

      {views?.ready ? (
        <article className="s4p-card s4p-stat" data-testid="s4p-tile-views">
          <div className="s4p-th"><span className="s4p-ti c-teal"><BarChart3 size={15} /></span><span className="w">{t("s4p.viewsTitle")}</span><span className="n">{t("s4p.viewsShort")}</span></div>
          <div className="s4p-big-row">
            <span className="s4p-big tnum">{formatNumber(views.total || 0, locale)}</span>
            {typeof views.change === "number" ? (
              <span className={`s4p-trend ${views.change >= 0 ? "up" : "down"}`} aria-label={t("s4p.viewsChangeAria", { pct: pct(Math.abs(views.change)) })}>
                {views.change >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {pct(Math.abs(views.change))}
              </span>
            ) : null}
          </div>
          <div className="s4p-spark" role="img" aria-label={t("s4p.viewsChartAria", { list: (views.days || []).map((d) => `${formatDate(d.day, locale, { weekday: "short", timeZone: "UTC" })} ${d.count}`).join(", ") })}>
            {heights.map((h, i) => <i key={views.days[i].day} className={views.days[i].count ? "" : "z"} style={{ height: `${h}%` }} />)}
          </div>
          <div className="s4p-sub w">{t("s4p.viewsSub", { n: views.fromFriends || 0 })}</div>
        </article>
      ) : null}

      <article className="s4p-card s4p-stat" data-testid="s4p-tile-timer">
        <div className="s4p-th"><span className="s4p-ti c-indigo"><Clock size={15} /></span>{t("s4p.timerTitle")}</div>
        {!statusText ? (
          <>
            <div className="s4p-big sm">{t("s4p.timerNoStatus")}</div>
            <div className="s4p-sub">{t("s4p.timerNoStatusSub")}</div>
            <div className="s4p-ft"><button type="button" className="s4p-lnk" onClick={onAddStatus}>{t("s4p.timerAddStatus")} <ChevronRight size={13} /></button></div>
          </>
        ) : remaining && !remaining.past ? (
          <>
            <div className="s4p-big sm tnum" data-testid="s4p-timer-left">{dur(remaining)}</div>
            <div className="s4p-sub"><span className="w">{t("s4p.timerSub")}</span><span className="n">{t("s4p.timerSubShort")}</span></div>
            {extrasReady ? <div className="s4p-ft"><button type="button" className="s4p-lnk" onClick={onTimer}>{t("s4p.timerCta")} <ChevronRight size={13} /></button></div> : null}
          </>
        ) : (
          <>
            <div className="s4p-big sm">{t("s4p.timerNone")}</div>
            <div className="s4p-sub"><span className="w">{t("s4p.timerNoneSub")}</span><span className="n">{t("s4p.timerNoneSubShort")}</span></div>
            {extrasReady ? <div className="s4p-ft"><button type="button" className="s4p-lnk" onClick={onTimer}>{t("s4p.timerCta")} <ChevronRight size={13} /></button></div> : null}
          </>
        )}
      </article>

      {extrasReady ? (
        <article className="s4p-card s4p-stat" data-testid="s4p-tile-visibility">
          <div className="s4p-th"><span className="s4p-ti c-green"><Eye size={15} /></span>{t("s4p.visTitle")}</div>
          <div className="s4p-big sm">{visSummary.mode === "friends" ? t("s4p.visFriends") : t("s4p.visEveryone")}</div>
          <div className="s4p-sub">
            {visSummary.mode === "everyone" ? t("s4p.visAllOpen") : visSummary.mode === "friends" ? t("s4p.visAllFriends") : (
              <>
                <span className="w">{t("s4p.visMixed", { n: visSummary.friends })}</span>
                <span className="n">{t("s4p.visMixedShort", { n: visSummary.friends })}</span>
              </>
            )}
          </div>
          <div className="s4p-ft"><button type="button" className="s4p-lnk" onClick={onVisibility}>{t("s4p.visCta")} <ChevronRight size={13} /></button></div>
        </article>
      ) : null}
    </div>
  );
}

function LinkRow({ link, index, count, onEdit, onRemove, onMove, onVerify, verifyBusy }) {
  const t = useT();
  const nameOf = useLinkKindName();
  const btnRef = useRef(null);
  const [open, setOpen] = useState(false);
  const sections = [[
    { id: "open", label: t("s4p.linkOpen"), icon: ExternalLink, onSelect: () => window.open(link.url, "_blank", "noopener,noreferrer") },
    { id: "edit", label: t("s4p.linkEdit"), icon: Pencil, onSelect: () => onEdit(index) },
    ...(link.verified ? [] : [{ id: "verify", label: t("s4p.linkVerify"), icon: ShieldCheck, onSelect: () => onVerify(index) }]),
    ...(index > 0 ? [{ id: "up", label: t("s4p.linkMoveUp"), icon: ChevronUp, onSelect: () => onMove(index, -1) }] : []),
    ...(index < count - 1 ? [{ id: "down", label: t("s4p.linkMoveDown"), icon: ChevronDown, onSelect: () => onMove(index, 1) }] : []),
  ], [
    { id: "remove", label: t("s4p.linkRemove"), icon: Trash2, danger: true, onSelect: () => onRemove(index) },
  ]];
  return (
    <div className="s4p-lk" data-testid="s4p-link-row">
      <span className="s4p-ri"><LinkKindIcon kind={link.kind} size={17} /></span>
      <div className="s4p-lt">
        <b>{nameOf(link.kind)}</b>
        <small title={link.url}>{link.label}</small>
      </div>
      {link.verified ? <span className="s4p-ok" data-testid="s4p-link-verified"><Check size={13} weight="bold" />{t("s4p.linkVerified")}</span> : null}
      {verifyBusy ? <span className="s4p-busy" role="status">{t("s4p.verifyChecking")}</span> : null}
      <button
        ref={btnRef}
        type="button"
        className="s4p-mbtn"
        aria-label={t("s4p.linkOptionsFor", { name: nameOf(link.kind) })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="s4p-link-more"
      >
        <MoreHorizontal size={17} />
      </button>
      <GlassActionMenu open={open} anchorRef={btnRef} onClose={() => setOpen(false)} sections={sections} ariaLabel={t("s4p.linkOptions")} testId="s4p-link-menu" zIndex={100080} />
    </div>
  );
}

export function LinksCard({ links, onAdd, onEdit, onRemove, onMove, onVerify, verifying, cardRef }) {
  const t = useT();
  return (
    <section className="s4p-group" aria-labelledby="s4p-links-h" ref={cardRef}>
      <div className="s4p-gh" aria-hidden="true">{t("s4p.linksTitle")}</div>
      <div className="s4p-card s4p-links" data-testid="s4p-links">
        <div className="s4p-card-h">
          <span className="s4p-hi c-purple"><Link2 size={16} /></span>
          <h3 id="s4p-links-h">{t("s4p.linksTitle")}</h3>
          <span className="s4p-hint tnum">{t("s4p.linksCount", { n: links.length, max: MAX_LINKS })}</span>
        </div>
        <div className="s4p-lks">
          {links.length === 0 ? <p className="s4p-empty">{t("s4p.linksEmpty")}</p> : null}
          {links.map((l, i) => (
            <LinkRow key={l.url} link={l} index={i} count={links.length} onEdit={onEdit} onRemove={onRemove} onMove={onMove} onVerify={onVerify} verifyBusy={verifying === l.url} />
          ))}
        </div>
        {links.length < MAX_LINKS ? (
          <button type="button" className="s4p-lk-add" onClick={onAdd} data-testid="s4p-link-add"><Plus size={15} />{t("s4p.linkAdd")}</button>
        ) : null}
      </div>
    </section>
  );
}

export function VisibilityCard({ visibility, onChange, cardRef, firstSelectRef }) {
  const t = useT();
  const opts = [
    { value: "everyone", label: t("s4p.visEveryone") },
    { value: "friends", label: t("s4p.visFriends") },
  ];
  const labels = { bio: t("s4p.visBio"), status: t("s4p.visStatus"), links: t("s4p.visLinks"), country: t("s4p.visCountry"), joined: t("s4p.visJoined") };
  return (
    <section className="s4p-group" aria-labelledby="s4p-vis-h" ref={cardRef}>
      <div className="s4p-gh" aria-hidden="true">{t("s4p.whoSees")}</div>
      <div className="s4p-card s4p-vis" data-testid="s4p-visibility">
        <div className="s4p-card-h">
          <span className="s4p-hi c-green"><Eye size={16} /></span>
          <h3 id="s4p-vis-h">{t("s4p.whoSees")}</h3>
        </div>
        <div className="s4p-rows">
          {VIS_FIELDS.map((f, i) => (
            <div className="s4p-row" key={f}>
              <label className="s4p-rl" htmlFor={`s4p-vis-${f}`}><b>{labels[f]}</b></label>
              <S4pSelect
                id={`s4p-vis-${f}`}
                value={visibility[f]}
                onChange={(v) => onChange({ ...visibility, [f]: v })}
                options={opts}
                label={labels[f]}
                selectRef={i === 0 ? firstSelectRef : undefined}
                testId={`s4p-vis-${f}`}
              />
            </div>
          ))}
          <div className="s4p-row">
            <div className="s4p-rl"><b id="s4p-shared-l">{t("s4p.visShared")}</b><small>{t("s4p.visSharedSub")}</small></div>
            <S4pSwitch checked={visibility.sharedServers} onChange={(v) => onChange({ ...visibility, sharedServers: v })} label={t("s4p.visShared")} testId="s4p-vis-shared" />
          </div>
        </div>
        <p className="s4p-foot">{t("s4p.visFoot")}</p>
      </div>
    </section>
  );
}

/** "Durumu temizle" label for a saved timer: "Bugün 18:30" / "2 Ara 18:30". */
export function useTimerLabel() {
  const { locale } = useLocale();
  const t = useT();
  return (iso, now = Date.now()) => {
    if (!iso) return "";
    const d = new Date(iso);
    const time = formatTime(d, locale, { hour: "2-digit", minute: "2-digit" });
    const sameDay = new Date(now).toDateString() === d.toDateString();
    return sameDay ? t("s4p.clearKeepToday", { time }) : t("s4p.clearKeepDate", { date: formatDate(d, locale, { day: "numeric", month: "short" }), time });
  };
}
