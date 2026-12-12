"use strict";

/** node frontend/backend/lib/serverEvents/model.selftest.cjs */

const assert = require("node:assert/strict");
const m = require("./model");
const { Permissions: P } = require("../serverPermissions");

const MIN = 60_000;
const at = (s) => Date.parse(s);
let n = 0;
const t = (name, fn) => {
  fn();
  n += 1;
};

const CH = "11111111-2222-4333-8444-555555555555";
const NOW = at("2026-12-12T17:45:00Z"); // 20:45 Istanbul

t("validate: full create body", () => {
  const r = m.validateInput(
    { title: "  Okey   Gecesi ", description: "Dört kişilik masa.\r\n\r\n\r\nPuanla.", locationKind: "voice", channelId: CH, startsAt: "2026-12-12T18:00:00Z", endsAt: "2026-12-12T20:30:00Z", tz: "Europe/Istanbul", repeat: "weekly", coverPreset: "cards" },
    { now: NOW }
  );
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.value.title, "Okey Gecesi");
  assert.equal(r.value.description, "Dört kişilik masa.\n\nPuanla.");
  assert.equal(r.value.channel_id, CH);
  assert.equal(r.value.location_text, null);
  assert.equal(r.value.repeat, "weekly");
  assert.equal(r.value.cover_preset, "cards");
});

t("validate: refusals", () => {
  const base = { title: "x", locationKind: "external", locationText: "Moda Sahili", startsAt: "2026-12-13T12:00:00Z" };
  assert.equal(m.validateInput({ ...base, title: "   " }, { now: NOW }).code, "title_required");
  assert.equal(m.validateInput({ ...base, title: "a".repeat(101) }, { now: NOW }).code, "title_too_long");
  assert.equal(m.validateInput({ ...base, locationKind: "dm" }, { now: NOW }).code, "bad_location");
  assert.equal(m.validateInput({ ...base, locationText: "" }, { now: NOW }).code, "location_required");
  assert.equal(m.validateInput({ ...base, locationKind: "voice" }, { now: NOW }).code, "channel_required");
  assert.equal(m.validateInput({ ...base, startsAt: "2026-12-12T10:00:00Z" }, { now: NOW }).code, "start_in_past");
  assert.equal(m.validateInput({ ...base, startsAt: "2028-01-01T10:00:00Z" }, { now: NOW }).code, "start_too_far");
  assert.equal(m.validateInput({ ...base, endsAt: "2026-12-13T11:00:00Z" }, { now: NOW }).code, "bad_end");
  assert.equal(m.validateInput({ ...base, endsAt: "2026-12-30T11:00:00Z" }, { now: NOW }).code, "too_long");
  assert.equal(m.validateInput({ ...base, tz: "Mars/Olympus" }, { now: NOW }).code, "bad_tz");
  assert.equal(m.validateInput({ ...base, repeat: "daily" }, { now: NOW }).code, "bad_repeat");
  assert.equal(m.validateInput({ ...base, coverPreset: "javascript:" }, { now: NOW }).code, "bad_cover");
  assert.equal(m.validateInput({ ...base, description: "d".repeat(1001) }, { now: NOW }).code, "description_too_long");
  const ok = m.validateInput(base, { now: NOW });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.channel_id, null);
  assert.equal(ok.value.location_text, "Moda Sahili");
});

t("validate: partial edit keeps other fields", () => {
  const cur = { location_kind: "voice", channel_id: CH, starts_at: "2026-12-12T18:00:00Z", ends_at: null };
  const r = m.validateInput({ title: "Yeni ad" }, { now: NOW, partial: true, current: cur });
  assert.deepEqual(r.value, { title: "Yeni ad" });
  const e = m.validateInput({ endsAt: "2026-12-12T17:00:00Z" }, { now: NOW, partial: true, current: cur });
  assert.equal(e.code, "bad_end");
  const moved = m.validateInput({ locationKind: "external", locationText: "Kadıköy" }, { now: NOW, partial: true, current: cur });
  assert.equal(moved.value.channel_id, null);
  assert.equal(moved.value.location_text, "Kadıköy");
});

t("weekly: same wall-clock time across daylight saving (Europe/Berlin)", () => {
  const first = at("2026-03-20T19:00:00Z"); // Fri 20:00 CET
  const next = m.addWeeksInZone(first, 2, "Europe/Berlin"); // 3 Apr, CEST
  assert.equal(new Date(next).toISOString(), "2026-04-03T18:00:00.000Z");
  const back = m.addWeeksInZone(at("2026-10-16T18:00:00Z"), 2, "Europe/Berlin"); // 20:00 CEST -> 20:00 CET
  assert.equal(new Date(back).toISOString(), "2026-10-30T19:00:00.000Z");
  assert.equal(new Date(m.addWeeksInZone(NOW, 1, "Europe/Istanbul")).toISOString(), "2026-12-19T17:45:00.000Z");
});

const weekly = {
  id: "e1",
  status: "scheduled",
  location_kind: "stage",
  channel_id: CH,
  starts_at: "2026-11-28T17:00:00Z", // Sat 20:00 Istanbul
  ends_at: "2026-11-28T19:00:00Z",
  tz: "Europe/Istanbul",
  repeat: "weekly",
  starts_set_at: "2026-11-20T10:00:00Z",
};

t("occurrence: weekly finds this week's live one, then the next", () => {
  const occ = m.occurrenceAt(weekly, NOW);
  assert.equal(new Date(occ.start).toISOString(), "2026-12-12T17:00:00.000Z");
  assert.equal(m.liveState(weekly, NOW), "live");
  const after = m.occurrenceAt(weekly, at("2026-12-12T19:30:00Z"));
  assert.equal(new Date(after.start).toISOString(), "2026-12-19T17:00:00.000Z");
  assert.equal(m.liveState(weekly, at("2026-12-12T19:30:00Z")), "scheduled");
  // ended early this week -> next week
  const endedEarly = { ...weekly, ended_at: "2026-12-12T17:40:00Z" };
  assert.equal(new Date(m.occurrenceAt(endedEarly, NOW).start).toISOString(), "2026-12-19T17:00:00.000Z");
  // repeat_until stops the series
  assert.equal(m.occurrenceAt({ ...weekly, repeat_until: "2026-12-01T00:00:00Z" }, NOW), null);
  assert.equal(m.liveState({ ...weekly, repeat_until: "2026-12-01T00:00:00Z" }, NOW), "ended");
  assert.equal(m.followingStarts(weekly, m.occurrenceAt(weekly, NOW), 2).length, 2);
});

t("live state: one-off, open-ended voice, external default, cancel, early start", () => {
  const one = { status: "scheduled", location_kind: "voice", channel_id: CH, starts_at: "2026-12-12T18:00:00Z", ends_at: null, repeat: "none" };
  assert.equal(m.liveState(one, NOW), "scheduled");
  assert.equal(m.liveState(one, at("2026-12-12T18:05:00Z")), "live");
  assert.equal(m.liveState(one, at("2026-12-12T18:10:00Z"), { channelEmpty: true }), "live", "grace");
  assert.equal(m.liveState(one, at("2026-12-12T18:16:00Z"), { channelEmpty: true }), "ended");
  assert.equal(m.liveState(one, at("2026-12-13T06:01:00Z")), "ended", "12 h cap");
  const ext = { status: "scheduled", location_kind: "external", location_text: "Moda", starts_at: "2026-12-12T18:00:00Z", repeat: "none" };
  assert.equal(m.liveState(ext, at("2026-12-12T19:59:00Z"), { channelEmpty: true }), "live");
  assert.equal(m.liveState(ext, at("2026-12-12T20:01:00Z")), "ended");
  assert.equal(m.liveState({ ...one, status: "cancelled" }, NOW), "cancelled");
  assert.equal(m.liveState({ ...one, started_at: "2026-12-12T17:40:00Z" }, NOW), "live", "started early");
  assert.equal(m.liveState({ ...one, started_at: "2026-12-12T12:00:00Z" }, NOW), "scheduled", "too early to count");
});

t("reminders: pre15 and start once, late ones dropped, late creation skips pre15", () => {
  const ev = { status: "scheduled", location_kind: "voice", channel_id: CH, starts_at: "2026-12-12T18:00:00Z", ends_at: null, repeat: "none", starts_set_at: "2026-12-10T10:00:00Z" };
  assert.deepEqual(m.dueReminders(ev, at("2026-12-12T17:44:00Z")), []);
  assert.deepEqual(m.dueReminders(ev, NOW).map((d) => d.kind), ["pre15"]);
  assert.deepEqual(m.dueReminders(ev, at("2026-12-12T17:50:30Z")), [], "pre15 later than 5 min is dropped");
  assert.deepEqual(m.dueReminders(ev, at("2026-12-12T18:00:10Z")).map((d) => d.kind), ["start"]);
  assert.deepEqual(m.dueReminders(ev, at("2026-12-12T18:10:30Z")), [], "start later than 10 min is dropped");
  const late = { ...ev, starts_set_at: "2026-12-12T17:50:00Z" };
  assert.deepEqual(m.dueReminders(late, at("2026-12-12T17:50:00Z")), [], "created 10 min before: no pre15");
  assert.deepEqual(m.dueReminders(late, at("2026-12-12T18:00:00Z")).map((d) => d.kind), ["start"]);
  assert.deepEqual(m.dueReminders({ ...ev, status: "cancelled" }, NOW), []);
  // weekly: the key is the occurrence start
  const w = m.dueReminders(weekly, at("2026-12-19T16:46:00Z"));
  assert.equal(w[0].kind, "pre15");
  assert.equal(new Date(w[0].occurrenceStart).toISOString(), "2026-12-19T17:00:00.000Z");
});

t("next wake: sleeps until the next due time, at most 10 minutes", () => {
  const ev = { status: "scheduled", location_kind: "voice", channel_id: CH, starts_at: "2026-12-12T20:00:00Z", repeat: "none" };
  assert.equal(m.nextWakeAt([ev], NOW), NOW + m.IDLE_RECHECK_MS);
  const soon = { ...ev, starts_at: "2026-12-12T18:05:00Z" };
  assert.equal(m.nextWakeAt([soon], NOW), at("2026-12-12T17:50:00Z"));
  assert.equal(m.nextWakeAt([], NOW), NOW + m.IDLE_RECHECK_MS);
  const live = { ...ev, starts_at: "2026-12-12T17:30:00Z" };
  assert.equal(m.nextWakeAt([live], NOW), NOW + MIN, "live: re-check each minute for the empty rule");
});

t("recipients: switches and this-week skip", () => {
  const occ = at("2026-12-12T18:00:00Z");
  const rows = [
    { user_id: "a" },
    { user_id: "b", notify_before: false },
    { user_id: "c", notify_start: false },
    { user_id: "d", skip_occurrence: "2026-12-12T18:00:00Z" },
  ];
  assert.deepEqual(m.reminderRecipients(rows, "pre15", occ), ["a", "c"]);
  assert.deepEqual(m.reminderRecipients(rows, "start", occ), ["a", "b"]);
  assert.deepEqual(m.reminderRecipients(rows, "cancelled", occ), ["a", "b", "c", "d"]);
});

t("permissions: CREATE_EVENTS edits own, MANAGE_EVENTS any", () => {
  const ev = { creator_id: "u1" };
  assert.equal(m.canCreate(0n, P), false);
  assert.equal(m.canCreate(P.CREATE_EVENTS, P), true);
  assert.equal(m.canCreate(P.MANAGE_EVENTS, P), true);
  assert.equal(m.canCreate(P.MANAGE_CHANNELS, P), false, "channel managers are not event hosts");
  assert.equal(m.canEditEvent(P.CREATE_EVENTS, ev, "u1", P), true);
  assert.equal(m.canEditEvent(P.CREATE_EVENTS, ev, "u2", P), false);
  assert.equal(m.canEditEvent(P.MANAGE_EVENTS, ev, "u2", P), true);
  assert.equal(m.canEditEvent(P.ADMINISTRATOR, ev, "u2", P), true);
});

t("public shape + scopes + badge", () => {
  const pub = m.publicEvent({ ...weekly, server_id: "s", title: "Cumartesi Sohbeti", description: "" }, NOW, { interestedCount: 42, canEdit: true });
  assert.equal(pub.status, "live");
  assert.equal(pub.repeat, "weekly");
  assert.equal(pub.interestedCount, 42);
  assert.equal(pub.nextStarts.length, 3);
  assert.equal("cover_path" in pub, false);
  assert.equal(m.inScope(pub, "upcoming"), true);
  assert.equal(m.inScope(pub, "interested"), false);
  assert.equal(m.inScope({ ...pub, status: "ended" }, "past"), true);
  assert.deepEqual(m.badgeOf([pub, { status: "scheduled", occurrence: { start: "2026-12-13T12:00:00Z" } }, { status: "scheduled", occurrence: { start: "2027-01-30T12:00:00Z" } }], NOW), { live: 1, upcoming: 1 });
  const sorted = m.sortForScope([{ status: "scheduled", startsAt: "2026-12-13T00:00:00Z", occurrence: { start: "2026-12-13T00:00:00Z" } }, pub], "upcoming");
  assert.equal(sorted[0].status, "live");
});

console.log(`serverEvents model selftest: ${n} groups ok`);
