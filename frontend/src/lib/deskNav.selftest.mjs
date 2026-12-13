// node src/lib/deskNav.selftest.mjs
import assert from "node:assert/strict";
import { DESK_NAV_TABLETS, deskNavColumn, deskNavEnabled, deskNavHomeRow, readDeskNavOverride } from "./deskNav.js";

const store = (v) => ({ getItem: () => v });

// Owner rule: Tauri desktop only, never phones.
assert.equal(deskNavEnabled({ tauri: true, isMobile: false, glassDesktop: true }), true);
assert.equal(deskNavEnabled({ tauri: false, isMobile: false, glassDesktop: true }), false, "Electron / web keep the old nav");
assert.equal(deskNavEnabled({ tauri: true, isMobile: true, glassDesktop: true }), false, "phone layout never changes");
assert.equal(deskNavEnabled({ tauri: true, isMobile: true, glassDesktop: true, override: "on" }), false, "override cannot reach phones");
assert.equal(deskNavEnabled({ tauri: true, isMobile: false, glassDesktop: false }), false, "needs the glass desktop theme");
assert.equal(deskNavEnabled({ tauri: true, isMobile: false, glassDesktop: true, override: "off" }), false);
assert.equal(deskNavEnabled({ tauri: false, isMobile: false, glassDesktop: true, override: "on" }), true);

// Tablets (owner: "tabletler için de öyle olsun"): on since the 4.5.0 rollout.
assert.equal(DESK_NAV_TABLETS, true, "4.5.0 rollout: tablets get the new desktop nav");
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true }), true, "tablets on by default since 4.5.0");
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, tabletsOn: false }), false, "the switch still decides");
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, tabletsOn: true }), true);
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, override: "on" }), true);
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, tabletsOn: true, override: "off" }), false);
assert.equal(deskNavEnabled({ tablet: true, isMobile: true, glassDesktop: true, tabletsOn: true }), false, "phone layout on a small tablet window stays");

assert.equal(readDeskNavOverride(store("1")), "on");
assert.equal(readDeskNavOverride(store("0")), "off");
assert.equal(readDeskNavOverride(store(null)), "");
assert.equal(readDeskNavOverride({ getItem() { throw new Error("blocked"); } }), "");

assert.equal(deskNavColumn({ activeView: "servers", activeServer: { id: "s1" } }), "server");
assert.equal(deskNavColumn({ activeView: "servers", activeServer: null }), "home");
assert.equal(deskNavColumn({ activeView: "chat", activeServer: { id: "s1" } }), "home");

assert.equal(deskNavHomeRow({ activeView: "friends" }), "friends");
assert.equal(deskNavHomeRow({ activeView: "activity" }), "friends");
assert.equal(deskNavHomeRow({ activeView: "calls" }), "friends");
assert.equal(deskNavHomeRow({ activeView: "calls", conversationOpen: true }), "");
assert.equal(deskNavHomeRow({ activeView: "chat", startOn: true }), "start");
assert.equal(deskNavHomeRow({ activeView: "chat", startOn: true, conversationOpen: true }), "");
assert.equal(deskNavHomeRow({ activeView: "chat", startOn: false }), "");

console.log("deskNav selftest ok");
