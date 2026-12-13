/**
 * Shared bits of the server events UI: the store hook, time / place lines, small chips.
 */
import { useEffect, useSyncExternalStore } from "react";
import { MapPin, Radio, Volume2 } from "../../ui/Icon.jsx";
import { formatDate, formatTime, upper } from "../../../i18n/format.js";
import { loadServerEvents, serverEventsOf, serverEventsVersion, subscribeServerEvents } from "../../../lib/serverEventsStore";
import { stateAt, timeParts } from "../../../lib/serverEvents.js";

/** Store entry of one server (loads it once while mounted); re-renders on every change / tick. */
export function useServerEvents(serverId) {
  useSyncExternalStore(subscribeServerEvents, serverEventsVersion, serverEventsVersion);
  useEffect(() => {
    if (serverId) void loadServerEvents(serverId);
  }, [serverId]);
  return serverId ? serverEventsOf(serverId) : null;
}

/** Re-render on store changes / clock ticks only. */
export function useServerEventsTick() {
  return useSyncExternalStore(subscribeServerEvents, serverEventsVersion, serverEventsVersion);
}

export function weekdayName(ms, locale) {
  return formatDate(ms, locale, { weekday: "long" });
}

/** "BUGÜN · 21:00 – 23:30" / "CUMA 18 ARALIK · 21:30" (upper-cased in the UI locale). */
export function whenLine(ev, now, locale, t, { caps = true } = {}) {
  const p = timeParts(ev, now);
  const day = p.day === "today" ? t("sev.today") : p.day === "tomorrow" ? t("sev.tomorrow") : formatDate(p.start, locale, { weekday: "long", day: "numeric", month: "long" });
  const range = `${formatTime(p.start, locale)}${p.end ? ` – ${formatTime(p.end, locale)}` : ""}`;
  const line = `${day} · ${range}`;
  return caps ? upper(line, locale) : line;
}

export function rangeLine(ev, now, locale) {
  const p = timeParts(ev, now);
  return `${formatTime(p.start, locale)}${p.end ? ` – ${formatTime(p.end, locale)}` : ""}`;
}

export function PlaceIcon({ ev, size = 15 }) {
  if (ev?.locationKind === "external") return <MapPin size={size} aria-hidden="true" />;
  if (ev?.locationKind === "stage") return <Radio size={size} aria-hidden="true" />;
  return <Volume2 size={size} aria-hidden="true" />;
}

export function placeName(ev) {
  if (!ev) return "";
  if (ev.locationKind === "external") return ev.locationText || "";
  return ev.channel?.name || "";
}

export function LiveChip({ t, small = false }) {
  return (
    <span className={`sev-live-chip${small ? " is-small" : ""}`}>
      <span className="sev-live-dot" aria-hidden="true" />
      {t("sev.live")}
    </span>
  );
}

export function isLive(ev, now = Date.now()) {
  return stateAt(ev, now) === "live";
}

/** Open the events window (list, or one event). */
export function openServerEvents(serverId, { eventId = null, tab = null } = {}) {
  if (typeof window === "undefined" || !serverId) return;
  window.dispatchEvent(new CustomEvent("descall:server-events-open", { detail: { serverId, eventId, tab } }));
}

/** Join an event's voice / stage channel (ServerEventsHost does the work). */
export function joinServerEvent(ev) {
  if (typeof window === "undefined" || !ev?.serverId || !ev?.channelId) return;
  window.dispatchEvent(new CustomEvent("descall:server-event-join", { detail: { serverId: ev.serverId, channelId: ev.channelId, eventId: ev.id, channelName: ev.channel?.name || null, channelType: ev.locationKind } }));
}
