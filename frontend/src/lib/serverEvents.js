/**
 * Server events, client rules (draft A, docs/design/server-events/). Pure: no React, no DOM,
 * no network. The server decides who sees what and when reminders go; this module only reads
 * the API shape (backend lib/serverEvents/model.js publicEvent) and keeps the "CANLI" / time
 * chip / counter right while the clock moves between two fetches.
 */

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** A voice channel shows the start time this long before an event (README: "başlamak üzere"). */
export const SOON_MS = 60 * MIN;
/** The list shows "15 dk sonra" under this. */
export const CHIP_MS = 60 * MIN;
export const LIMITS = Object.freeze({ titleMax: 100, descriptionMax: 1000, locationMax: 100, coverBytes: 4 * 1024 * 1024 });
export const COVER_PRESETS = Object.freeze(["stage", "cards", "books", "film", "music", "games", "party", "night"]);
export const SCOPES = Object.freeze(["upcoming", "interested", "past"]);
export const PUBLIC_ORIGIN = "https://descall.com";

const ERROR_CODES = new Set([
  "title_required",
  "title_too_long",
  "description_too_long",
  "bad_location",
  "location_required",
  "location_too_long",
  "channel_required",
  "bad_tz",
  "bad_start",
  "start_in_past",
  "start_too_far",
  "bad_end",
  "too_long",
  "bad_repeat",
  "bad_repeat_until",
  "bad_cover",
  "channel_not_found",
  "bad_channel_type",
  "channel_no_connect",
  "too_many",
  "daily_limit",
  "MISSING_PERMISSION",
  "TIMED_OUT",
  "not_ready",
  "not_found",
  "cancelled",
  "ended",
  "too_early",
  "not_live",
  "too_large",
  "bad_type",
  "bad_image",
  "image_unavailable",
  "RATE_LIMITED",
]);

export function toMs(v) {
  if (v == null || v === "") return NaN;
  if (typeof v === "number") return v;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : NaN;
}

/** "scheduled" | "live" | "ended" | "cancelled" for `ev` at `now` (the server's word, kept current). */
export function stateAt(ev, now = Date.now()) {
  if (!ev) return "ended";
  if (ev.status === "cancelled" || ev.status === "ended") return ev.status;
  const occ = ev.occurrence;
  if (!occ) return ev.status || "scheduled";
  const start = toMs(occ.start);
  const end = toMs(occ.end);
  // An open voice event lives until the server says otherwise (the channel empties).
  if (Number.isFinite(end) && now >= end && !(occ.open && ev.locationKind !== "external" && ev.status === "live")) {
    return ev.repeat === "weekly" ? "scheduled" : "ended";
  }
  if (ev.status === "live") return "live";
  if (Number.isFinite(start) && now >= start) return "live";
  return "scheduled";
}

export function startOf(ev) {
  return toMs(ev?.occurrence?.start || ev?.startsAt);
}

export function endOf(ev) {
  const occ = ev?.occurrence;
  if (occ && !occ.open) return toMs(occ.end);
  const end = toMs(ev?.endsAt);
  return Number.isFinite(end) ? end : NaN;
}

/** Whole minutes until the start (0 when started), NaN when unknown. */
export function minutesUntil(ev, now = Date.now()) {
  const s = startOf(ev);
  if (!Number.isFinite(s)) return NaN;
  return Math.max(0, Math.ceil((s - now) / MIN));
}

/** Upcoming / live events in list order: live first, then by start. */
export function upcomingOf(events, now = Date.now()) {
  return (events || [])
    .filter((e) => {
      const s = stateAt(e, now);
      return s === "live" || s === "scheduled";
    })
    .sort((a, b) => (stateAt(a, now) === "live" ? 0 : 1) - (stateAt(b, now) === "live" ? 0 : 1) || startOf(a) - startOf(b));
}

export function liveOf(events, now = Date.now()) {
  return upcomingOf(events, now).filter((e) => stateAt(e, now) === "live");
}

/** Desktop navigation (draft A) chip "N bugün": scheduled events that start later today (local day). */
export function todayOf(events, now = Date.now()) {
  const d = new Date(now);
  const endOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  let n = 0;
  for (const e of events || []) {
    if (stateAt(e, now) !== "scheduled") continue;
    const s = startOf(e);
    if (Number.isFinite(s) && s >= now && s < endOfDay) n += 1;
  }
  return n;
}

/** Counter on the "Etkinlikler" row: { live, upcoming } (upcoming = next 7 days). */
export function badgeOf(events, now = Date.now()) {
  let live = 0;
  let upcoming = 0;
  for (const e of events || []) {
    const s = stateAt(e, now);
    if (s === "live") live += 1;
    else if (s === "scheduled" && startOf(e) - now <= 7 * DAY) upcoming += 1;
  }
  return { live, upcoming };
}

/**
 * Chip on a voice / stage channel row: { kind: "live", event } while an event there is live,
 * { kind: "soon", at, event } when one starts within SOON_MS, else null.
 */
export function channelTag(events, channelId, now = Date.now()) {
  if (!channelId) return null;
  const id = String(channelId).toLowerCase();
  let soon = null;
  for (const e of events || []) {
    if (!e.channelId || String(e.channelId).toLowerCase() !== id) continue;
    const s = stateAt(e, now);
    if (s === "live") return { kind: "live", event: e };
    if (s === "scheduled") {
      const at = startOf(e);
      if (at - now <= SOON_MS && (!soon || at < soon.at)) soon = { kind: "soon", at, event: e };
    }
  }
  return soon;
}

/** When the chips / counters must be recomputed next (ms from now, at most 60 s, at least 1 s). */
export function nextTickIn(events, now = Date.now()) {
  let next = 60_000;
  for (const e of events || []) {
    for (const at of [startOf(e) - SOON_MS, startOf(e), endOf(e)]) {
      if (Number.isFinite(at) && at > now) next = Math.min(next, at - now + 50);
    }
  }
  return Math.max(1000, next);
}

/** Calendar day difference in the viewer's time zone (0 = today, 1 = tomorrow). */
export function dayDiff(ms, now = Date.now()) {
  const a = new Date(ms);
  const b = new Date(now);
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((da - db) / DAY);
}

/**
 * Parts of the time line ("BUGÜN · 21:00 – 23:30"): { day: "today" | "tomorrow" | "date",
 * start, end } (ms). The caller formats with i18n/format.js in the UI locale.
 */
export function timeParts(ev, now = Date.now()) {
  const start = startOf(ev);
  const end = endOf(ev);
  const d = dayDiff(start, now);
  return { day: d === 0 ? "today" : d === 1 ? "tomorrow" : "date", start, end: Number.isFinite(end) ? end : null };
}

/** People line: friends first (the server already sorts faces that way). */
export function facesOf(ev, max = 3) {
  const faces = Array.isArray(ev?.faces) ? ev.faces : [];
  return { shown: faces.slice(0, max), more: Math.max(0, (Number(ev?.interestedCount) || 0) - Math.min(max, faces.length)) };
}

export function eventLink(ev) {
  if (!ev?.serverId || !ev?.id) return "";
  return `${PUBLIC_ORIGIN}/servers/${encodeURIComponent(ev.serverId)}?event=${encodeURIComponent(ev.id)}`;
}

/** The ?event=<id> of a URL search string, or null. */
export function eventIdFromSearch(search) {
  try {
    const id = new URLSearchParams(search || "").get("event");
    return id && /^[0-9a-f-]{32,36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Server error code → `sev.err.*` key. */
export function errorKey(code) {
  return ERROR_CODES.has(code) ? `sev.err.${code}` : "sev.err.generic";
}

/* ---------- create / edit ---------- */

export function browserTz() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const pad = (n) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" and "HH:MM" of a ms in the viewer's zone (input values). */
export function dateInputValue(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function timeInputValue(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local date + time inputs → ms (NaN when either is not valid). */
export function fromInputs(date, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(time || ""));
  if (!m || !t) return NaN;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0, 0);
  return Number.isFinite(d.getTime()) ? d.getTime() : NaN;
}

/** End time input relative to a start: the same day, or the next day when the time is earlier. */
export function endFromInput(startMs, time) {
  if (!time) return null;
  const end = fromInputs(dateInputValue(startMs), time);
  if (!Number.isFinite(end)) return NaN;
  return end <= startMs ? end + DAY : end;
}

/** A new draft: the next full hour after 30 minutes from now, nothing chosen. */
export function newDraft(now = Date.now(), { channelId = null, kind = null } = {}) {
  const at = new Date(now + 30 * MIN);
  at.setMinutes(0, 0, 0);
  at.setHours(at.getHours() + 1);
  return {
    locationKind: kind,
    channelId,
    locationText: "",
    title: "",
    description: "",
    date: dateInputValue(at.getTime()),
    time: timeInputValue(at.getTime()),
    endTime: "",
    repeat: "none",
    coverPreset: "stage",
    coverFile: null,
  };
}

/** Draft of an existing event (edit). */
export function draftOf(ev) {
  const start = toMs(ev.startsAt);
  const end = toMs(ev.endsAt);
  return {
    locationKind: ev.locationKind,
    channelId: ev.channelId || null,
    locationText: ev.locationText || "",
    title: ev.title || "",
    description: ev.description || "",
    date: dateInputValue(start),
    time: timeInputValue(start),
    endTime: Number.isFinite(end) ? timeInputValue(end) : "",
    repeat: ev.repeat === "weekly" ? "weekly" : "none",
    coverPreset: ev.coverPreset || (ev.coverUrl ? null : "stage"),
    coverFile: null,
  };
}

/** Place step done? Returns an error code or null. */
export function placeError(d) {
  if (!d?.locationKind) return "bad_location";
  if (d.locationKind === "external") {
    const text = String(d.locationText || "").trim();
    if (!text) return "location_required";
    if (text.length > LIMITS.locationMax) return "location_too_long";
    return null;
  }
  return d.channelId ? null : "channel_required";
}

/** Details step done? Returns { code, field } or null (same codes as the server). */
export function detailsError(d, now = Date.now(), { keepStart = NaN } = {}) {
  const title = String(d?.title || "").trim();
  if (!title) return { code: "title_required", field: "title" };
  if (title.length > LIMITS.titleMax) return { code: "title_too_long", field: "title" };
  if (String(d?.description || "").length > LIMITS.descriptionMax) return { code: "description_too_long", field: "description" };
  const start = fromInputs(d?.date, d?.time);
  if (!Number.isFinite(start)) return { code: "bad_start", field: "startsAt" };
  if (start < now - 5 * MIN && start !== keepStart) return { code: "start_in_past", field: "startsAt" };
  if (start > now + 366 * DAY) return { code: "start_too_far", field: "startsAt" };
  if (d?.endTime) {
    const end = endFromInput(start, d.endTime);
    if (!Number.isFinite(end)) return { code: "bad_end", field: "endsAt" };
    if (end - start > 7 * DAY) return { code: "too_long", field: "endsAt" };
  }
  return null;
}

/** Request body for POST / PATCH. */
export function draftToBody(d, { tz = browserTz() } = {}) {
  const start = fromInputs(d.date, d.time);
  const end = d.endTime ? endFromInput(start, d.endTime) : null;
  const body = {
    title: String(d.title || "").trim(),
    description: String(d.description || "").trim(),
    locationKind: d.locationKind,
    startsAt: new Date(start).toISOString(),
    endsAt: end ? new Date(end).toISOString() : null,
    tz,
    repeat: d.repeat === "weekly" ? "weekly" : "none",
  };
  if (d.locationKind === "external") {
    body.locationText = String(d.locationText || "").trim();
    body.channelId = null;
  } else {
    body.channelId = d.channelId;
  }
  if (d.coverPreset && COVER_PRESETS.includes(d.coverPreset)) body.coverPreset = d.coverPreset;
  return body;
}

/** Picture file check before upload: error code or null. */
export function coverFileError(file) {
  if (!file) return null;
  if (!/^image\/(png|jpe?g|webp)$/i.test(String(file.type || ""))) return "bad_type";
  if (Number(file.size) > LIMITS.coverBytes) return "too_large";
  return null;
}
