"use strict";

/**
 * "Deneyimini kişiselleştir" (owner pick draft A, docs/design/interest-servers/README.md):
 * the questions, the answer shape and the suggestion rules. Pure, no database: the routes
 * (routes/interestServers.js) hand in the catalog rows, the liveness of each server and the
 * person's age, and get back the list the client shows.
 *
 * Questions (each screen can be skipped):
 *   1. purposes  "Descall'u en çok ne için kullanacaksın?" (at most 3)
 *   2. games     only when purposes has "games"; tiles + "Listede yok, yaz" (text + genre)
 *                + "Oyun oynamıyorum"
 *   3. topics    optional chips
 *   4. help      "Başlarken yardım ister misin?" (yes for new accounts by default)
 *
 * Scoring (README section 4):
 *   game tile                          its server +3 (second-wave game: its fallback +2)
 *   genre only ("Listede yok" + genre) the genre's server +2
 *   purpose "games"                    +1 to every server a picked game points at
 *   purpose "people" / topic "chat"    meet +3
 *   purpose "study" / topic "study"    study +3
 *   topic chip                         its server +3
 *   purpose "communities", no topics   the two liveliest topic servers +1
 *   help yes                           help is always on (score does not matter)
 * Servers with 3+ points: at most MAX_ON switched on, ties by the Canlılık sırası
 * (lib/onboarding/model.js livenessScore); the rest wait under "Bunlar da ilgini çekebilir".
 * A server with min_age above the person's age (unknown age = hidden) is never listed.
 *
 * Tests: lib/interestServers/model.selftest.cjs.
 */

const PURPOSES = Object.freeze(["friends", "games", "people", "communities", "study"]);
const MAX_PURPOSES = 3;

const GENRES = Object.freeze(["shooter", "sandbox", "mobile", "strategy", "sports"]);

/**
 * Game tiles. `to` = the first-wave server key, `alt` = where a game of a second-wave server
 * goes until that server opens (README: "o zamana kadar ... Nişancı / Mobil sunucularına").
 * Names are product names, shown as written in every language.
 */
const GAMES = Object.freeze([
  { id: "cs2", name: "Counter-Strike 2", genre: "shooter", to: "shooter" },
  { id: "apex", name: "Apex Legends", genre: "shooter", to: "shooter" },
  { id: "r6", name: "Rainbow Six Siege", genre: "shooter", to: "shooter" },
  { id: "fortnite", name: "Fortnite", genre: "shooter", to: "shooter" },
  { id: "pubg", name: "PUBG: Battlegrounds", genre: "shooter", to: "shooter" },
  { id: "cod", name: "Call of Duty", genre: "shooter", to: "shooter" },
  { id: "minecraft", name: "Minecraft", genre: "sandbox", to: "minecraft" },
  { id: "roblox", name: "Roblox", genre: "sandbox", to: "openworld", alt: "minecraft" },
  { id: "gta", name: "GTA Online", genre: "sandbox", to: "openworld", alt: "shooter" },
  { id: "ets2", name: "Euro Truck Simulator 2", genre: "sandbox", to: "openworld" },
  { id: "rust", name: "Rust", genre: "sandbox", to: "openworld", alt: "shooter" },
  { id: "pubgm", name: "PUBG Mobile", genre: "mobile", to: "mobile" },
  { id: "brawl", name: "Brawl Stars", genre: "mobile", to: "mobile" },
  { id: "clashroyale", name: "Clash Royale", genre: "mobile", to: "mobile" },
  { id: "coc", name: "Clash of Clans", genre: "mobile", to: "mobile" },
  { id: "dota2", name: "Dota 2", genre: "strategy", to: "strategy" },
  { id: "mlbb", name: "Mobile Legends", genre: "strategy", to: "strategy", alt: "mobile" },
  { id: "aoe4", name: "Age of Empires IV", genre: "strategy", to: "strategy" },
  { id: "fc", name: "EA SPORTS FC", genre: "sports", to: "sports" },
  { id: "efootball", name: "eFootball", genre: "sports", to: "sports" },
  { id: "rocketleague", name: "Rocket League", genre: "sports", to: "sports" },
]);
const GAME_BY_ID = new Map(GAMES.map((g) => [g.id, g]));
const MAX_GAMES = 30;

/** Genre -> server for "Listede yok" answers (first wave, then the second wave key). */
const GENRE_SERVER = Object.freeze({ shooter: "shooter", sandbox: "minecraft", mobile: "mobile", strategy: "strategy", sports: "sports" });

/** Topic chips. `to` = server key; film has none (Topluluk's #film-dizi-anime channel). */
const TOPICS = Object.freeze([
  { id: "music", to: "music" },
  { id: "tech", to: "code" },
  { id: "anime", to: "anime" },
  { id: "art", to: "anime" },
  { id: "sports", to: "sports" },
  { id: "study", to: "study" },
  { id: "film", to: null },
  { id: "chat", to: "meet" },
]);
const TOPIC_BY_ID = new Map(TOPICS.map((t) => [t.id, t]));
/** Servers that "İlgi alanlarımın topluluklarına katılmak" alone can lift. */
const TOPIC_SERVERS = Object.freeze(["music", "code", "anime", "study", "sports"]);

const MAX_ON = 4;
const ON_SCORE = 3;
const OTHER_TEXT_MAX = 40;
const MAX_MORE = 3;

function uniq(list) {
  return [...new Set(list)];
}

/** Plain one-line text: no control characters, collapsed spaces, capped. */
function cleanText(raw, max) {
  return String(raw == null ? "" : raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Known values only, in catalog order. Unknown keys are dropped, never stored.
 * @returns {{ purposes: string[], games: string[], noGames: boolean, other: {text:string, genre:string|null}|null,
 *            topics: string[], help: boolean|null }}
 */
function sanitizeAnswers(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const want = (list) => new Set(Array.isArray(list) ? list.map((x) => String(x || "").trim()) : []);
  const p = want(src.purposes);
  const purposes = PURPOSES.filter((id) => p.has(id)).slice(0, MAX_PURPOSES);
  const g = want(src.games);
  const noGames = src.noGames === true;
  const games = noGames ? [] : GAMES.filter((x) => g.has(x.id)).map((x) => x.id).slice(0, MAX_GAMES);
  let other = null;
  if (!noGames && src.other && typeof src.other === "object") {
    const text = cleanText(src.other.text, OTHER_TEXT_MAX);
    const genre = GENRES.includes(String(src.other.genre || "")) ? String(src.other.genre) : null;
    if (text || genre) other = { text, genre };
  }
  const t = want(src.topics);
  const topics = TOPICS.filter((x) => t.has(x.id)).map((x) => x.id);
  const help = src.help === true ? true : src.help === false ? false : null;
  return { purposes, games, noGames, other, topics, help };
}

/** Does the answer set say anything at all? */
function isEmpty(a) {
  const x = sanitizeAnswers(a);
  return !x.purposes.length && !x.games.length && !x.other && !x.topics.length && x.help == null && !x.noGames;
}

/** Should question 2 (games) be asked? */
function asksGames(answers) {
  return sanitizeAnswers(answers).purposes.includes("games");
}

/**
 * May a person of `age` (null = unknown) see a catalog entry with `minAge`?
 * Unknown age never passes an age rule (owner rule: hide when unknown).
 */
function ageAllows(minAge, age) {
  const min = Number(minAge) || 0;
  if (min <= 0) return true;
  return Number.isFinite(age) && age >= min;
}

/**
 * Points per server key, plus the reasons that earned them.
 * @param {object} answers  raw or sanitized answers
 * @param {{ active: Set<string>, liveness?: Map<string, number> }} ctx  active catalog keys
 * @returns {Map<string, { score: number, games: string[], topics: string[], purposes: string[], genre: string|null, help: boolean }>}
 */
function scoreServers(answers, { active, liveness = new Map() } = {}) {
  const a = sanitizeAnswers(answers);
  const on = active instanceof Set ? active : new Set(active || []);
  const out = new Map();
  const slot = (key) => {
    if (!out.has(key)) out.set(key, { score: 0, games: [], topics: [], purposes: [], genre: null, help: false });
    return out.get(key);
  };
  const add = (key, n, why) => {
    if (!key || !on.has(key)) return false;
    const s = slot(key);
    s.score += n;
    if (why) why(s);
    return true;
  };

  // Games: +3 to the game's server, +2 to its stand-in while that server is not open.
  const gameServers = new Set();
  for (const id of a.games) {
    const g = GAME_BY_ID.get(id);
    if (!g) continue;
    if (add(g.to, 3, (s) => s.games.push(id))) gameServers.add(g.to);
    else if (g.alt && add(g.alt, 2, (s) => s.games.push(id))) gameServers.add(g.alt);
  }
  // "Listede yok, yaz" with a genre: +2 to that genre's server (no game tile picked there).
  if (a.other?.genre) {
    const key = GENRE_SERVER[a.other.genre];
    if (add(key, 2, (s) => (s.genre = a.other.genre))) gameServers.add(key);
  }
  if (a.purposes.includes("games")) {
    for (const key of gameServers) add(key, 1, (s) => s.purposes.push("games"));
  }
  // Meeting people / chat.
  const meetWhy = [];
  if (a.purposes.includes("people")) meetWhy.push(["purpose", "people"]);
  if (a.topics.includes("chat")) meetWhy.push(["topic", "chat"]);
  if (meetWhy.length) {
    add("meet", 3, (s) => {
      for (const [k, v] of meetWhy) (k === "purpose" ? s.purposes : s.topics).push(v);
    });
  }
  // Studying.
  const studyWhy = [];
  if (a.purposes.includes("study")) studyWhy.push(["purpose", "study"]);
  if (a.topics.includes("study")) studyWhy.push(["topic", "study"]);
  if (studyWhy.length) {
    add("study", 3, (s) => {
      for (const [k, v] of studyWhy) (k === "purpose" ? s.purposes : s.topics).push(v);
    });
  }
  // Topic chips (study / chat handled above, film has no server).
  const topicSeen = new Set();
  for (const id of a.topics) {
    const t = TOPIC_BY_ID.get(id);
    if (!t?.to || id === "study" || id === "chat") continue;
    if (topicSeen.has(t.to)) {
      // Anime + Çizim point at one server: one +3, both named in the reason.
      const s = out.get(t.to);
      if (s) s.topics.push(id);
      continue;
    }
    if (add(t.to, 3, (s) => s.topics.push(id))) topicSeen.add(t.to);
  }
  // "Topluluklar" with no topic: the two liveliest topic servers +1.
  if (a.purposes.includes("communities") && !a.topics.length) {
    const ranked = TOPIC_SERVERS.filter((k) => on.has(k)).sort((x, y) => (liveness.get(y) || 0) - (liveness.get(x) || 0));
    for (const key of ranked.slice(0, 2)) add(key, 1, (s) => s.purposes.push("communities"));
  }
  if (a.help === true) slot("help").help = true;
  return out;
}

/**
 * The suggestion list.
 * @param {object} answers
 * @param {object[]} catalog  { key, serverId, order, active, minAge, ... } (any extra fields are kept)
 * @param {{ age?: number|null, liveness?: Map<string, number>, joined?: Set<string>,
 *           community?: object|null, maxOn?: number }} ctx
 *   joined: server ids the person is already in (listed as "joined", switch locked on)
 *   community: { serverId, ... } Descall Topluluk, always first and on (auto join)
 * @returns {{ items: object[], onCount: number }}
 *   item: { key, serverId, on, locked, joined, score, section: "main"|"more", reason }
 *   reason: { kind: "everyone"|"games"|"genre"|"topics"|"purpose"|"help"|"live", games?, topics?, purpose?, genre? }
 */
function suggest(answers, catalog, { age = null, liveness = new Map(), joined = new Set(), community = null, maxOn = MAX_ON } = {}) {
  const a = sanitizeAnswers(answers);
  const live = (key) => liveness.get(key) || 0;
  const rows = (catalog || []).filter((r) => r && r.key && r.serverId && r.active !== false && ageAllows(r.minAge, age));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const active = new Set(rows.map((r) => r.key));
  const scores = scoreServers(a, { active, liveness });
  const isJoined = (r) => joined.has(String(r.serverId));

  const items = [];
  if (community?.serverId) {
    items.push({ key: "community", serverId: String(community.serverId), on: true, locked: true, joined: joined.has(String(community.serverId)), score: 0, section: "main", reason: { kind: "everyone" } });
  }
  const reasonOf = (key, s) => {
    if (!s) return { kind: "live" };
    if (s.games.length) return { kind: "games", games: s.games.slice(0, 3), more: Math.max(0, s.games.length - 3) };
    if (s.genre) return { kind: "genre", genre: s.genre };
    if (s.topics.length) return { kind: "topics", topics: uniq(s.topics) };
    if (s.purposes.length) return { kind: "purpose", purpose: s.purposes[0] };
    if (s.help) return { kind: "help" };
    return { kind: "live" };
  };

  // Main: 3+ points, ties by liveness then catalog order; at most maxOn switched on.
  const ranked = [...scores.entries()]
    .filter(([key, s]) => key !== "help" && s.score >= ON_SCORE && byKey.has(key))
    .sort((x, y) => y[1].score - x[1].score || live(y[0]) - live(x[0]) || (byKey.get(x[0]).order || 0) - (byKey.get(y[0]).order || 0));
  let onCount = 0;
  const taken = new Set();
  for (const [key, s] of ranked) {
    const r = byKey.get(key);
    const on = onCount < maxOn;
    if (on) onCount += 1;
    taken.add(key);
    items.push({ key, serverId: String(r.serverId), on: on || isJoined(r), locked: isJoined(r), joined: isJoined(r), score: s.score, section: on ? "main" : "more", reason: reasonOf(key, s) });
  }
  // Help: on when asked for (outside the cap); otherwise offered off under "more".
  const help = byKey.get("help");
  if (help && !taken.has("help")) {
    const wanted = a.help === true;
    taken.add("help");
    items.push({ key: "help", serverId: String(help.serverId), on: wanted || isJoined(help), locked: isJoined(help), joined: isJoined(help), score: 0, section: wanted ? "main" : "more", reason: wanted ? { kind: "help" } : { kind: "live" } });
  }
  // "Bunlar da ilgini çekebilir": servers with some points first, then the liveliest.
  const rest = rows
    .filter((r) => !taken.has(r.key))
    .sort((x, y) => (scores.get(y.key)?.score || 0) - (scores.get(x.key)?.score || 0) || live(y.key) - live(x.key) || (x.order || 0) - (y.order || 0))
    .slice(0, MAX_MORE);
  for (const r of rest) {
    const s = scores.get(r.key);
    items.push({ key: r.key, serverId: String(r.serverId), on: isJoined(r), locked: isJoined(r), joined: isJoined(r), score: s?.score || 0, section: "more", reason: reasonOf(r.key, s) });
  }
  // The main section first (in the order above), then "more".
  const main = items.filter((i) => i.section === "main");
  const more = items.filter((i) => i.section === "more");
  return { items: [...main, ...more], onCount: items.filter((i) => i.on && !i.joined).length };
}

/**
 * The server ids a join request may name: only the catalog entries in this person's list
 * (shown to them, age rule applied), never anything else, never twice.
 */
function joinable(requestIds, items) {
  const allowed = new Set((items || []).filter((i) => i.key !== "community").map((i) => String(i.serverId)));
  const out = [];
  for (const raw of Array.isArray(requestIds) ? requestIds : []) {
    const id = String(raw || "");
    if (allowed.has(id) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, 12);
}

/** Aggregate counts for the admin view (no person level data). */
function countAnswers(rows) {
  const out = { people: 0, purposes: {}, games: {}, topics: {}, help: 0 };
  for (const row of rows || []) {
    const a = sanitizeAnswers(row?.answers || row);
    out.people += 1;
    for (const p of a.purposes) out.purposes[p] = (out.purposes[p] || 0) + 1;
    for (const g of a.games) out.games[g] = (out.games[g] || 0) + 1;
    for (const t of a.topics) out.topics[t] = (out.topics[t] || 0) + 1;
    if (a.help === true) out.help += 1;
  }
  return out;
}

/** The question catalog the client draws (labels come from the isv.* strings). */
function questionCatalog() {
  return {
    purposes: PURPOSES.slice(),
    maxPurposes: MAX_PURPOSES,
    genres: GENRES.slice(),
    games: GAMES.map((g) => ({ id: g.id, name: g.name, genre: g.genre })),
    topics: TOPICS.map((t) => ({ id: t.id, to: t.to })),
    otherTextMax: OTHER_TEXT_MAX,
  };
}

module.exports = {
  PURPOSES,
  MAX_PURPOSES,
  GENRES,
  GAMES,
  GENRE_SERVER,
  TOPICS,
  TOPIC_SERVERS,
  MAX_ON,
  ON_SCORE,
  MAX_MORE,
  OTHER_TEXT_MAX,
  sanitizeAnswers,
  isEmpty,
  asksGames,
  ageAllows,
  scoreServers,
  suggest,
  joinable,
  countAnswers,
  questionCatalog,
};
