// "Deneyimini kişiselleştir" client rules. Run: node src/lib/interestServers.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  answerSummary,
  emptyAnswers,
  filterGames,
  initialSwitches,
  joinIds,
  nextStep,
  normalizeAnswers,
  prevStep,
  progressOf,
  questionSteps,
  reasonLine,
  selectedCount,
  setNoGames,
  setOther,
  stepsFor,
  toggleGame,
  togglePurpose,
  toggleTopic,
  PURPOSE_ICONS,
  TOPIC_ICONS,
  calmToOpen,
  settledKey,
  autoSeenKey,
  LEGACY_DELAY_MS,
  settleValue,
  isSettled,
  INVITE_DAYS,
} from "./interestServers.js";

const here = dirname(fileURLToPath(import.meta.url));
let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
};

test("games screen only after the games purpose", () => {
  assert.deepEqual(stepsFor(emptyAnswers()), ["purposes", "topics", "help", "results", "done"]);
  const a = togglePurpose(emptyAnswers(), "games");
  assert.deepEqual(stepsFor(a), ["purposes", "games", "topics", "help", "results", "done"]);
  assert.deepEqual(questionSteps(a), ["purposes", "games", "topics", "help"]);
  assert.equal(nextStep("purposes", a), "games");
  assert.equal(nextStep("purposes", emptyAnswers()), "topics");
  assert.equal(prevStep("topics", a), "games");
  assert.equal(prevStep("purposes", a), null);
  assert.equal(nextStep("done", a), null);
});

test("progress: segments = questions + results", () => {
  const a = togglePurpose(emptyAnswers(), "games");
  assert.deepEqual(progressOf("purposes", a), { total: 5, done: 0, current: 0 });
  assert.deepEqual(progressOf("results", a), { total: 5, done: 4, current: 4 });
  assert.equal(progressOf("topics", emptyAnswers()).total, 4);
});

test("at most 3 purposes; leaving games drops the game answers", () => {
  let a = emptyAnswers();
  for (const id of ["friends", "games", "people", "study"]) a = togglePurpose(a, id);
  assert.deepEqual(a.purposes, ["friends", "games", "people"]);
  a = toggleGame(a, "cs2");
  a = setOther(a, { text: "Valheim", genre: "sandbox" });
  assert.deepEqual(a.games, ["cs2"]);
  a = togglePurpose(a, "games");
  assert.deepEqual(a.games, []);
  assert.equal(a.other, null);
});

test("games, no games, other", () => {
  let a = togglePurpose(emptyAnswers(), "games");
  a = toggleGame(toggleGame(a, "cs2"), "apex");
  assert.deepEqual(a.games, ["cs2", "apex"]);
  a = toggleGame(a, "cs2");
  assert.deepEqual(a.games, ["apex"]);
  a = setNoGames(a, true);
  assert.deepEqual(a.games, []);
  assert.equal(a.noGames, true);
  a = toggleGame(a, "minecraft");
  assert.equal(a.noGames, false);
  a = setOther(a, { text: "x".repeat(60), genre: null });
  assert.equal(a.other.text.length, 40);
  a = setOther(a, { text: "  ", genre: null });
  assert.equal(a.other, null);
});

test("topics toggle", () => {
  let a = toggleTopic(emptyAnswers(), "music");
  a = toggleTopic(a, "film");
  assert.deepEqual(a.topics, ["music", "film"]);
  assert.deepEqual(toggleTopic(a, "music").topics, ["film"]);
});

test("game filter: genre tab + Turkish-insensitive search", () => {
  const games = [
    { id: "cs2", name: "Counter-Strike 2", genre: "shooter" },
    { id: "ets2", name: "Euro Truck Simulator 2", genre: "sandbox" },
    { id: "x", name: "Işık Oyunu", genre: "mobile" },
  ];
  assert.deepEqual(filterGames(games, { genre: "shooter" }).map((g) => g.id), ["cs2"]);
  assert.deepEqual(filterGames(games, { query: "TRUCK" }).map((g) => g.id), ["ets2"]);
  assert.deepEqual(filterGames(games, { query: "isik" }).map((g) => g.id), ["x"]);
  assert.equal(filterGames(games, { genre: "all", query: "" }).length, 3);
});

test("reason lines", () => {
  const t = (k) => `T(${k})`;
  const list = (xs) => xs.join(" ve ");
  const gameName = (id) => ({ cs2: "Counter-Strike 2", apex: "Apex Legends" })[id] || id;
  assert.deepEqual(reasonLine({ kind: "games", games: ["cs2", "apex"] }, { gameName, list, t }), { key: "isv.reason.games", vars: { games: "Counter-Strike 2 ve Apex Legends" } });
  assert.equal(reasonLine({ kind: "games", games: ["cs2"], more: 2 }, { gameName, list, t }).key, "isv.reason.gamesMore");
  assert.deepEqual(reasonLine({ kind: "genre", genre: "shooter" }, { t }).vars, { genre: "T(isv.genre.shooter)" });
  assert.deepEqual(reasonLine({ kind: "topics", topics: ["anime", "art"] }, { t, list }).vars, { topics: "T(isv.topic.anime.t) ve T(isv.topic.art.t)" });
  assert.equal(reasonLine({ kind: "purpose", purpose: "people" }).key, "isv.reason.purpose.people");
  assert.equal(reasonLine({ kind: "everyone" }).key, "isv.reason.everyone");
  assert.equal(reasonLine(null).key, "isv.reason.live");
});

test("switches and join ids", () => {
  const items = [
    { key: "community", serverId: "c", on: true, locked: true, joined: true },
    { key: "shooter", serverId: "s", on: true },
    { key: "music", serverId: "m", on: true },
    { key: "code", serverId: "k", on: false, joined: true, locked: true },
    { key: "anime", serverId: "a", on: false },
  ];
  const sw = initialSwitches(items);
  assert.deepEqual(joinIds(items, sw), ["s", "m"]);
  assert.equal(selectedCount(items, sw), 4);
  const off = { ...sw, m: false, a: true };
  assert.deepEqual(joinIds(items, off), ["s", "a"]);
});

test("normalize and summary", () => {
  const a = normalizeAnswers({ purposes: ["a", "b", "c", "d"], games: ["x", "x"], help: "yes", other: { text: "", genre: null } });
  assert.equal(a.purposes.length, 3);
  assert.deepEqual(a.games, ["x"]);
  assert.equal(a.help, null);
  assert.equal(a.other, null);
  assert.deepEqual(answerSummary({ purposes: ["games"], games: ["cs2"], other: { text: "V", genre: null }, topics: ["music"], help: true }), { purposes: 1, games: 2, topics: 1, help: true, empty: false });
  assert.equal(answerSummary({}).empty, true);
});

test("opens by itself only when the app is calm (owner ask 17 Dec: older accounts too)", () => {
  assert.equal(calmToOpen({}), true);
  assert.equal(calmToOpen({ voiceBusy: true }), false, "never in a call or while ringing");
  assert.equal(calmToOpen({ hidden: true }), false);
  assert.equal(calmToOpen({ modalOpen: true }), false, "never over another dialog (Yeni neler var, a call card)");
  assert.equal(calmToOpen({ typing: true }), false, "never over a half-written message");
  assert.ok(LEGACY_DELAY_MS >= 10_000, "older accounts: after the app settled");
  assert.notEqual(settledKey("u1"), autoSeenKey("u1"));
  assert.match(settledKey("u1"), /u1$/);
});

test("invite card: \"Şimdi değil\" asks again once after 7 days, otherwise never (owner pick 18 Dec)", () => {
  const now = Date.parse("2026-12-18T10:00:00Z");
  const in7 = new Date(now + INVITE_DAYS * 86400_000).toISOString();
  assert.equal(settleValue(null), "1", "no next time: never again");
  assert.equal(settleValue("garbage"), "1");
  assert.equal(settleValue(in7), String(Date.parse(in7)));
  assert.equal(isSettled("1", now), true);
  assert.equal(isSettled(settleValue(in7), now), true, "waits until then");
  assert.equal(isSettled(settleValue(in7), Date.parse(in7) + 1), false, "then asks the server once more");
  assert.equal(isSettled(null, now), false, "nothing stored: ask");
  assert.equal(isSettled("0", now), false);
  assert.equal(isSettled("x", now), false);
});

test("every icon name exists in components/ui/Icon.jsx", () => {
  const icon = readFileSync(join(here, "../components/ui/Icon.jsx"), "utf8");
  for (const name of [...Object.values(PURPOSE_ICONS), ...Object.values(TOPIC_ICONS)]) {
    assert.match(icon, new RegExp(`export const ${name} =`), name);
  }
});

test("every isv key used by the flow exists in every locale", async () => {
  const dir = join(here, "../components/onboarding/personalize");
  const files = [...readdirSync(dir).map((f) => join(dir, f)), join(here, "../components/settings/v4/PrivacyTabInterests.jsx")];
  const used = new Set();
  for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/t\("(isv\.[A-Za-z0-9.]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 50, `found ${used.size} keys`);
  for (const loc of ["en", "tr", "de", "es", "fr", "pt-BR", "ru"]) {
    const mod = await import(join(here, `../i18n/locales/isv.${loc}.js`));
    const cat = Object.values(mod)[0];
    for (const key of used) {
      const v = key.slice(4).split(".").reduce((o, k) => (o ? o[k] : undefined), cat);
      assert.equal(typeof v, "string", `${loc}: ${key}`);
    }
    // No emoji in the strings (owner rule).
    assert.ok(!/\p{Extended_Pictographic}/u.test(JSON.stringify(cat)), `${loc}: emoji`);
  }
});

console.log(`interestServers client: ${n} ok`);
