/**
 * Client rules of server events (src/lib/serverEvents.js): live / soon chips on channel rows,
 * the counter, time parts, drafts and their checks (same codes as the server), links.
 * Run: node frontend/src/lib/serverEvents.selftest.mjs
 */
import assert from "node:assert/strict";
import {
  badgeOf,
  channelTag,
  detailsError,
  draftOf,
  draftToBody,
  endFromInput,
  errorKey,
  eventIdFromSearch,
  eventLink,
  facesOf,
  fromInputs,
  liveOf,
  minutesUntil,
  newDraft,
  nextTickIn,
  placeError,
  stateAt,
  timeParts,
  upcomingOf,
  coverFileError,
  MIN,
  HOUR,
  DAY,
} from "./serverEvents.js";

const now = new Date(2026, 11, 12, 20, 45).getTime();
const iso = (ms) => new Date(ms).toISOString();
const ev = (id, startOff, extra = {}) => {
  const start = now + startOff;
  return {
    id,
    serverId: "s1",
    title: id,
    status: "scheduled",
    locationKind: "voice",
    channelId: "C-" + id,
    startsAt: iso(start),
    endsAt: null,
    repeat: "none",
    occurrence: { start: iso(start), end: iso(start + 2 * HOUR), open: false },
    interestedCount: 0,
    faces: [],
    ...extra,
  };
};

let n = 0;

// 1. State follows the clock between fetches.
{
  const e = ev("okey", 15 * MIN);
  assert.equal(stateAt(e, now), "scheduled");
  assert.equal(stateAt(e, now + 16 * MIN), "live");
  assert.equal(stateAt(e, now + 3 * HOUR), "ended");
  assert.equal(stateAt({ ...e, repeat: "weekly" }, now + 3 * HOUR), "scheduled", "a weekly event waits for next week");
  assert.equal(stateAt({ ...e, status: "cancelled" }, now + 16 * MIN), "cancelled");
  const open = ev("sahne", -45 * MIN, { status: "live", occurrence: { start: iso(now - 45 * MIN), end: iso(now - 1), open: true } });
  assert.equal(stateAt(open, now), "live", "an open voice event lives until the server ends it");
  assert.equal(minutesUntil(e, now), 15);
  n += 1;
}

// 2. Channel chips, counter, order.
{
  const live = ev("sahne", -45 * MIN, { status: "live", locationKind: "stage" });
  const soon = ev("okey", 15 * MIN);
  const later = ev("film", 6 * DAY);
  const far = ev("far", 10 * DAY);
  const gone = ev("old", -5 * HOUR, { status: "ended" });
  const list = [far, later, soon, gone, live];
  assert.equal(channelTag(list, "C-sahne", now).kind, "live");
  const s = channelTag(list, "c-okey", now);
  assert.equal(s.kind, "soon");
  assert.equal(s.at, now + 15 * MIN);
  assert.equal(channelTag(list, "C-film", now), null, "a week away: no chip");
  assert.equal(channelTag(list, null, now), null);
  assert.deepEqual(badgeOf(list, now), { live: 1, upcoming: 2 });
  assert.deepEqual(upcomingOf(list, now).map((e) => e.id), ["sahne", "okey", "film", "far"]);
  assert.deepEqual(liveOf(list, now).map((e) => e.id), ["sahne"]);
  assert.equal(nextTickIn([soon], now), 60_000, "nothing changes within a minute: wake once a minute");
  assert.ok(nextTickIn([ev("x", 30_000)], now) <= 30_050);
  n += 1;
}

// 3. Time parts and faces.
{
  assert.equal(timeParts(ev("a", 15 * MIN), now).day, "today");
  assert.equal(timeParts(ev("b", 20 * HOUR), now).day, "tomorrow");
  assert.equal(timeParts(ev("c", 3 * DAY), now).day, "date");
  assert.equal(timeParts(ev("c", 3 * DAY), now).end, now + 3 * DAY + 2 * HOUR);
  const f = facesOf({ interestedCount: 27, faces: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] }, 3);
  assert.equal(f.shown.length, 3);
  assert.equal(f.more, 24);
  n += 1;
}

// 4. Drafts: checks match the server codes, body shape.
{
  const d = newDraft(now);
  assert.equal(new Date(fromInputs(d.date, d.time)).getMinutes(), 0);
  assert.ok(fromInputs(d.date, d.time) > now + 30 * MIN);
  assert.equal(placeError(d), "bad_location");
  assert.equal(placeError({ ...d, locationKind: "voice" }), "channel_required");
  assert.equal(placeError({ ...d, locationKind: "voice", channelId: "c1" }), null);
  assert.equal(placeError({ ...d, locationKind: "external", locationText: "  " }), "location_required");
  assert.equal(detailsError({ ...d, title: "" }, now).code, "title_required");
  assert.equal(detailsError({ ...d, title: "x".repeat(101) }, now).code, "title_too_long");
  assert.equal(detailsError({ ...d, title: "Okey", date: "2026-12-12", time: "10:00" }, now).code, "start_in_past");
  const keep = fromInputs("2026-12-12", "10:00");
  assert.equal(detailsError({ ...d, title: "Okey", date: "2026-12-12", time: "10:00" }, now, { keepStart: keep }), null, "an edit keeps a started event's time");
  assert.equal(detailsError({ ...d, title: "Okey" }, now), null);
  const start = fromInputs("2026-12-12", "21:00");
  assert.equal(endFromInput(start, "23:30"), start + 2.5 * HOUR);
  assert.equal(endFromInput(start, "01:00"), start + 4 * HOUR, "past midnight = next day");
  const body = draftToBody({ ...d, title: " Okey Gecesi ", locationKind: "voice", channelId: "c1", date: "2026-12-12", time: "21:00", endTime: "23:30", repeat: "weekly" }, { tz: "Europe/Istanbul" });
  assert.equal(body.title, "Okey Gecesi");
  assert.equal(body.channelId, "c1");
  assert.equal(body.repeat, "weekly");
  assert.equal(body.tz, "Europe/Istanbul");
  assert.equal(Date.parse(body.endsAt) - Date.parse(body.startsAt), 2.5 * HOUR);
  const ext = draftToBody({ ...d, title: "Kitap", locationKind: "external", locationText: " Moda Sahili ", channelId: "c1" });
  assert.equal(ext.channelId, null);
  assert.equal(ext.locationText, "Moda Sahili");
  assert.equal(ext.endsAt, null);
  const back = draftOf({ ...ev("k", 3 * DAY), endsAt: iso(now + 3 * DAY + HOUR), coverPreset: "books", repeat: "weekly" });
  assert.equal(back.repeat, "weekly");
  assert.equal(back.coverPreset, "books");
  assert.ok(back.endTime);
  assert.equal(coverFileError({ type: "image/gif", size: 10 }), "bad_type");
  assert.equal(coverFileError({ type: "image/png", size: 5 * 1024 * 1024 }), "too_large");
  assert.equal(coverFileError({ type: "image/webp", size: 1000 }), null);
  n += 1;
}

// 5. Links and error keys.
{
  assert.equal(eventLink({ id: "e1", serverId: "s1" }), "https://descall.com/servers/s1?event=e1");
  assert.equal(eventIdFromSearch("?event=5e1f0000-0000-4000-8000-000000000001&x=1"), "5e1f0000-0000-4000-8000-000000000001");
  assert.equal(eventIdFromSearch("?event=<script>"), null);
  assert.equal(errorKey("start_in_past"), "sev.err.start_in_past");
  assert.equal(errorKey("weird"), "sev.err.generic");
  n += 1;
}

console.log(`serverEvents client selftest: ${n} groups ok`);
