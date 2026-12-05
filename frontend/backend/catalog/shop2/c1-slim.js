"use strict";
// Market 2.0 C1: a small, dependency-free size pass for generated set art (the sets added after
// the first 16). Same idea as an SVG optimiser, limited to what our generators write:
//  1. runs of sibling shapes that repeat the same inheritable style get one <g> carrying it;
//  2. sibling paths with the same attributes are merged into one path;
//  3. path data is rewritten with rounded coordinates, relative commands where shorter, implicit
//     command letters and no redundant separators; plain numeric attributes are rounded too.
// The output draws the same picture: inherited style is exact, merged paths keep paint order, and
// coordinates move by at most half a step of the chosen precision (0.05 px on a 200 px frame).

const INHERIT = new Set([
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-opacity", "fill-opacity",
  "stroke-dasharray", "stroke-miterlimit", "fill-rule", "shape-rendering", "vector-effect",
]);
const SHAPE = /^<(path|circle|ellipse|rect|use|line|polygon|polyline)\b([^>]*?)\/>$/;
const ATTR = /\s([\w:-]+)='([^']*)'/g;

const parseAttrs = (s) => {
  const out = [];
  for (const m of s.matchAll(ATTR)) out.push([m[1], m[2]]);
  return out;
};
const attrStr = (list) => list.map(([k, v]) => ` ${k}='${v}'`).join("");

/** Number to the shortest string at `prec` decimals (".5", "-.5", "3"). */
function num(n, prec) {
  const p = 10 ** prec;
  let v = Math.round(n * p) / p;
  if (Object.is(v, -0)) v = 0;
  let s = String(v);
  if (s.includes("e")) s = v.toFixed(prec);
  return s.replace(/^0\./, ".").replace(/^-0\./, "-.");
}

/** Join numbers with the fewest separators. */
function joinNums(list) {
  let out = "";
  for (const s of list) {
    if (!out) { out = s; continue; }
    const prevHasDot = /\.\d*$/.test(out) && !/[eE]/.test(out.slice(-4));
    if (s[0] === "-" || (s[0] === "." && prevHasDot)) out += s;
    else out += " " + s;
  }
  return out;
}

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Parse path data into absolute segments [{c, v:[...]}] (c uppercase). */
function parsePath(d) {
  const toks = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const segs = [];
  let i = 0, cmd = null, x = 0, y = 0, sx = 0, sy = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (/[a-zA-Z]/.test(t)) { cmd = t; i++; if (/[zZ]/.test(cmd)) { segs.push({ c: "Z", v: [] }); x = sx; y = sy; } continue; }
    if (!cmd) return null;
    const up = cmd.toUpperCase(), rel = cmd !== up, n = ARGS[up];
    if (!n) return null;
    const v = toks.slice(i, i + n).map(Number);
    if (v.length < n || v.some((q) => !Number.isFinite(q))) return null;
    i += n;
    if (up === "H") { const nx = rel ? x + v[0] : v[0]; segs.push({ c: "L", v: [nx, y] }); x = nx; }
    else if (up === "V") { const ny = rel ? y + v[0] : v[0]; segs.push({ c: "L", v: [x, ny] }); y = ny; }
    else if (up === "A") {
      const nx = rel ? x + v[5] : v[5], ny = rel ? y + v[6] : v[6];
      segs.push({ c: "A", v: [v[0], v[1], v[2], v[3], v[4], nx, ny] }); x = nx; y = ny;
    } else {
      const abs = v.map((q, k) => (rel ? q + (k % 2 ? y : x) : q));
      segs.push({ c: up, v: abs });
      x = abs[n - 2]; y = abs[n - 1];
      if (up === "M") { sx = x; sy = y; cmd = rel ? "l" : "L"; }
    }
  }
  return segs;
}

/** Rewrite path data: rounded, relative where shorter, implicit repeats. */
function slimPath(d, prec) {
  const segs = parsePath(d);
  if (!segs) return d;
  const p = 10 ** prec, R = (q) => Math.round(q * p) / p;
  let out = "", prevLetter = "", x = 0, y = 0, sx = 0, sy = 0;
  const emit = (letter, nums) => {
    const body = joinNums(nums);
    if (letter === prevLetter && letter !== "M" && letter !== "m" && letter !== "z") {
      out += (body[0] === "-" || (body[0] === "." && /\.\d*$/.test(out)) ? "" : " ") + body;
    } else out += letter + body;
    prevLetter = letter === "M" ? "L" : letter === "m" ? "l" : letter;
  };
  for (const s of segs) {
    if (s.c === "Z") { if (prevLetter !== "z") { out += "z"; prevLetter = "z"; } x = sx; y = sy; continue; }
    const v = s.c === "A" ? [R(s.v[0]), R(s.v[1]), R(s.v[2]), s.v[3] ? 1 : 0, s.v[4] ? 1 : 0, R(s.v[5]), R(s.v[6])] : s.v.map(R);
    const n = v.length, ex = v[n - 2], ey = v[n - 1];
    let opts;
    if (s.c === "L") {
      const dx = R(ex - x), dy = R(ey - y);
      opts = dy === 0 ? [["H", [num(ex, prec)]], ["h", [num(dx, prec)]]]
        : dx === 0 ? [["V", [num(ey, prec)]], ["v", [num(dy, prec)]]]
          : [["L", [num(ex, prec), num(ey, prec)]], ["l", [num(dx, prec), num(dy, prec)]]];
    } else if (s.c === "A") {
      const head = v.slice(0, 5).map((q, k) => (k >= 3 ? String(q) : num(q, prec)));
      // a full circle is written as an arc to a point a hair away: never round that to zero
      const tiny = R(ex - x) === 0 && R(ey - y) === 0 && (s.v[5] !== x || s.v[6] !== y);
      if (tiny) { opts = [["a", [...head, num(s.v[5] - x, 3), num(s.v[6] - y, 3)]]]; }
      else opts = [["A", [...head, num(ex, prec), num(ey, prec)]], ["a", [...head, num(R(ex - x), prec), num(R(ey - y), prec)]]];
    } else {
      const abs = v.map((q) => num(q, prec));
      const rel = v.map((q, k) => num(R(q - (k % 2 ? y : x)), prec));
      const letter = s.c;
      opts = [[letter, abs], [letter.toLowerCase(), rel]];
      if (letter === "M" && !out) opts = [["M", abs]];
    }
    // pick the shorter spelling (counting whether the letter can be omitted)
    let best = null, bestLen = Infinity;
    for (const [letter, nums] of opts) {
      const len = joinNums(nums).length + (letter === prevLetter && letter !== "M" && letter !== "m" ? 0 : 1);
      if (len < bestLen) { best = [letter, nums]; bestLen = len; }
    }
    emit(best[0], best[1]);
    x = ex; y = ey;
    if (s.c === "M") { sx = x; sy = y; }
  }
  return out;
}

const NUM_ATTR = new Set(["cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "stroke-width"]);

function slimTransform(t, prec) {
  return t.replace(/(translate|rotate|scale|matrix|skewX|skewY)\(([^)]*)\)/g, (m, fn, args) => {
    const pr = fn === "scale" || fn === "matrix" ? Math.max(prec, 2) : prec;
    const nums = args.trim().split(/[\s,]+/).map((q) => num(+q, pr));
    return `${fn}(${nums.join(" ")})`;
  });
}

function slimAttrs(list, prec, tag) {
  return list.map(([k, v]) => {
    if (k === "d" && tag === "path") return [k, slimPath(v, prec)];
    if (k === "points") return [k, joinNums(v.trim().split(/[\s,]+/).map((q) => num(+q, prec)))];
    if (k === "transform" || (k === "values" && /translate|rotate/.test(v))) return [k, slimTransform(v, prec)];
    if (NUM_ATTR.has(k) && /^-?[\d.]+$/.test(v)) {
      // small values can be gradient fractions (objectBoundingBox): leave them exact
      if (Math.abs(+v) < 4 && tag !== "path" && tag !== "circle" && tag !== "ellipse" && tag !== "rect" && tag !== "line" && tag !== "use") return [k, v];
      if (k === "stroke-width" || k === "r" || k === "rx" || k === "ry") return [k, num(+v, Math.max(prec, 1))];
      return [k, num(+v, prec)];
    }
    if (/^-?0?\.\d+$|^-?\d+\.\d+$/.test(v) && /opacity$/.test(k)) return [k, num(+v, 2)];
    return [k, v];
  });
}

/** Tokenize into tags and text (our generators write no text nodes but keep them anyway). */
const tokens = (svg) => svg.match(/<[^>]+>|[^<]+/g) || [];

/** Pass 1: hoist shared inheritable attributes of sibling runs into a <g>, merge same-style paths. */
function restructure(svg) {
  const toks = tokens(svg);
  const out = [];
  let run = [];
  const commonOf = (group) => {
    const first = new Map(group[0].attrs);
    return [...first].filter(([k, v]) => INHERIT.has(k) && group.every((r) => r.attrs.some(([k2, v2]) => k2 === k && v2 === v)));
  };
  const saving = (group, common) => common.reduce((a, [k, v]) => a + (k.length + v.length + 4) * (group.length - 1), 0) - 7;
  const flush = () => {
    // split the run into groups greedily: a shape joins the open group while that does not lower
    // the bytes the group's shared style saves
    const groups = [];
    let cur = [];
    for (const r of run) {
      if (!cur.length) { cur = [r]; continue; }
      const next = [...cur, r];
      if (saving(next, commonOf(next)) >= saving(cur, commonOf(cur))) cur = next;
      else { groups.push(cur); cur = [r]; }
    }
    if (cur.length) groups.push(cur);
    for (const g of groups) emit(g);
    run = [];
  };
  const emit = (run) => {
    if (run.length < 2) { out.push(...run.map((r) => r.raw)); return; }
    const common = commonOf(run);
    const save = saving(run, common);
    // a path may join its neighbour only when its own paint is explicit, flat and opaque: a url()
    // paint follows the bounding box, and overlapping translucent paint would blend differently
    const mergeable = (attrs) => {
      const m = new Map(attrs);
      if (!m.has("fill")) return false;
      if ([...m.values()].some((v) => v.includes("url("))) return false;
      return !["opacity", "fill-opacity", "stroke-opacity", "filter", "mask", "clip-path"].some((k) => m.has(k));
    };
    let items = run.map((r) => ({ tag: r.tag, ok: mergeable(r.attrs), attrs: save > 0 ? r.attrs.filter(([k]) => !common.some(([c]) => c === k)) : r.attrs }));
    // merge consecutive paths whose remaining attributes are identical
    const merged = [];
    for (const it of items) {
      const prev = merged[merged.length - 1];
      if (prev && prev.tag === "path" && it.tag === "path" && prev.ok && it.ok) {
        const a = prev.attrs.filter(([k]) => k !== "d"), b = it.attrs.filter(([k]) => k !== "d");
        if (a.length === b.length && a.every(([k, v], i) => b[i][0] === k && b[i][1] === v) && !a.some(([k]) => k === "transform")) {
          const d = prev.attrs.find(([k]) => k === "d")[1] + it.attrs.find(([k]) => k === "d")[1];
          prev.attrs = prev.attrs.map(([k, v]) => (k === "d" ? [k, d] : [k, v]));
          continue;
        }
      }
      merged.push({ tag: it.tag, ok: it.ok, attrs: it.attrs.slice() });
    }
    items = merged;
    const body = items.map((it) => `<${it.tag}${attrStr(it.attrs)}/>`).join("");
    out.push(save > 0 && common.length ? `<g${attrStr(common)}>${body}</g>` : body);
  };
  let clip = 0;
  for (const t of toks) {
    if (/^<clipPath\b/.test(t)) clip++;
    if (/^<\/clipPath>/.test(t)) clip--;
    const m = clip ? null : t.match(SHAPE);
    if (m) {
      const attrs = parseAttrs(m[2]);
      // referenced (id) shapes and shapes with their own filter / clip stay alone
      if (!attrs.some(([k]) => k === "id")) { run.push({ raw: t, tag: m[1], attrs }); continue; }
    }
    flush();
    out.push(t);
  }
  flush();
  return out.join("");
}

/** Pass 2: numbers. */
function renumber(svg, prec) {
  return svg.replace(/<(\w+)([^>]*?)(\/?)>/g, (m, tag, attrs, close) => {
    if (!attrs.includes("=")) return m;
    return `<${tag}${attrStr(slimAttrs(parseAttrs(attrs), prec, tag))}${close}>`;
  });
}

/** Full pass. prec = decimals kept in coordinates (1 for 200 px frames, 0 for banners). */
function slimSvg(svg, prec = 1) {
  let s = svg;
  for (let i = 0; i < 2; i++) s = restructure(s);
  return renumber(s, prec);
}

module.exports = { slimSvg, slimPath, parsePath, num };
