// Channel mentions `<#channelId>` (owner report 17 Dec 2026 "böyle olan mesajları düzelt": the
// pinned welcome of the interest servers showed raw `<#b12e8c55-...>`). Renders a bubble in Node
// (esbuild + react-dom/server) and checks the plain-text paths (previews, search, reply quote).
//   node src/components/chat/ChannelMentions.render.selftest.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "chanmention-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import MessageContent from ${JSON.stringify(join(here, "MessageContent.jsx"))};
import { registerServerChannels, channelTokensToText } from ${JSON.stringify(join(src, "lib/channelMentions.js"))};
import { plainText, tokenizeInline } from ${JSON.stringify(join(src, "lib/messageMarkdown.js"))};
import { stripPreviewMarkdown as listPreviewText } from ${JSON.stringify(join(src, "lib/listPreview.js"))};
export { registerServerChannels, channelTokensToText, plainText, tokenizeInline, listPreviewText };
export function bubble(text) { return renderToString(h(LocaleProvider, null, h(MessageContent, { text }))); }
`;
const file = join(out, "bundle.mjs");
try {
  await build({
    stdin: { contents: entry, resolveDir: src, loader: "jsx" },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    jsx: "automatic",
    logLevel: "silent",
    loader: { ".css": "empty", ".png": "empty", ".svg": "empty", ".webp": "empty", ".gif": "empty", ".woff2": "empty", ".mp3": "empty" },
    define: { "import.meta.env": JSON.stringify({ MODE: "test", DEV: false, PROD: true }) },
    banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  });

  const store = new Map();
  globalThis.window ??= globalThis;
  globalThis.localStorage ??= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  globalThis.navigator ??= { userAgent: "node" };
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.location ??= { hostname: "descall.com", href: "https://descall.com/", pathname: "/", search: "", hash: "", origin: "https://descall.com", protocol: "https:" };
  globalThis.addEventListener ??= () => {};
  globalThis.removeEventListener ??= () => {};
  globalThis.dispatchEvent ??= () => true;
  const el = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, dataset: {} });
  globalThis.document ??= { documentElement: el(), body: el(), head: el(), createElement: el, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: "visible", hidden: false, cookie: "" };
  for (const k of ["HTMLElement", "SVGElement", "Element", "Node", "Event", "CustomEvent", "Image", "ResizeObserver", "IntersectionObserver", "MutationObserver"]) globalThis[k] ??= class { observe() {} disconnect() {} unobserve() {} };
  globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
  globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
  const origError = console.error;
  console.error = (...a) => { if (/useLayoutEffect does nothing on the server/.test(String(a[0]))) return; origError(...a); };

  const m = await import(pathToFileURL(file).href);
  const HELP = "b12e8c55-8ff6-4374-bfc9-da77c85c69ff";
  const BUG = "713bb1c5-11a0-4a09-a1ca-e133fe438744";
  const VOICE = "ae5f775d-4f9f-4c4a-8c6d-bbebfb903d4c";
  const GONE = "00000000-0000-4000-8000-00000000dead";
  const text = `Takıldığın her şeyi <#${HELP}> kanalında sorabilirsin. Hata: <#${BUG}>. Ses: <#${VOICE}>. Eski: <#${GONE}>`;

  // Before the server list is known: no raw token anywhere, unknown channels read as such.
  assert.ok(!/<#[0-9a-f-]{36}>/.test(m.plainText(text)), "plainText never shows the raw token");
  assert.ok(m.tokenizeInline(text).filter((t) => t.type === "channel").length === 4, "four channel tokens");

  m.registerServerChannels([{ id: "srv-help", name: "Descall Yardım", channels: [
    { id: "cat", name: "YARDIM", type: "category" },
    { id: HELP, name: "yardım-iste", type: "text" },
    { id: BUG, name: "hata-bildir", type: "text" },
    { id: VOICE, name: "Canlı destek", type: "voice" },
  ] }]);
  const html = m.bubble(text);
  assert.ok(!html.includes("&lt;#"), "no raw <# token in the bubble");
  assert.ok(html.includes(`data-channel-mention="${HELP}"`) && html.includes("yardım-iste"), "text channel pill");
  assert.ok(html.includes(`data-channel-mention="${VOICE}"`) && html.includes("is-voice"), "voice room pill");
  assert.ok(/msg-channel-mention is-unknown[^>]*data-channel-mention="[^"]*dead"/.test(html), "unknown channel is a muted pill");
  // Inside bold and next to role / emoji syntax too.
  assert.ok(m.bubble(`**Önemli: <#${BUG}>**`).includes(`data-channel-mention="${BUG}"`), "pill inside bold");

  const plain = m.plainText(text);
  assert.ok(plain.includes("#yardım-iste") && plain.includes("#hata-bildir"), "plain text names the channels");
  assert.ok(plain.includes("Ses: Canlı destek."), "voice rooms without #");
  assert.ok(/Eski: #\S+/.test(plain), "unknown channel still reads as a #word");
  assert.equal(m.channelTokensToText(`<#${HELP}>`), "#yardım-iste");
  const preview = m.listPreviewText ? m.listPreviewText(text) : plain;
  assert.ok(!/<#[0-9a-f-]{36}>/.test(String(preview)), "list preview has no raw token");
  console.log("ChannelMentions render selftest OK");
} finally {
  rmSync(out, { recursive: true, force: true });
}
