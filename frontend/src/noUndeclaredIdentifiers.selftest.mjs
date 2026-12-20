/**
 * No free variable that nothing declares in the app sources.
 *
 * Production (Dec 2026, Hata Kayıtları "match is not defined", Windows app 4.5.8 / 4.8.2 and
 * descall.com 4.6.0 on server pages): a merge left two lines of the delete-server dialog
 * (`const canSubmit = match && ...`) inside ConfirmDeleteChannelDialog in ServersSidebar.jsx,
 * where `match`, `password` and `passwordRequired` do not exist. Every "Kanalı sil" /
 * "Kategoriyi sil" threw a ReferenceError on render. The same scan found `locale` used but
 * never read from useLocale() in the poll app card's full-screen avatar (AppCard.jsx).
 * Vite builds such code without a word, so this test parses every .js / .jsx file under
 * src with Babel and fails on an identifier read that no scope declares and that is not a
 * known global of the page, a worklet or the build (`__DESCALL_VERSION__`).
 * `typeof x` is allowed (that is the feature-detection form).
 *
 * Run: node src/noUndeclaredIdentifiers.selftest.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const require = createRequire(import.meta.url);
const parser = require("@babel/parser");
const traverse = require("@babel/traverse").default;

// Globals of a browser page / WebView that Node does not have (Node's own come from globalThis).
const BROWSER = new Set(`
  window document navigator location history screen localStorage sessionStorage indexedDB caches
  matchMedia getComputedStyle requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback
  createImageBitmap alert confirm prompt open close print scrollTo innerWidth innerHeight devicePixelRatio
  Audio AudioContext webkitAudioContext OfflineAudioContext AudioWorkletNode MediaStream MediaRecorder
  MediaStreamTrack RTCPeerConnection RTCSessionDescription RTCIceCandidate RTCRtpSender RTCRtpReceiver
  VideoEncoder VideoDecoder VideoFrame AudioEncoder AudioData EncodedVideoChunk
  Element HTMLElement HTMLCanvasElement HTMLMediaElement HTMLVideoElement HTMLImageElement HTMLInputElement
  Node Text Image FileReader FontFace Path2D OffscreenCanvas CSS Notification Worker SharedWorker
  XMLHttpRequest IntersectionObserver ResizeObserver MutationObserver PerformanceObserver
  PointerEvent PopStateEvent KeyboardEvent MouseEvent TouchEvent CustomEvent DOMParser DOMRect
  ClipboardItem PublicKeyCredential IDBKeyRange ScrollTimeline ViewTimeline
`.split(/\s+/).filter(Boolean));
// AudioWorkletGlobalScope (softGateWorklet.js runs there).
const WORKLET = new Set(["AudioWorkletProcessor", "registerProcessor", "sampleRate", "currentTime", "currentFrame"]);
// Build-time defines (vite.config.js `define`).
const DEFINES = new Set(["__DESCALL_VERSION__"]);
const KNOWN = (name) => name in globalThis || BROWSER.has(name) || WORKLET.has(name) || DEFINES.has(name) || name === "arguments";

function sourceFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules") sourceFiles(p, out);
    } else if (/\.(jsx?)$/.test(e.name) && !/\.(selftest|test)\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

/** Free identifiers read in `code` that no scope declares and that are not known globals. */
export function undeclaredReads(code, { isKnown = KNOWN } = {}) {
  const ast = parser.parse(code, { sourceType: "module", plugins: ["jsx"] });
  const found = [];
  const check = (path, name) => {
    if (path.scope.hasBinding(name, true) || isKnown(name)) return;
    found.push({ name, line: path.node.loc?.start.line });
  };
  traverse(ast, {
    Identifier(path) {
      if (!path.isReferencedIdentifier()) return;
      const parent = path.parentPath;
      if (parent.isUnaryExpression({ operator: "typeof" })) return;
      check(path, path.node.name);
    },
    JSXOpeningElement(path) {
      let n = path.node.name;
      while (n.type === "JSXMemberExpression") n = n.object;
      if (n.type === "JSXIdentifier" && /^[A-Z]/.test(n.name)) check(path, n.name);
    },
  });
  return found;
}

// The scanner itself: the two production bugs are caught, the allowed forms are not.
assert.deepEqual(
  undeclaredReads(`function Dialog({ busy }) { const canSubmit = match && !busy; return canSubmit; }`).map((f) => f.name),
  ["match"]
);
assert.deepEqual(
  undeclaredReads(`function A() { const { t } = useLocale(); return fmt(1, locale); }
    import { useLocale } from "x"; import { fmt } from "y";`).map((f) => f.name),
  ["locale"]
);
assert.deepEqual(undeclaredReads(`const ok = typeof AudioWorkletNode !== "undefined" && typeof nope === "function";`), []);
assert.deepEqual(undeclaredReads(`const s = "x".match(/x/); const o = { match: 1 }; o.match; window.match;`), []);
assert.deepEqual(undeclaredReads(`const el = <Missing />;`).map((f) => f.name), ["Missing"]);
assert.deepEqual(undeclaredReads(`import Ok from "x"; const el = <Ok.Item><div /></Ok.Item>;`), []);

const problems = [];
for (const file of sourceFiles(join(root, "src"))) {
  let hits;
  try {
    hits = undeclaredReads(readFileSync(file, "utf8"));
  } catch (err) {
    problems.push(`${relative(root, file)}: could not parse (${err.message})`);
    continue;
  }
  for (const h of hits) problems.push(`${relative(root, file)}:${h.line} reads "${h.name}", which nothing declares`);
}
assert.equal(problems.length, 0, `undeclared identifiers (ReferenceError at run time):\n  ${problems.join("\n  ")}`);
console.log("noUndeclaredIdentifiers selftest OK");
