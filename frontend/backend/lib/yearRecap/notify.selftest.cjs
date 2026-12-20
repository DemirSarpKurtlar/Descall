"use strict";
// node backend/lib/yearRecap/notify.selftest.cjs  (notice job + batch pages, fake store)
const assert = require("node:assert/strict");
const { COPY, LANGS, yt } = require("../../i18n/yearRecap");
const N = require("./notify");
const B = require("./batch");
const M = require("./model");

// copy: every key in every language, same placeholders, no emoji
for (const [key, entry] of Object.entries(COPY)) {
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(",");
  for (const l of LANGS) {
    assert.ok(entry[l], `${key} ${l}`);
    assert.equal(ph(entry[l]), ph(entry.tr), `${key} ${l} placeholders`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(entry[l]), `${key} ${l} emoji`);
  }
}
assert.equal(yt("tr", "readyTitle"), "Descall Yılın hazır");
assert.match(yt("de-DE", "readyBody", { year: 2026 }), /2026/);
assert.equal(N.pushPayload().deepLink, "/?year=1");

(async () => {
  // notices: claimed once, socket + push per claimed row, nothing before 15 Dec 20:00
  const rows = [{ user_id: "a" }, { user_id: "b" }];
  const claimed = new Set(["b"]); // b already claimed by another node
  const pushes = [];
  const emits = [];
  N.configure({
    store: {
      dueNotices: async () => rows,
      claimNotice: async (id) => (claimed.has(id) ? false : (claimed.add(id), true)),
    },
    push: async (ids) => pushes.push(...ids),
    emit: (id, ev) => emits.push([id, ev]),
  });
  assert.deepEqual(await N.sendDue({ now: Date.parse("2026-12-15T16:00:00Z") }), { sent: 0, full: false });
  const out = await N.sendDue({ now: Date.parse("2026-12-15T19:00:00Z") });
  assert.equal(out.sent, 1);
  assert.deepEqual(pushes, ["a"]);
  assert.deepEqual(emits, [["a", "year:ready"]]);
  assert.equal(N.sleepFor(null, 0), 6 * 3600_000);
  assert.equal(N.sleepFor(10_000, 0), 11_000);
  assert.equal(N.sleepFor(1, 0, { full: true }), 5000);

  // batch: quiet hours, pages with cursor, rank + finish at the end
  assert.equal(B.inQuietHours(Date.parse("2026-12-15T00:00:00Z")), true); // 03:00 Istanbul
  assert.equal(B.inQuietHours(Date.parse("2026-12-15T09:00:00Z")), false); // 12:00
  assert.equal(B.untilQuiet(Date.parse("2026-12-15T09:00:00Z")), 13 * 3600_000); // to 01:00 = 22:00Z

  const ids = Array.from({ length: B.PAGE + 3 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  let run = null;
  let ranked = 0;
  const computed = [];
  B.configure({
    now: () => Date.parse("2026-12-15T00:00:00Z"),
    store: {
      getRun: async () => run,
      saveRun: async (_y, patch) => {
        run = { ...(run || {}), ...patch };
      },
      candidates: async ({ after, limit, minDays }) => {
        assert.equal(minDays, M.MIN_ACTIVE_DAYS);
        const from = after ? ids.indexOf(after) + 1 : 0;
        return ids.slice(from, from + limit).map((userId) => ({ userId, activeDays: 12 }));
      },
      rank: async () => {
        ranked += 1;
      },
    },
    service: () => ({ computeOne: async (id) => computed.push(id) }),
  });
  const p1 = await B.runPage();
  assert.deepEqual(p1, { computed: B.PAGE, finished: false });
  assert.equal(run.cursor_id, ids[B.PAGE - 1]);
  const p2 = await B.runPage();
  assert.deepEqual(p2, { computed: 3, finished: true });
  assert.equal(ranked, 1);
  assert.ok(run.finished_at && run.ranked_at);
  assert.equal(run.users_done, B.PAGE + 3);
  assert.deepEqual(computed, ids);
  const p3 = await B.runPage();
  assert.equal(p3.already, true);
  assert.equal(ranked, 1);

  console.log("yearRecap notify + batch selftest ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
