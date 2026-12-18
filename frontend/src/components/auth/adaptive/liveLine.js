/**
 * The one live line under the sign-in card (owner pick draft A "Odak", 18 Dec 2026): pure
 * model, no React, so the selftest can run it in plain Node.
 *
 * Every live fact appears once: the online count on the first line, the busiest public
 * server (and, every LIVE_LINE_ROTATE_MS, the next one) on the second line, today's sign-ups
 * as the chip on the right. Nothing to show (nobody online, no public server, nobody joined
 * today): `empty`, and the line is not drawn at all.
 */

/** The second line moves to the next server this often (a timer, never a CSS loop). */
export const LIVE_LINE_ROTATE_MS = 6000;
/** At most this many server icons overlap on the left. */
export const LIVE_LINE_ICONS = 3;
/** At most this many servers take turns on the second line. */
export const LIVE_LINE_ITEMS = 5;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * One second-line item per public server, busiest first: people in a voice room, then an
 * event, then people online, then members only. Servers with nothing live are kept last (a
 * "members" line) so a quiet day still names a real place.
 */
export function liveLineItems(servers) {
  const out = [];
  for (const s of Array.isArray(servers) ? servers : []) {
    if (!s || !s.name) continue;
    const voice = num(s.voice?.count);
    const online = num(s.online);
    const members = num(s.members);
    let item;
    if (voice > 0) item = { kind: "voice", count: voice, rank: 3e6 + voice };
    else if (s.event?.title) item = { kind: "event", title: String(s.event.title), startsAt: s.event.startsAt || null, rank: 2e6 };
    else if (online > 0) item = { kind: "online", count: online, rank: 1e6 + online };
    else if (members > 0) item = { kind: "members", count: members, rank: members / 1e3 };
    else continue;
    out.push({ ...item, key: `${item.kind}-${s.slug || s.name}`, slug: s.slug || "", name: String(s.name), url: s.url || null, icon: { slug: s.slug || "", name: String(s.name), iconUrl: s.iconUrl || null } });
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, LIVE_LINE_ITEMS);
}

/**
 * The line's model from GET /api/public-pages/live (null until the first answer).
 *   { empty, online, joined, icons: [server], items: [item] }
 */
export function liveLineModel(data) {
  const servers = Array.isArray(data?.servers) ? data.servers.filter((s) => s && s.name) : [];
  const online = num(data?.platform?.online);
  const joined = num(data?.platform?.joinedToday);
  const items = liveLineItems(servers);
  const bySlug = new Map(servers.map((s) => [s.slug || s.name, s]));
  // Icons in the same order as the second line, so the first icon is the server it names.
  const icons = items.map((i) => bySlug.get(i.slug || i.name)).filter(Boolean).slice(0, LIVE_LINE_ICONS);
  return { empty: online === 0 && items.length === 0 && joined === 0, online, joined, icons, items };
}

/** The next second-line index (wraps), or the same one when there is nothing to rotate. */
export function nextLiveIndex(index, length) {
  if (!(length > 1)) return 0;
  return (Number(index) + 1) % length;
}
