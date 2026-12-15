/**
 * In-app stories feed store (lib/stories/store.js): one feed load per session, socket events,
 * optimistic seen / mute, not-ready = nothing, the cheap ring selector, upload state, events.
 * Run: node frontend/src/lib/stories/store.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

// The app imports without extensions (Vite); let node find ./x.js the same way.
const hook = `
export async function resolve(spec, ctx, next) {
  if ((spec.startsWith("./") || spec.startsWith("../")) && !/\\.[cm]?jsx?$|\\.json$/.test(spec)) {
    for (const ext of [".js", ".jsx", "/index.js"]) {
      try { return await next(spec + ext, ctx); } catch {}
    }
  }
  return next(spec, ctx);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url);

// Minimal browser globals: fetch is the only network the store uses (through authedRequest).
const calls = [];
let feedAnswer = { ready: false };
let feedStatus = 200;
globalThis.window = globalThis.window || {
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent(e) {
    (globalThis.__events ||= []).push(e);
    return true;
  },
  location: { origin: "http://localhost", hostname: "localhost", search: "", pathname: "/" },
};
globalThis.CustomEvent = globalThis.CustomEvent || class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), method: opts.method || "GET", body: opts.body });
  const u = String(url);
  if (u.endsWith("/api/stories/feed")) {
    return { ok: feedStatus < 400, status: feedStatus, json: async () => feedAnswer };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};

const store = await import("./store.js");
const flush = () => new Promise((r) => setTimeout(r, 0));

const NOW = Date.now();
const iso = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();
const exp = (minAgo) => new Date(NOW - minAgo * 60000 + 24 * 3600000).toISOString();
const st = (id, minAgo, seen = false) => ({ id, kind: "photo", createdAt: iso(minAgo), expiresAt: exp(minAgo), seen });

// --- the exported API the viewer / composer build against
for (const name of [
  "subscribeStories",
  "getStoriesState",
  "useStoryRing",
  "useStoryFeed",
  "useStoryPerson",
  "useStoryUpload",
  "markStorySeen",
  "refreshStories",
  "attachStoriesSocket",
  "setStoriesMe",
  "resetStories",
  "openStoryViewer",
  "openStoryComposer",
  "setUploadState",
  "addOwnStory",
  "removeStoryLocal",
  "muteStories",
  "unmuteStories",
  "onStoryViewed",
  "ringOf",
]) {
  assert.equal(typeof store[name], "function", `store exports ${name}`);
}

// --- not ready: nothing anywhere (no strip, no ring, no +)
const sock = (() => {
  const h = new Map();
  return {
    on: (ev, fn) => h.set(ev, fn),
    off: (ev) => h.delete(ev),
    emit: (ev, p) => h.get(ev)?.(p),
    has: (ev) => h.has(ev),
  };
})();
const detach = store.attachStoriesSocket(sock, "me");
await flush();
await flush();
let s = store.getStoriesState();
assert.equal(s.ready, false);
assert.equal(s.loaded, true);
assert.equal(store.ringOf("me"), "none", "not ready = no + badge");
assert.equal(calls.filter((c) => c.url.endsWith("/feed")).length, 1, "one feed request");

// --- ready feed
feedAnswer = {
  ready: true,
  me: { stories: [] },
  people: [
    { user: { id: "zeynep", username: "zeynep" }, stories: [st("z1", 300, true)], latestAt: iso(300), allSeen: true, muted: false },
    { user: { id: "ayse", username: "ayse", displayName: "Ayşe" }, stories: [st("a1", 180), st("a2", 20)], latestAt: iso(20), allSeen: false, muted: false },
    { user: { id: "ghost", username: "ghost" }, stories: [], latestAt: null, allSeen: true, muted: false },
  ],
};
await store.refreshStories();
assert.equal(calls.filter((c) => c.url.endsWith("/feed")).length, 1, "no reload inside the 60 s floor");
await store.refreshStories({ force: true });
s = store.getStoriesState();
assert.equal(s.ready, true);
assert.deepEqual(s.people.map((p) => p.user.id), ["ayse", "zeynep"], "ordered, empty people dropped");
assert.equal(s.newCount, 1);
assert.equal(store.ringOf("ayse"), "unseen");
assert.equal(store.ringOf("zeynep"), "seen");
assert.equal(store.ringOf("me"), "own-none");
assert.equal(store.ringOf("nobody"), "none");
assert.equal(store.ringOf(null), "none");
assert.equal(store.personOf("ayse").stories.length, 2);

// --- listeners fire once per change; snapshot stable between changes
let fired = 0;
const un = store.subscribeStories(() => {
  fired += 1;
});
assert.equal(store.getStoriesState(), store.getStoriesState(), "stable snapshot");

// --- markStorySeen: optimistic, one POST per story
store.markStorySeen("a1");
store.markStorySeen("a1");
store.markStorySeen("a2");
await flush();
assert.equal(store.ringOf("ayse"), "seen");
const views = calls.filter((c) => c.url.includes("/view"));
assert.equal(views.length, 2, "one POST per story");
assert.ok(views.every((c) => c.method === "POST"));
assert.ok(fired >= 2);

// --- seen survives a reload that raced it
await store.refreshStories({ force: true });
assert.equal(store.ringOf("ayse"), "seen", "seen stories stay seen after a reload");

// --- uploading ring
store.setUploadState({ progress: 0.64, phase: "processing", kind: "video" });
assert.equal(store.ringOf("me"), "uploading");
assert.equal(store.getStoriesState().upload.progress, 0.64);
store.setUploadState({ progress: 0.9 });
assert.equal(store.getStoriesState().upload.phase, "processing", "patches merge");
store.setUploadState(null);
assert.equal(store.ringOf("me"), "own-none");
store.addOwnStory(st("own1", 0));
assert.equal(store.ringOf("me"), "own");
store.removeStoryLocal("own1");
assert.equal(store.ringOf("me"), "own-none");

// --- socket: deleted removes locally, viewed bumps own count + notifies
assert.ok(sock.has("story:new") && sock.has("story:deleted") && sock.has("story:viewed"));
sock.emit("story:deleted", { userId: "zeynep", storyId: "z1" });
assert.equal(store.ringOf("zeynep"), "none");
store.addOwnStory({ ...st("own2", 0), viewCount: 0 });
let viewed = null;
const offViewed = store.onStoryViewed((p) => {
  viewed = p;
});
sock.emit("story:viewed", { storyId: "own2", viewer: { id: "ayse" }, reaction: "heart" });
assert.equal(viewed.storyId, "own2");
assert.equal(store.getStoriesState().feed.me.stories[0].viewCount, 1);
sock.emit("story:viewed", { storyId: "own2", viewer: { id: "ayse" }, reaction: null, replied: true });
assert.equal(store.getStoriesState().feed.me.stories[0].viewCount, 1, "a reply from the same viewer is not a new view");
assert.equal(viewed.replied, true);
offViewed();

// --- story:new debounces into one forced reload
const before = calls.filter((c) => c.url.endsWith("/feed")).length;
sock.emit("story:new", { userId: "ayse" });
sock.emit("story:new", { userId: "mert" });
await new Promise((r) => setTimeout(r, 500));
assert.equal(calls.filter((c) => c.url.endsWith("/feed")).length, before + 1, "two events, one reload");

// --- mute: optimistic grey ring + PUT; unmute DELETE
await store.refreshStories({ force: true });
feedAnswer.people[1].stories = [st("a1", 180), st("a2", 20)];
await store.refreshStories({ force: true });
const mutePromise = store.muteStories({ id: "ayse", displayName: "Ayşe" }, { silent: true });
const muted = store.getStoriesState().people.find((p) => p.user.id === "ayse");
assert.equal(muted.muted, true);
assert.equal(await mutePromise, true);
assert.ok(calls.some((c) => c.method === "PUT" && c.url.endsWith("/api/stories/mutes/ayse")));
await store.unmuteStories("ayse", { silent: true });
assert.ok(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/api/stories/mutes/ayse")));
assert.equal(store.getStoriesState().people.find((p) => p.user.id === "ayse").muted, false);

// --- events for the viewer / composer
globalThis.__events = [];
store.openStoryViewer({ userId: 7, storyId: "s1" });
store.openStoryComposer({ kind: "text" });
assert.equal(globalThis.__events[0].type, "descall:story-view");
assert.deepEqual(globalThis.__events[0].detail, { userId: "7", storyId: "s1" });
assert.equal(globalThis.__events[1].type, "descall:story-compose");
assert.deepEqual(globalThis.__events[1].detail, { kind: "text" });
// Deep link `/?story=<id>`: the owner comes from the loaded feed.
assert.equal(store.ownerOfStory("a2"), "ayse");
store.openStoryViewer({ storyId: "a2" });
assert.deepEqual(globalThis.__events[2].detail, { userId: "ayse", storyId: "a2" });
store.openStoryViewer({ storyId: "nope" });
assert.deepEqual(globalThis.__events[3].detail, { userId: null, storyId: "nope" });

// --- a failing feed after a good one keeps what is on screen; reset forgets everything
feedStatus = 500;
await store.refreshStories({ force: true });
assert.equal(store.getStoriesState().ready, true);
store.resetStories();
assert.equal(store.getStoriesState().ready, false);
assert.equal(store.ringOf("ayse"), "none");
// first load failing = nothing (exactly like before stories)
await store.refreshStories({ force: true });
assert.equal(store.getStoriesState().ready, false);
assert.equal(store.getStoriesState().loaded, true);

un();
detach();
assert.ok(!sock.has("story:new"), "cleanup removes the listeners");

// --- the documented signatures are at the top of store.js
const src = readFileSync(new URL("./store.js", import.meta.url), "utf8");
const head = src.slice(0, src.indexOf("import "));
for (const name of ["subscribeStories", "getStoriesState", "useStoryRing", "useStoryFeed", "markStorySeen", "refreshStories", "attachStoriesSocket", "openStoryViewer", "openStoryComposer", "setUploadState", "useStoryUpload"]) {
  assert.ok(head.includes(name), `store.js header documents ${name}`);
}
assert.ok(!/setInterval\(/.test(src), "no polling interval in the store");

console.log("stories store selftest ok");
process.exit(0);
