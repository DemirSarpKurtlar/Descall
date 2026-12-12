/**
 * Draft A list + detail window (glass, centred; a full-height sheet on phones).
 * Tabs Yaklaşan / İlgilendiklerim / Geçmiş, one main button per row ("Sahneye katıl" while
 * live, "İlgileniyorum" otherwise), detail with cover, time, place, host, interested people
 * (friends first), reminder switches, copy link and the edit / cancel menu.
 */
import { useRef, useState } from "react";
import { BellRing, Calendar, Check, ChevronLeft, Link2, LogIn, MoreHorizontal, Pencil, Play, Plus, Repeat, Star, StopCircle, Trash2, User, X } from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import GlassActionMenu from "../../ui/GlassActionMenu";
import { useLocale } from "../../../context/LocaleContext";
import { facesOf, minutesUntil, stateAt, startOf, CHIP_MS } from "../../../lib/serverEvents.js";
import ServerEventCover from "./ServerEventCover.jsx";
import { LiveChip, PlaceIcon, placeName, rangeLine, weekdayName, whenLine } from "./eventsUi.jsx";

export const WINDOW_Z = 21000;

function Faces({ people, size = 22 }) {
  if (!people?.length) return null;
  return (
    <span className="sev-faces" aria-hidden="true">
      {people.map((p) => (
        <Avatar key={p.id} user={p} name={p.displayName || p.username || "?"} size={size} className="sev-face" />
      ))}
    </span>
  );
}

export function MainButton({ ev, now, t, actions, big = false, preview = false }) {
  const state = stateAt(ev, now);
  if (state === "ended" || state === "cancelled") {
    return <span className="sev-state-pill">{t(state === "ended" ? "sev.statusEnded" : "sev.statusCancelled")}</span>;
  }
  if (state === "live" && ev.channelId) {
    return (
      <button type="button" className={`sev-btn is-live${big ? " is-big" : ""}`} onClick={() => !preview && actions.join(ev)} data-testid="sev-join">
        <LogIn size={16} aria-hidden="true" />
        {t(ev.locationKind === "stage" ? "sev.joinStage" : "sev.joinVoice")}
      </button>
    );
  }
  const on = Boolean(ev.interested);
  return (
    <button
      type="button"
      className={`sev-btn ${on ? "is-on" : big ? "is-primary" : "is-outline"}${big ? " is-big" : ""}`}
      aria-pressed={on}
      onClick={() => !preview && actions.toggleInterest(ev)}
      data-testid="sev-interest"
    >
      {on ? <Check size={16} aria-hidden="true" /> : <Star size={16} aria-hidden="true" />}
      {t("sev.interested")}
    </button>
  );
}

function EventMenu({ ev, now, t, actions, size = 34 }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const state = stateAt(ev, now);
  const editable = ev.canEdit && (state === "scheduled" || state === "live");
  const startable = state === "scheduled" && startOf(ev) - now <= 2 * 3600e3;
  const sections = [
    [{ id: "copy", label: t("sev.copyLink"), icon: Link2, onSelect: () => actions.copyLink(ev) }],
    editable
      ? [
          { id: "edit", label: t("sev.edit"), icon: Pencil, onSelect: () => actions.edit(ev) },
          state === "live" ? { id: "end", label: t("sev.endNow"), icon: StopCircle, onSelect: () => actions.end(ev) } : null,
          startable ? { id: "start", label: t("sev.startNow"), icon: Play, onSelect: () => actions.start(ev) } : null,
          { id: "cancel", label: t("sev.cancelEvent"), icon: Trash2, danger: true, onSelect: () => actions.cancel(ev) },
        ].filter(Boolean)
      : [],
  ].filter((s) => s.length);
  return (
    <>
      <button ref={ref} type="button" className={`sev-icon-btn${size >= 44 ? " is-square" : ""}`} style={size >= 44 ? undefined : { width: size, height: size }} aria-label={t("sev.more")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      <GlassActionMenu open={open} anchorRef={ref} onClose={() => setOpen(false)} sections={sections} ariaLabel={t("sev.more")} zIndex={WINDOW_Z + 10} />
    </>
  );
}

function WhenLine({ ev, now, t, locale, state }) {
  if (state === "live") {
    return (
      <>
        <span className="sev-live-dot" aria-hidden="true" />
        {t("sev.liveNow")} · {rangeLine(ev, now, locale)}
      </>
    );
  }
  return whenLine(ev, now, locale, t);
}

export function EventRow({ ev, now, t, locale, actions, preview = false }) {
  const state = stateAt(ev, now);
  const live = state === "live";
  const soon = state === "scheduled" && startOf(ev) - now <= CHIP_MS;
  return (
    <article className={`sev-row${live ? " is-live" : ""}${state === "cancelled" ? " is-cancelled" : ""}`} data-testid="sev-row" data-event-id={ev.id}>
      {!preview ? <button type="button" className="sev-row-open" onClick={() => actions.open(ev)} aria-label={ev.title} /> : null}
      <div className="sev-row-cover">
        <ServerEventCover event={ev} />
        {live ? <span className="sev-row-cover-chip"><LiveChip t={t} small /></span> : null}
      </div>
      <div className="sev-row-main">
        <div className={`sev-row-when${live ? " is-live" : ""}`}>
          <WhenLine ev={ev} now={now} t={t} locale={locale} state={state} />
          {soon ? <span className="sev-soon-chip">{t("sev.inMin", { n: Math.max(1, minutesUntil(ev, now)) })}</span> : null}
        </div>
        <h3 className="sev-row-title">{ev.title}</h3>
        <div className="sev-row-meta">
          <span className="sev-meta">
            <PlaceIcon ev={ev} />
            {placeName(ev)}
          </span>
          {ev.repeat === "weekly" ? (
            <span className="sev-meta">
              <Repeat size={15} aria-hidden="true" />
              {t("sev.weekly", { day: weekdayName(startOf(ev), locale) })}
            </span>
          ) : null}
          <span className="sev-meta">
            <Star size={15} weight="fill" aria-hidden="true" className="sev-star" />
            {t("sev.interestedCount", { n: ev.interestedCount || 0 })}
          </span>
          {ev.creator && !live ? (
            <span className="sev-meta sev-meta-host">
              <Avatar user={ev.creator} name={ev.creator.displayName || ev.creator.username || "?"} size={18} className="sev-face" />
              {t("sev.organizer", { name: ev.creator.displayName || ev.creator.username || "" })}
            </span>
          ) : null}
        </div>
      </div>
      <div className="sev-row-actions">
        <MainButton ev={ev} now={now} t={t} actions={actions} preview={preview} />
        {!preview ? <EventMenu ev={ev} now={now} t={t} actions={actions} /> : null}
      </div>
    </article>
  );
}

const NOTIFY_SWITCHES = [
  ["notifyBefore", (on) => ({ notifyBefore: on }), (n) => n.before],
  ["notifyStart", (on) => ({ notifyStart: on }), (n) => n.start],
  ["skipThis", (on) => ({ skipThisTime: on }), (n) => n.skipThisTime],
];

export function EventDetail({ ev, now, t, locale, actions, onClose, onBack, preview = false }) {
  const state = stateAt(ev, now);
  const { shown } = facesOf(ev, 3);
  const live = state === "live";
  const upcoming = state === "scheduled" || live;
  return (
    <div className="sev-detail" data-testid="sev-detail">
      <div className="sev-detail-cover">
        <ServerEventCover event={ev} alt={t("sev.coverAlt")} />
        <div className="sev-detail-cover-top">
          {onBack ? (
            <button type="button" className="sev-icon-btn is-glass" onClick={onBack} aria-label={t("sev.back")}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          ) : null}
          {live ? <LiveChip t={t} /> : null}
          {ev.repeat === "weekly" ? (
            <span className="sev-pill">
              <Repeat size={14} aria-hidden="true" />
              {t("sev.weekly", { day: weekdayName(startOf(ev), locale) })}
            </span>
          ) : null}
          <span className="sev-grow" />
          {onClose ? (
            <button type="button" className="sev-icon-btn is-glass" onClick={onClose} aria-label={t("sev.close")}>
              <X size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="sev-detail-body">
        <div className={`sev-row-when${live ? " is-live" : ""}`}>
          <WhenLine ev={ev} now={now} t={t} locale={locale} state={state} />
        </div>
        <h2 className="sev-detail-title">{ev.title}</h2>
        <ul className="sev-detail-facts">
          <li>
            <PlaceIcon ev={ev} size={17} />
            <strong>{placeName(ev)}</strong>
            {ev.locationKind !== "external" ? <span className="sev-dim">{t(ev.locationKind === "stage" ? "sev.kindStageShort" : "sev.kindVoiceShort")}</span> : null}
          </li>
          {ev.creator ? (
            <li>
              <User size={17} aria-hidden="true" />
              <span className="sev-dim">{t("sev.organizedBy")}</span>
              <Avatar user={ev.creator} name={ev.creator.displayName || ev.creator.username || "?"} size={22} className="sev-face" />
              <strong>{ev.creator.displayName || ev.creator.username}</strong>
            </li>
          ) : null}
          <li>
            <Star size={17} weight="fill" aria-hidden="true" className="sev-star" />
            <Faces people={shown} />
            <strong>{t("sev.peopleLine", { n: ev.interestedCount || 0 })}</strong>
            {ev.friendsInterested ? <span className="sev-dim">· {t("sev.friendsLine", { n: ev.friendsInterested })}</span> : null}
          </li>
        </ul>
        {ev.description ? <p className="sev-detail-desc">{ev.description}</p> : null}
        {upcoming && ev.interested && ev.notify && !preview ? (
          <div className="sev-notify" role="group" aria-label={t("sev.notifyNote")}>
            {NOTIFY_SWITCHES.map(([key, patchOf, read]) => (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={Boolean(read(ev.notify))}
                className={`sev-switch-row${read(ev.notify) ? " is-on" : ""}`}
                onClick={() => actions.setNotify(ev, patchOf(!read(ev.notify)))}
              >
                <span>{t(`sev.${key}`)}</span>
                <span className="sev-switch" aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : upcoming ? (
          <div className="sev-note">
            <BellRing size={17} aria-hidden="true" />
            {t("sev.notifyNote")}
          </div>
        ) : null}
        <div className="sev-detail-actions">
          <MainButton ev={ev} now={now} t={t} actions={actions} big preview={preview} />
          {!preview ? (
            <>
              <button type="button" className="sev-icon-btn is-square" onClick={() => actions.copyLink(ev)} aria-label={t("sev.copyLink")}>
                <Link2 size={18} aria-hidden="true" />
              </button>
              <EventMenu ev={ev} now={now} t={t} actions={actions} size={44} />
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function EventsList({ server, data, scope, setScope, list, loading, now, actions, onClose }) {
  const { t, locale } = useLocale();
  const counts = data?.counts || { upcoming: 0, interested: 0, past: 0 };
  const tabs = [
    ["upcoming", t("sev.tabUpcoming"), counts.upcoming],
    ["interested", t("sev.tabInterested"), counts.interested],
    ["past", t("sev.tabPast"), null],
  ];
  const emptyKey = scope === "interested" ? "sev.emptyInterested" : scope === "past" ? "sev.emptyPast" : "sev.emptyUpcoming";
  return (
    <div className="sev-list-view">
      <header className="sev-head">
        <Calendar size={22} aria-hidden="true" className="sev-head-icon" />
        <h2 className="sev-head-title" id="sev-window-title">{t("sev.title")}</h2>
        {server?.name ? <span className="sev-head-sub">{server.name}</span> : null}
        <span className="sev-grow" />
        {data?.can?.create ? (
          <button type="button" className="sev-btn is-primary" onClick={actions.create} data-testid="sev-create">
            <Plus size={16} aria-hidden="true" />
            <span className="sev-create-long">{t("sev.create")}</span>
            <span className="sev-create-short">{t("sev.createShort")}</span>
          </button>
        ) : null}
        <button type="button" className="sev-icon-btn" onClick={onClose} aria-label={t("sev.close")}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="sev-tabs" role="tablist" aria-label={t("sev.title")}>
        {tabs.map(([id, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={scope === id} className={`sev-tab${scope === id ? " is-on" : ""}`} onClick={() => setScope(id)}>
            {label}
            {n ? id === "upcoming" ? <span className="sev-tab-count">{n}</span> : <span className="sev-tab-n"> · {n}</span> : null}
          </button>
        ))}
      </div>
      <div className="sev-list" aria-busy={loading ? "true" : "false"}>
        {data && data.ready === false ? <p className="sev-empty">{t("sev.notReady")}</p> : null}
        {data?.ready !== false && !loading && !list.length ? (
          <div className="sev-empty">
            <Calendar size={28} aria-hidden="true" />
            <strong>{t(emptyKey)}</strong>
            {scope === "upcoming" && data?.can?.create ? <span>{t("sev.emptyHint")}</span> : null}
          </div>
        ) : null}
        {loading && !list.length ? <p className="sev-empty">{t("sev.loading")}</p> : null}
        {list.map((ev) => (
          <EventRow key={ev.id} ev={ev} now={now} t={t} locale={locale} actions={actions} />
        ))}
      </div>
    </div>
  );
}
