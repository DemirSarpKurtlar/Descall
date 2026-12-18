import assert from "node:assert/strict";
import { KESFET_SORTS, normalizeSort, formatCount, memberCount, coverUrl, mergePage, summaryLine, paneState, isSearchShortcut } from "./kesfet.js";

assert.deepEqual(KESFET_SORTS.map((s) => s.key), ["members", "new", "active"], "Popüler / Yeni / Aktif map to the server's sort values");
assert.equal(normalizeSort("new"), "new");
assert.equal(normalizeSort("bogus"), "members");
assert.equal(normalizeSort(undefined), "members", "default order is Popüler");

assert.equal(formatCount(1416, "tr"), "1.416");
assert.equal(formatCount(1416, "en"), "1,416");
assert.equal(formatCount(-3, "tr"), "0");
assert.equal(memberCount({ memberCount: 0 }), 1);
assert.equal(memberCount({ memberCount: 21 }), 21);

assert.equal(coverUrl({ bannerUrl: "b", splashUrl: "s" }), "b");
assert.equal(coverUrl({ splashUrl: "s" }), "s");
assert.equal(coverUrl({}), null);

const merged = mergePage([{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 3 }, null]);
assert.deepEqual(merged.map((s) => s.id), [1, 2, 3], "a server on two pages shows once");

assert.equal(summaryLine({ loading: true }).key, "kesfet.loading");
assert.deepEqual(summaryLine({ count: 12, sort: "members" }), { key: "kesfet.summary", vars: { n: "12" }, subKey: "kesfet.subPopular" });
assert.equal(summaryLine({ count: 24, hasMore: true, sort: "new" }).vars.n, "24+");
assert.equal(summaryLine({ count: 24, sort: "new" }).subKey, "kesfet.subNew");
assert.deepEqual(summaryLine({ count: 0, query: "mine" }), { key: "kesfet.results", vars: { n: "0" } });

assert.equal(paneState({ loading: true, list: [] }), "loading");
assert.equal(paneState({ list: [], query: "x" }), "no-results", "an empty search is not 'no public servers'");
assert.equal(paneState({ list: [], query: "" }), "empty");
assert.equal(paneState({ list: [], error: "boom" }), "error");
assert.equal(paneState({ list: [{ id: 1 }], error: "boom" }), "list", "a failed next page keeps the list");

assert.equal(isSearchShortcut({ ctrlKey: true, key: "k" }), true);
assert.equal(isSearchShortcut({ metaKey: true, key: "K" }), true);
assert.equal(isSearchShortcut({ ctrlKey: true, shiftKey: true, key: "k" }), false);
assert.equal(isSearchShortcut({ key: "k" }), false);

console.log("kesfet.selftest.mjs: ok");
