/**
 * Run: node frontend/src/lib/capacitorPluginThenable.selftest.mjs
 *
 * A Capacitor native plugin (registerPlugin("X") or Capacitor.Plugins.X) is a Proxy that
 * answers EVERY property with a native method, `then` included. A promise resolved with it
 * adopts it as a thenable: it calls the native "then", which does not exist, so the bridge
 * rejects with `"X.then()" is not implemented on ios` and the promise never settles.
 * Production (iPhone app, 4.2.0, Nov 2026): 16 x `"DescallPasskey.then()" is not
 * implemented on ios`, passkeys showed as unsupported (fixed in lib/passkeys/index.js by
 * resolving `{ plugin }`; lib/storage.js had the same hang earlier).
 *
 * The rule: never `await` a plugin, never `return` it from an async function or a
 * `.then()` callback, never `resolve()` it. Box it: `{ plugin }`.
 *
 * Part 1 shows the hazard with a fake proxy. Part 2 tests the static scanner. Part 3 runs
 * the scanner over every source file under frontend/src, so a new loader that hands the
 * proxy to a promise fails here instead of in the App Store build.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, "..");

// ---- Part 1: the hazard, with the same shape as a Capacitor proxy -------------------------

function fakeProxy(name, log) {
  return new Proxy({}, {
    get(_, prop) {
      if (typeof prop === "symbol" || prop === "$$typeof") return undefined;
      return () => {
        log.push(String(prop));
        // @capacitor/core: an unknown method rejects through the bridge, the thenable
        // callbacks are never called.
        return Promise.reject(new Error(`"${name}.${String(prop)}()" is not implemented on ios`)).catch(() => {});
      };
    },
  });
}

async function settles(promise, ms = 50) {
  let timer;
  const r = await Promise.race([
    promise.then(() => "settled", () => "settled"),
    new Promise((res) => { timer = setTimeout(() => res("hung"), ms); }),
  ]);
  clearTimeout(timer);
  return r;
}

{
  const log = [];
  const proxy = fakeProxy("DescallPasskey", log);
  const bad = (async () => proxy)();
  assert.equal(await settles(bad), "hung", "an async function returning the proxy never settles");
  assert.ok(log.includes("then"), "the promise called the proxy's then()");

  const log2 = [];
  const proxy2 = fakeProxy("DescallPasskey", log2);
  const good = (async () => ({ plugin: proxy2 }))();
  assert.equal(await settles(good), "settled", "a boxed plugin settles");
  assert.ok(!log2.includes("then"), "the boxed proxy is never asked for then()");
}

// ---- Part 2: the static scanner -----------------------------------------------------------

/** Blank out comments, string / template / regex contents (lengths kept, newlines kept). */
function sanitize(src) {
  const out = src.split("");
  const blank = (a, b) => { for (let k = a; k < b; k += 1) if (out[k] !== "\n") out[k] = " "; };
  let i = 0;
  let prevSig = ""; // last significant char, to tell a regex from a division
  const regexAfter = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? src.length : e;
      blank(i, end);
      i = end;
      continue;
    }
    if (c === "/" && n === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e < 0 ? src.length : e + 2;
      blank(i, end);
      i = end;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") j += 1;
        else if (c !== "`" && src[j] === "\n") break;
        j += 1;
      }
      blank(i + 1, j);
      i = j + 1;
      prevSig = c;
      continue;
    }
    if (c === "/" && (regexAfter.has(prevSig) || /\breturn\s*$/.test(src.slice(Math.max(0, i - 8), i)))) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && src[j] !== "\n") {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "[") inClass = true;
        else if (src[j] === "]") inClass = false;
        else if (src[j] === "/" && !inClass) break;
        j += 1;
      }
      blank(i + 1, j);
      i = j + 1;
      prevSig = "/";
      continue;
    }
    if (!/\s/.test(c)) prevSig = /[\w$)\]]/.test(c) ? "x" : c;
    i += 1;
  }
  return out.join("");
}

function matchForward(s, i, open, close) {
  let depth = 0;
  for (let j = i; j < s.length; j += 1) {
    if (s[j] === open) depth += 1;
    else if (s[j] === close) { depth -= 1; if (depth === 0) return j; }
  }
  return -1;
}

function matchBack(s, i, open, close) {
  let depth = 0;
  for (let j = i; j >= 0; j -= 1) {
    if (s[j] === close) depth += 1;
    else if (s[j] === open) { depth -= 1; if (depth === 0) return j; }
  }
  return -1;
}

const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "function", "with", "return", "typeof", "await", "new", "else", "do", "try"]);

/** Every function body: { start, end, async, name }. */
function functionsOf(s) {
  const fns = [];
  const seen = new Set();
  const push = (bodyOpen, isAsync, name) => {
    if (bodyOpen < 0 || s[bodyOpen] !== "{" || seen.has(bodyOpen)) return;
    const end = matchForward(s, bodyOpen, "{", "}");
    if (end < 0) return;
    seen.add(bodyOpen);
    fns.push({ start: bodyOpen, end, async: isAsync, name });
  };
  // function declarations / expressions
  for (const m of s.matchAll(/(\basync\s+)?\bfunction\b\s*\*?\s*([\w$]*)\s*\(/g)) {
    const close = matchForward(s, m.index + m[0].length - 1, "(", ")");
    if (close < 0) continue;
    const brace = s.slice(close + 1).search(/\S/);
    push(close + 1 + brace, Boolean(m[1]), m[2] || null);
  }
  // arrows with a block body
  for (const m of s.matchAll(/=>\s*\{/g)) {
    const bodyOpen = m.index + m[0].length - 1;
    let k = m.index - 1;
    while (k >= 0 && /\s/.test(s[k])) k -= 1;
    let paramsStart = k;
    if (s[k] === ")") paramsStart = matchBack(s, k, "(", ")");
    else while (paramsStart > 0 && /[\w$]/.test(s[paramsStart - 1])) paramsStart -= 1;
    const before = s.slice(Math.max(0, paramsStart - 40), paramsStart);
    const isAsync = /\basync\s*$/.test(before);
    const named = before.match(/(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?$/) || before.match(/([\w$]+)\s*:\s*(?:async\s*)?$/);
    push(bodyOpen, isAsync, named ? named[1] : null);
  }
  // object / class methods: name(...) {
  for (const m of s.matchAll(/(\basync\s+)?(?:\b(?:get|set|static)\s+)?([\w$]+)\s*\(/g)) {
    if (KEYWORDS.has(m[2])) continue;
    const close = matchForward(s, m.index + m[0].length - 1, "(", ")");
    if (close < 0) continue;
    const rest = s.slice(close + 1);
    const brace = rest.search(/\S/);
    if (rest[brace] !== "{") continue;
    const prev = s.slice(0, m.index).trimEnd().slice(-1);
    if (prev && !"{,;}".includes(prev) && !/\n\s*$/.test(s.slice(0, m.index))) continue;
    push(close + 1 + brace, Boolean(m[1]), m[2]);
  }
  return fns;
}

function innermost(fns, pos) {
  let best = null;
  for (const f of fns) if (f.start < pos && f.end > pos && (!best || f.start > best.start)) best = f;
  return best;
}

const IDENT = "[A-Za-z_$][\\w$]*";
const NOT_MEMBER = "(?!\\s*(?:\\.|\\?\\.|\\[|\\())";

/** Remove call argument lists, object / array literals: what is left is the returned value. */
function valuePart(expr) {
  let s = expr;
  for (let guard = 0; guard < 100; guard += 1) {
    const before = s;
    s = s
      .replace(/([\w$)\]]\s*)\(([^()]+)\)/, "$1()") // call arguments
      .replace(/(^|[^\w$)\]\s]|\s)\(([^()]*[^()\s][^()]*)\)/, "$1 $2 ") // grouping parens
      .replace(/([\w$)\]]\s*)\[[^[\]]*\]/, "$1.m") // computed member access
      .replace(/\{[^{}]*\}|\[[^[\]]*\]/, "0"); // object / array literals
    if (s === before) break;
  }
  return s;
}

/**
 * Hazards in one file. `known` = { vars, getters } imported from other files.
 * Returns [{ line, kind, text }].
 */
export function findThenableHazards(src, known = { vars: new Set(), getters: new Set() }) {
  const s = sanitize(src);
  const fns = functionsOf(s);
  const vars = new Set(known.vars);
  const getters = new Set(known.getters);

  // Bindings that hold a plugin proxy.
  for (const m of s.matchAll(new RegExp(`(${IDENT})\\s*=\\s*(?:[\\w$.?]*\\.)?registerPlugin\\s*\\(`, "g"))) vars.add(m[1]);
  for (const m of s.matchAll(new RegExp(`(${IDENT})\\s*=\\s*[\\w$.?]*Plugins\\s*(?:\\?\\.|\\.)\\s*${IDENT}${NOT_MEMBER}`, "g"))) vars.add(m[1]);

  const direct = "(?:[\\w$.?]*\\.)?registerPlugin\\s*\\([^()]*\\)|[\\w$.?]*Plugins\\s*(?:\\?\\.|\\.)\\s*[\\w$]+";
  const proxyRe = () => {
    const names = [...vars].map((v) => `\\b${v.replace(/\$/g, "\\$")}\\b`);
    const calls = [...getters].map((g) => `\\b${g.replace(/\$/g, "\\$")}\\s*\\([^()]*\\)`);
    return new RegExp(`(?:${[direct, ...names, ...calls].join("|")})${NOT_MEMBER}`);
  };

  // Getter functions (sync or not) whose return value is the proxy; to a fixpoint.
  for (let round = 0; round < 4; round += 1) {
    const re = proxyRe();
    let grew = false;
    for (const m of s.matchAll(/\breturn\b([^;\n]*)/g)) {
      const fn = innermost(fns, m.index);
      if (!fn?.name || getters.has(fn.name)) continue;
      if (re.test(valuePart(m[1]))) { getters.add(fn.name); grew = true; }
    }
    if (!grew) break;
  }

  const re = proxyRe();
  const hazards = [];
  const lineOf = (i) => s.slice(0, i).split("\n").length;
  const add = (i, kind, text) => hazards.push({ line: lineOf(i), kind, text: src.slice(i, i + text.length).trim() });

  for (const m of s.matchAll(/\bawait\b\s*([^;\n]*)/g)) {
    // `await X` / `await getX()` itself, not `await X.method()`.
    if (new RegExp(`^\\s*(?:${re.source})`).test(m[1])) add(m.index, "await", m[0]);
  }
  for (const m of s.matchAll(/\breturn\b([^;\n]*)/g)) {
    const fn = innermost(fns, m.index);
    if (!fn?.async) continue;
    if (re.test(valuePart(m[1]))) add(m.index, "async return", m[0]);
  }
  for (const m of s.matchAll(/=>\s*(?!\{)([^,;\n]*)/g)) {
    // concise arrow body: hazardous when the arrow is async or a promise callback
    const body = m[1];
    if (!re.test(valuePart(body))) continue;
    const before = s.slice(Math.max(0, m.index - 120), m.index);
    const isAsync = /\basync\s*(?:\([^()]*\)|[\w$]+)\s*$/.test(before);
    const inThen = /\.(?:then|catch|finally)\s*\(\s*(?:\([^()]*\)|[\w$]+)\s*$/.test(before);
    if (isAsync || inThen) add(m.index, "promise callback", m[0]);
  }
  for (const m of s.matchAll(/\b(?:Promise\.)?resolve\s*\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)) {
    if (re.test(valuePart(m[1])) && new RegExp(`^\\s*(?:${re.source})\\s*$`).test(m[1])) add(m.index, "resolve", m[0]);
  }
  return hazards;
}

/** Names a file exports that are plugin proxies or proxy getters. */
function exportedPluginNames(src) {
  const s = sanitize(src);
  const vars = new Set();
  const getters = new Set();
  for (const m of s.matchAll(new RegExp(`export\\s+(?:const|let|var)\\s+(${IDENT})\\s*=\\s*(?:[\\w$.?]*\\.)?registerPlugin\\s*\\(`, "g"))) vars.add(m[1]);
  return { vars, getters };
}

// Scanner unit cases: each bad snippet must be flagged, each good one must not.
const BAD = [
  `const env = { loadPlugin: async () => { const { registerPlugin } = await import("@capacitor/core"); return registerPlugin("DescallPasskey"); } };`,
  `let plugin = null;\nfunction p() { if (!plugin) plugin = registerPlugin("X"); return plugin; }\nexport async function load() { return p(); }`,
  `const X = registerPlugin("X");\nasync function go() { const x = await X; return x.get(); }`,
  `import("@capacitor/core").then(({ registerPlugin }) => registerPlugin("Y"));`,
  `const Z = registerPlugin("Z");\nexport function box() { return new Promise((resolve) => resolve(Z)); }`,
  `async function f(win) { const plugin = win.Capacitor.Plugins.DescallDisplay; return plugin; }`,
  `async function f(win) { const plugin = win?.Capacitor?.Plugins?.DescallDisplay; return plugin || null; }`,
  `const A = registerPlugin("A");\nconst get = async () => A;`,
];
const GOOD = [
  `const env = { loadPlugin: async () => { const { registerPlugin } = await import("@capacitor/core"); return { plugin: registerPlugin("DescallPasskey") }; } };`,
  `import("@capacitor/core").then(({ registerPlugin }) => ({ plugin: registerPlugin("Y") }));`,
  `let plugin = null;\nfunction p() { if (!plugin) plugin = registerPlugin("X"); return plugin; }\nexport async function status() { return await p().status(); }`,
  `const X = registerPlugin("X");\nasync function go() { const r = await X.get({ key: "a" }); return r?.value; }`,
  `const X = registerPlugin("X");\nasync function go(args) { return await withTimeout(X[args.m](args)); }`,
  `async function f(plugin) { return readKeychain(plugin); }`,
  `let plugin = null;\nfunction store() { if (!plugin) plugin = registerPlugin("S"); return plugin; }\nexport function storeKitAvailable() { return Boolean(store()); }`,
  `function iosPlugin(win) { const plugin = win.Capacitor.Plugins?.DescallDisplay; return typeof plugin?.requestReview === "function" ? plugin : null; }`,
  `// return registerPlugin("X") in a comment\nasync function f() { return "registerPlugin('X')"; }`,
  `const X = registerPlugin("X");\nconst sub = X.addListener("change", (e) => e);\nasync function on() { return await X.addListener("a", () => {}); }`,
];
for (const code of BAD) assert.ok(findThenableHazards(code).length > 0, `scanner must flag:\n${code}`);
for (const code of GOOD) assert.deepEqual(findThenableHazards(code), [], `scanner must not flag:\n${code}`);

// ---- Part 3: every source file ----------------------------------------------------------

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(m?js|jsx)$/.test(e.name) && !/\.(selftest|test)\./.test(e.name)) out.push(p);
  }
  return out;
}

const files = walk(SRC).map((p) => ({ p, src: fs.readFileSync(p, "utf8") }));
const exported = { vars: new Set(), getters: new Set() };
for (const f of files) {
  if (!/registerPlugin|Plugins/.test(f.src)) continue;
  const e = exportedPluginNames(f.src);
  e.vars.forEach((v) => exported.vars.add(v));
  e.getters.forEach((g) => exported.getters.add(g));
}

let scanned = 0;
const problems = [];
for (const f of files) {
  const imported = { vars: new Set(), getters: new Set() };
  for (const v of exported.vars) if (new RegExp(`import\\s*\\{[^}]*\\b${v}\\b[^}]*\\}\\s*from`).test(f.src)) imported.vars.add(v);
  if (!/registerPlugin|Plugins/.test(f.src) && imported.vars.size === 0) continue;
  scanned += 1;
  for (const h of findThenableHazards(f.src, imported)) problems.push(`${path.relative(SRC, f.p)}:${h.line} (${h.kind}) ${h.text}`);
}
assert.ok(scanned >= 15, `scanned the plugin modules (${scanned})`);
assert.ok(exported.vars.has("callKitPlugin"), "exported proxies are followed into importing files");
assert.deepEqual(problems, [], `a Capacitor plugin proxy reaches a promise (box it as { plugin }):\n${problems.join("\n")}`);

console.log(`capacitorPluginThenable.selftest: ok (${scanned} files)`);
