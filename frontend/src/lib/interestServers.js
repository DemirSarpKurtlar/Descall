/**
 * "Deneyimini kişiselleştir" (owner pick draft A, docs/design/interest-servers/): pure rules
 * the flow screens share. The server scores and re-checks everything
 * (backend/lib/interestServers/model.js); this module only decides which screen comes next,
 * what a selection looks like, which reason line a suggestion reads and which ids a join sends.
 */

/** Turkish-insensitive folding (same rule as lib/slashCommands.js foldTr, no imports). */
export function foldTr(value) {
  return String(value || "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export const MAX_PURPOSES = 3;
export const OTHER_TEXT_MAX = 40;

/** Phosphor icon names per answer id (components/ui/Icon.jsx exports). */
export const PURPOSE_ICONS = Object.freeze({
  friends: "Users",
  games: "Gamepad2",
  people: "HandWaving",
  communities: "Compass",
  study: "GraduationCap",
});
export const TOPIC_ICONS = Object.freeze({
  music: "Music",
  tech: "Code",
  anime: "Sparkles",
  art: "Palette",
  sports: "Trophy",
  study: "BookOpen",
  film: "Clapperboard",
  chat: "MessageCircle",
});
/** Server a topic chip leads to (the card's small line); null = Topluluk's channel. */
export const TOPIC_SERVER = Object.freeze({
  music: "music",
  tech: "code",
  anime: "anime",
  art: "anime",
  sports: "sports",
  study: "study",
  film: null,
  chat: "meet",
});

export function emptyAnswers() {
  return { purposes: [], games: [], noGames: false, other: null, topics: [], help: null };
}

/** Normalise whatever the server or a draft holds. */
export function normalizeAnswers(raw) {
  const a = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? [...new Set(v.map(String))] : []);
  const other = a.other && typeof a.other === "object" ? { text: String(a.other.text || "").slice(0, OTHER_TEXT_MAX), genre: a.other.genre ? String(a.other.genre) : null } : null;
  return {
    purposes: list(a.purposes).slice(0, MAX_PURPOSES),
    games: list(a.games),
    noGames: a.noGames === true,
    other: other && (other.text || other.genre) ? other : null,
    topics: list(a.topics),
    help: a.help === true ? true : a.help === false ? false : null,
  };
}

/** The question screens for these answers: the games screen only after "Oyun". */
export function stepsFor(answers) {
  const a = normalizeAnswers(answers);
  const steps = ["purposes"];
  if (a.purposes.includes("games")) steps.push("games");
  steps.push("topics", "help", "results", "done");
  return steps;
}

/** Questions only (the progress bar and "Soru n / m"). */
export function questionSteps(answers) {
  return stepsFor(answers).filter((s) => s !== "results" && s !== "done");
}

/**
 * Progress for the top bar: segments = questions + results, filled = screens behind,
 * `half` = the current one is half filled (draft A).
 */
export function progressOf(step, answers) {
  const steps = stepsFor(answers).filter((s) => s !== "done");
  const i = steps.indexOf(step);
  return { total: steps.length, done: Math.max(0, i), current: i };
}

export function nextStep(step, answers) {
  const steps = stepsFor(answers);
  const i = steps.indexOf(step);
  return i >= 0 && i < steps.length - 1 ? steps[i + 1] : null;
}

export function prevStep(step, answers) {
  const steps = stepsFor(answers);
  const i = steps.indexOf(step);
  return i > 0 ? steps[i - 1] : null;
}

/** Toggle one purpose; at most MAX_PURPOSES (a fourth tap is ignored). */
export function togglePurpose(answers, id) {
  const a = normalizeAnswers(answers);
  if (a.purposes.includes(id)) a.purposes = a.purposes.filter((p) => p !== id);
  else if (a.purposes.length < MAX_PURPOSES) a.purposes = [...a.purposes, id];
  // Leaving "Oyun" drops the game answers too (the screen is skipped).
  if (!a.purposes.includes("games")) {
    a.games = [];
    a.other = null;
    a.noGames = false;
  }
  return a;
}

export function toggleGame(answers, id) {
  const a = normalizeAnswers(answers);
  a.games = a.games.includes(id) ? a.games.filter((g) => g !== id) : [...a.games, id];
  if (a.games.length) a.noGames = false;
  return a;
}

export function setNoGames(answers, on) {
  const a = normalizeAnswers(answers);
  a.noGames = Boolean(on);
  if (a.noGames) {
    a.games = [];
    a.other = null;
  }
  return a;
}

export function setOther(answers, { text, genre }) {
  const a = normalizeAnswers(answers);
  const next = { text: String(text || "").slice(0, OTHER_TEXT_MAX), genre: genre || null };
  a.other = next.text.trim() || next.genre ? next : null;
  if (a.other) a.noGames = false;
  return a;
}

export function toggleTopic(answers, id) {
  const a = normalizeAnswers(answers);
  a.topics = a.topics.includes(id) ? a.topics.filter((x) => x !== id) : [...a.topics, id];
  return a;
}

/** Game tiles for a genre tab ("all" = every genre) and a search (Turkish-insensitive). */
export function filterGames(games, { genre = "all", query = "" } = {}) {
  const q = foldTr(String(query || "").trim());
  return (games || []).filter((g) => (genre === "all" || g.genre === genre) && (!q || foldTr(g.name).includes(q)));
}

/**
 * The reason line of a suggestion as an i18n key + vars.
 * @param {object} reason  { kind, games?, more?, topics?, purpose?, genre? } from the server
 * @param {{ gameName: (id) => string, list: (names: string[]) => string, t: Function }} fmt
 */
export function reasonLine(reason, { gameName = (x) => x, list = (xs) => xs.join(", "), t = (k) => k } = {}) {
  const r = reason || { kind: "live" };
  switch (r.kind) {
    case "everyone":
      return { key: "isv.reason.everyone", vars: {} };
    case "games": {
      const names = (r.games || []).map(gameName);
      if (r.more > 0) return { key: "isv.reason.gamesMore", vars: { games: list(names), n: r.more } };
      return { key: "isv.reason.games", vars: { games: list(names) } };
    }
    case "genre":
      return { key: "isv.reason.genre", vars: { genre: t(`isv.genre.${r.genre}`) } };
    case "topics":
      return { key: "isv.reason.topics", vars: { topics: list((r.topics || []).map((id) => t(`isv.topic.${id}.t`))) } };
    case "purpose":
      return { key: `isv.reason.purpose.${r.purpose}`, vars: {} };
    case "help":
      return { key: "isv.reason.help", vars: {} };
    default:
      return { key: "isv.reason.live", vars: {} };
  }
}

/** Switch state per server id: the server's default (on) unless the person changed it. */
export function initialSwitches(items) {
  const out = {};
  for (const i of items || []) out[i.serverId] = Boolean(i.on);
  return out;
}

/** Ids to send to POST /join: switched on, not joined yet, not the community (auto join). */
export function joinIds(items, switches) {
  return (items || []).filter((i) => !i.joined && !i.locked && i.key !== "community" && switches?.[i.serverId]).map((i) => i.serverId);
}

/** "6 sunucu seçili": everything that will be on after the join (joined ones count). */
export function selectedCount(items, switches) {
  return (items || []).filter((i) => i.joined || i.locked || switches?.[i.serverId]).length;
}

/** Counts shown in Ayarlar › Gizlilik › İlgi alanların. */
export function answerSummary(answers) {
  const a = normalizeAnswers(answers);
  return {
    purposes: a.purposes.length,
    games: a.games.length + (a.other ? 1 : 0),
    topics: a.topics.length,
    help: a.help,
    empty: !a.purposes.length && !a.games.length && !a.other && !a.topics.length && a.help == null && !a.noGames,
  };
}

/** The flow opens by itself once per account and browser session at most. */
export const AUTO_KEY = "descall:isv:auto";
export function autoSeenKey(userId) {
  return `${AUTO_KEY}:${userId || "anon"}`;
}

/**
 * Once the server answered something other than "pending" (done / skipped / cleared), this
 * browser stops asking at every app start (localStorage, per account): the GET is only for
 * people who may still get the flow by itself.
 */
export const SETTLED_KEY = "descall:isv:settled";
export function settledKey(userId) {
  return `${SETTLED_KEY}:${userId || "anon"}`;
}

/**
 * The settled flag's value: "1" = never ask again on this browser; a number (ms) = ask the
 * server again after that time (the invite card's "Şimdi değil": it may come back once, 7 days
 * later, nextAt from POST /claim, POST /invite or GET .inviteNextAt).
 */
export function settleValue(nextAt) {
  const at = nextAt ? Date.parse(nextAt) : NaN;
  return Number.isFinite(at) ? String(at) : "1";
}

/** Whether a stored settled value still keeps this browser from asking (now in ms). */
export function isSettled(value, now = Date.now()) {
  if (value === "1") return true;
  const at = Number(value);
  return Number.isFinite(at) && at > 0 && now < at;
}

/** The invite card comes back at most this long after "Şimdi değil" (server: INVITE_DAYS). */
export const INVITE_DAYS = 7;

/** Another dialog on screen (any modal layer, a call card's alert): the automatic open waits. */
export const OTHER_DIALOG_SELECTOR = '[aria-modal="true"], [role="alertdialog"]';

/** Older accounts (autoKind "legacy") get the flow only after the app has been calm this long. */
export const LEGACY_DELAY_MS = 20_000;

/**
 * Whether the app is calm enough to open a full-screen flow by itself: never in a call (also
 * ringing), never over another dialog, never while the window is hidden or the person is
 * typing a message.
 */
export function calmToOpen({ voiceBusy = false, hidden = false, modalOpen = false, typing = false } = {}) {
  return !voiceBusy && !hidden && !modalOpen && !typing;
}

/** Window event that opens the flow (Ayarlar › Gizlilik › İlgi alanların › Düzenle). */
export const OPEN_EVENT = "descall:open-personalize";
/** Fired when the flow closes (Settings re-reads the answers). */
export const CHANGED_EVENT = "descall:personalize-changed";
export function openPersonalize(detail = {}) {
  try {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail }));
  } catch {
    /* no window */
  }
}
