// Desktop server list menus (Dec 2026) render with react-dom/server: Turkish copy, an icon
// on every row, the current notification level, danger rows last, per-server gating.
// Interaction (hover / keys) runs in the real browser: e2e/contextMenuPlacement.e2e.cjs.
// Run: node src/components/servers/serverContextMenus.render.selftest.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "srvmenu-"));
const J = (p) => JSON.stringify(join(src, p));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import ReactDOM from "react-dom";
ReactDOM.createPortal = (children) => children;
import { LocaleProvider } from ${J("context/LocaleContext.jsx")};
export { translate, loadI18nCatalogs } from ${J("i18n/index.js")};
import * as menus from ${J("components/servers/ServerContextMenus.jsx")};
export const menuAnchorOf = menus.menuAnchorOf;
export const headerAnchor = menus.headerMenuAnchor;
export function render(name, props) {
  return renderToString(h(LocaleProvider, null, h(menus[name], props)));
}
`;
const file = join(out, "bundle.mjs");
await build({
  stdin: { contents: entry, resolveDir: src, loader: "jsx" },
  bundle: true, platform: "node", format: "esm", outfile: file, jsx: "automatic", logLevel: "silent",
  loader: { ".css": "empty", ".png": "empty", ".svg": "empty", ".webp": "empty", ".gif": "empty", ".woff2": "empty" },
  define: { "import.meta.env": JSON.stringify({ MODE: "test", DEV: false, PROD: true }) },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
});

const store = new Map([["descall_language", "tr"]]);
globalThis.window ??= globalThis;
globalThis.localStorage ??= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.navigator ??= { userAgent: "node", language: "tr-TR", languages: ["tr-TR"] };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
const el = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, dataset: {} });
globalThis.document ??= { documentElement: el(), body: el(), head: el(), createElement: el, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: "visible", hidden: false, cookie: "" };
globalThis.innerWidth ??= 1440; globalThis.innerHeight ??= 900;
globalThis.location ??= { hostname: "descall.com", href: "https://descall.com/servers", pathname: "/servers", search: "", hash: "", origin: "https://descall.com", protocol: "https:" };
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
for (const k of ["HTMLElement", "Element", "Node", "Event", "Image", "ResizeObserver", "IntersectionObserver", "MutationObserver", "BroadcastChannel"]) globalThis[k] ??= class { observe() {} disconnect() {} unobserve() {} addEventListener() {} postMessage() {} close() {} };
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
const reactErrors = [];
const origError = console.error;
console.error = (...a) => { const m = String(a[0]); if (/useLayoutEffect does nothing on the server/.test(m)) return; reactErrors.push(m); origError(...a); };

const M = await import(pathToFileURL(file).href);
await M.loadI18nCatalogs("tr");
const unent = (s) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/<!-- -->/g, "");
const R = (name, props) => { const before = reactErrors.length; const html = unent(M.render(name, props)); assert.equal(reactErrors.length, before, `React error in ${name}`); return html; };
const rows = (html) => [...html.matchAll(/<button([^>]*class="ctxm-item[^>]*)>([\s\S]*?)<\/button>/g)]
  .map((m) => ({
    attrs: m[1],
    cls: (m[1].match(/class="([^"]*)"/) || [])[1],
    id: (m[1].match(/data-ctxm-id="([^"]*)"/) || [])[1],
    body: m[2],
    label: (m[2].match(/class="ctxm-label">([^<]*)</) || [])[1],
  }));

const on = {};
const owner = { id: "s1", name: "Oyun Gecesi", isOwner: true, memberCount: 128, notificationLevel: "mentions", channels: [], myPermissions: null };
let html = R("ServerRowContextMenu", { menu: { server: owner, x: 100, y: 100 }, title: "Oyun Gecesi", folders: [{ id: "f1", name: "Okul" }], unread: 0, onClose() {}, on });
let r = rows(html);
// Server menu v2 (draft A): same items / order as the header menu; delete lives in Server Settings.
assert.deepEqual(r.map((x) => x.label), [
  "Davet et", "Sunucu ayarları", "Kanal oluştur", "Kategori oluştur", "Etkinlik oluştur", "Bildirim ayarları", "Sunucuyu sessize al",
  "Sunucu profilim", "Klasöre taşı", "Okundu olarak işaretle", "Sunucu ID'sini kopyala", "Sunucudan ayrıl",
]);
assert.ok(html.includes('role="menu"') && html.includes("Oyun Gecesi") && html.includes("128 üye"), "header: name + member count");
assert.ok(r.every((x) => /class="ctxm-ic"[^>]*><svg/.test(x.body)), "every row has an icon");
assert.ok(r.at(-1).cls.includes("is-danger") && !r.at(-2).cls.includes("is-danger"), "leave is the one red row, last");
assert.ok(r[0].cls.includes("is-accent"), "Kişi davet et in the brand colour");
assert.ok(r.find((x) => x.id === "markRead").cls.includes("is-disabled"), "nothing unread → mark as read disabled");
assert.match(r.find((x) => x.id === "notifications").body, /Sadece @bahsetmeler/, "notification row shows the current level");
assert.match(r.find((x) => x.id === "mute").attrs, /aria-haspopup="menu"/);
assert.match(r.find((x) => x.id === "nickname").body, /Takma ad/);
assert.equal((html.match(/class="ctxm-sep"/g) || []).length, 3, "four sections");

// A plain member of another server: only its own permissions count.
const member = { id: "s2", name: "Kulüp", memberCount: 9, channels: [{ id: "c1", type: "text" }], myPermissions: { flags: { CREATE_INSTANT_INVITE: true } } };
r = rows(R("ServerRowContextMenu", { menu: { server: member, x: 10, y: 10 }, title: "Kulüp", folders: [], unread: 4, onClose() {}, on }));
assert.deepEqual(r.map((x) => x.id), ["invite", "notifications", "mute", "moveToFolder", "markRead", "copyId", "leave"]);
assert.ok(!r.find((x) => x.id === "markRead").cls.includes("is-disabled"));

// Header menu (server menu v2): the same rows, no header block, hung under the server name.
html = R("ServerHeaderMenu", { server: owner, anchorRect: { left: 72, top: 40, bottom: 88, width: 240 }, folders: [{ id: "f1", name: "Okul" }], unread: 0, onClose() {}, on });
const hr = rows(html);
assert.deepEqual(hr.map((x) => x.id), ["invite", "settings", "createChannel", "createCategory", "createEvent", "notifications", "mute", "nickname", "moveToFolder", "markRead", "copyId", "leave"]);
assert.ok(html.includes("smv2-menu") && !html.includes("ctxm-head"), "narrow Discord-style menu without the row header");
assert.deepEqual(M.headerAnchor({ left: 72, top: 40, bottom: 88, width: 240 }), { x: 80, y: 92, rect: { left: 80, top: 40, bottom: 92 }, keyboard: false });

// Folder + category menus in the same style.
r = rows(R("FolderContextMenu", { menu: { folder: { id: "f1", name: "Okul" }, x: 1, y: 1 }, collapsed: false, count: 2, anyUnread: true, allMuted: false, onClose() {}, on }));
assert.deepEqual(r.map((x) => x.label), ["Klasörü daralt", "Tümünü okundu olarak işaretle", "Tümünü sessize al", "Klasörü yeniden adlandır", "Klasörü sil"]);
assert.ok(r.every((x) => /<svg/.test(x.body)) && r.at(-1).cls.includes("is-danger"));
r = rows(R("CategoryContextMenu", { menu: { node: { id: "k1", name: "Genel" }, x: 1, y: 1 }, title: "Genel", caps: { manageChannels: true, manageRoles: false }, collapsed: true, unread: 0, onClose() {}, on }));
assert.deepEqual(r.map((x) => x.id), ["markRead", "toggle", "muteCategory", "createChannel", "edit", "deleteCategory"]);
assert.equal(r[2].label, "Kategoriyi sustur");
assert.equal(r[1].label, "Kategoriyi aç");

// Long-press anchor: under the pressed row, flipping above it; not a keyboard opening.
assert.deepEqual(M.menuAnchorOf({ rect: { x: 10, y: 100, width: 200, height: 40 } }), { x: 10, y: 140, rect: { left: 10, top: 100, bottom: 140 }, keyboard: false });
assert.deepEqual(M.menuAnchorOf({ x: 5, y: 6, anchorRect: null }), { x: 5, y: 6, rect: null });

console.log("serverContextMenus.render selftest ok");
