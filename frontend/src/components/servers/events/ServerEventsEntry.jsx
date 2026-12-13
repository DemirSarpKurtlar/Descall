/**
 * Draft A entry point: the fixed "Etkinlikler" row at the top of the channel list (red dot =
 * something is live, blue count = live + upcoming in 7 days) and, under it, a small card for
 * the live event with "Katıl". Also the channel row chip ("CANLI" / "21:00").
 * Nothing shows before the migration (ready:false).
 */
import { Calendar, ChevronRight, Clock, LogIn } from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import { useLocale } from "../../../context/LocaleContext";
import "../../../styles/server-events.css";
import { formatTime } from "../../../i18n/format.js";
import { badgeOf, channelTag, liveOf, startOf, todayOf } from "../../../lib/serverEvents.js";
import { loadedServerEvents } from "../../../lib/serverEventsStore";
import { resolveDisplayName } from "../../../lib/userProfile";
import { LiveChip, PlaceIcon, joinServerEvent, openServerEvents, placeName, useServerEvents, useServerEventsTick } from "./eventsUi.jsx";

// Once the server has answered ready:true on this device, the row is drawn at once on the next
// server open (no badge yet) instead of popping in after the fetch and pushing the channel list
// down by its height.
const READY_KEY = "descall:sev-ready";
function rememberedReady() {
  try { return globalThis.localStorage?.getItem(READY_KEY) === "1"; } catch { return false; }
}
function rememberReady(ready) {
  try {
    if (ready) globalThis.localStorage?.setItem(READY_KEY, "1");
    else globalThis.localStorage?.removeItem(READY_KEY);
  } catch { /* storage off */ }
}

export default function ServerEventsEntry({ serverId, voiceStates = {}, phone = false, desk = false }) {
  const { t, locale } = useLocale();
  const data = useServerEvents(serverId);
  if (data && typeof data.ready === "boolean") rememberReady(data.ready);
  if (!serverId) return null;
  if (!data && !rememberedReady()) return null;
  if (data && !data.ready) return null;
  const now = Date.now();
  const events = data?.events || [];
  const badge = badgeOf(events, now);
  const total = badge.live + badge.upcoming;
  const live = liveOf(events, now)[0] || null;
  const members = live?.channelId ? voiceStates[live.channelId]?.members || [] : [];

  // Desktop navigation (draft A): a channel-row look with "CANLI" or a green "N bugün" chip.
  const today = desk ? todayOf(events, now) : 0;
  const deskRow = desk ? (
    <button
      type="button"
      className={`dnav-chr dnav-ev-row${total ? " has-events" : ""}`}
      onClick={() => openServerEvents(serverId)}
      aria-label={t("sev.entryAria", { live: badge.live, upcoming: badge.upcoming })}
    >
      <Calendar size={18} aria-hidden="true" />
      <span className="dnav-nm">{t("sev.entry")}</span>
      {badge.live ? (
        <LiveChip t={t} small />
      ) : today ? (
        <span className="dnav-soon" aria-hidden="true">{t("dnr.today", { n: today })}</span>
      ) : total ? (
        <span className="dnav-cnt" aria-hidden="true">{total}</span>
      ) : null}
    </button>
  ) : null;

  return (
    <div className={`sev-entry${phone ? " is-phone" : ""}${desk ? " is-desk" : ""}`} data-testid="sev-entry">
      {desk ? deskRow : (
      <button
        type="button"
        className={`sev-entry-row${total ? " has-events" : ""}`}
        onClick={() => openServerEvents(serverId)}
        aria-label={t("sev.entryAria", { live: badge.live, upcoming: badge.upcoming })}
      >
        <Calendar size={18} aria-hidden="true" />
        <span className="sev-entry-text">
          <span className="sev-entry-label">{t("sev.entry")}</span>
          {phone && total ? <span className="sev-entry-sub">{t("sev.entrySub", { live: badge.live, upcoming: badge.upcoming })}</span> : null}
        </span>
        {badge.live ? <span className="sev-entry-dot" aria-hidden="true" /> : null}
        {total ? <span className="sev-entry-count" aria-hidden="true">{total}</span> : null}
        {phone ? <ChevronRight size={16} aria-hidden="true" className="sev-entry-chev" /> : null}
      </button>
      )}
      {live ? (
        <div className="sev-live-card" data-testid="sev-live-card">
          <button type="button" className="sev-live-card-open" onClick={() => openServerEvents(serverId, { eventId: live.id })} aria-label={live.title} />
          <div className="sev-live-card-top">
            <LiveChip t={t} small />
            <span className="sev-live-card-place">
              <PlaceIcon ev={live} size={13} />
              <span>{placeName(live)}</span>
              {phone ? <span className="sev-live-card-since">· {t("sev.since", { time: formatTime(startOf(live), locale) })}</span> : null}
            </span>
          </div>
          <div className="sev-live-card-title">{live.title}</div>
          <div className="sev-live-card-foot">
            {members.length ? (
              <span className="sev-faces" aria-hidden="true">
                {members.slice(0, 3).map((m) => (
                  <Avatar key={m.id} user={m} name={resolveDisplayName(m) || m.username || "?"} size={22} className="sev-face" />
                ))}
              </span>
            ) : null}
            <span className="sev-live-card-count">
              {members.length ? t("sev.inChannel", { n: members.length }) : t("sev.interestedCount", { n: live.interestedCount || 0 })}
            </span>
            {live.channelId ? (
              <button type="button" className="sev-btn is-live is-small" onClick={() => joinServerEvent(live)}>
                <LogIn size={14} aria-hidden="true" />
                {t("sev.join")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** "CANLI" on a channel with a live event, the start time on one whose event starts soon. */
export function ServerEventChannelTag({ channelId }) {
  const { t, locale } = useLocale();
  useServerEventsTick();
  const tag = channelTag(loadedServerEvents(), channelId, Date.now());
  if (!tag) return null;
  if (tag.kind === "live") {
    return (
      <span className="sev-channel-tag is-live" data-testid="sev-channel-live">
        <span className="sev-live-dot" aria-hidden="true" />
        {t("sev.live")}
      </span>
    );
  }
  return (
    <span className="sev-channel-tag is-soon" data-testid="sev-channel-soon" title={tag.event.title}>
      <Clock size={11} aria-hidden="true" />
      {formatTime(tag.at, locale)}
    </span>
  );
}
