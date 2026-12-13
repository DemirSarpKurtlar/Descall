'use strict';

/**
 * Summary of a trace written by `run.cjs --trace=<dir>` (measuring tool, not a test).
 *
 *   node e2e/iosSmoothness/traceSummary.cjs <trace.json> [--dist=dist-e2e-smooth] [--min=30]
 *
 * Renderer main thread only. Prints every task of at least --min ms (default 30) with what
 * it spent its own time on: style recalcs (elements), layouts, script entry points mapped to
 * the source through the build's .map files (build with --sourcemap), timers, rAF callbacks,
 * events. Then totals for the whole window and, with --trace-inval traces, what invalidated
 * style (reason + selector part) and how often.
 */

const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const MIN = Number(args.min || 30);
const DIST = args.dist ? path.resolve(String(args.dist)) : null;

let SMC = null;
try { SMC = require(require.resolve('source-map-js', { paths: [path.join(__dirname, '../../node_modules'), __dirname] })).SourceMapConsumer; } catch { /* no mapping */ }
const maps = new Map();
function mapLoc(url, line, col) {
  if (!url) return '(native)';
  const file = url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '');
  if (!DIST || !SMC) return `${file}:${line}:${col}`;
  if (!maps.has(file)) {
    let c = null;
    try { c = new SMC(JSON.parse(fs.readFileSync(path.join(DIST, `${file}.map`), 'utf8'))); } catch { /* no map */ }
    maps.set(file, c);
  }
  const c = maps.get(file);
  if (!c) return `${file}:${line}:${col}`;
  const p = c.originalPositionFor({ line: Math.max(1, line), column: Math.max(0, col - 1) });
  if (!p || !p.source) return `${file}:${line}:${col}`;
  return `${p.source.replace(/^.*?\/src\//, 'src/').replace(/^.*node_modules\//, 'nm/')}:${p.line}${p.name ? ` ${p.name}` : ''}`;
}

function summarize(file) {
  const { traceEvents: evs } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const names = new Map();
  for (const e of evs) if (e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain') names.set(`${e.pid}:${e.tid}`, true);
  const byThread = new Map();
  for (const e of evs) { const k = `${e.pid}:${e.tid}`; if (names.has(k) && e.ph === 'X') { if (!byThread.has(k)) byThread.set(k, []); byThread.get(k).push(e); } }
  const main = [...byThread.values()].sort((a, b) => b.length - a.length)[0] || [];
  main.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  // Nesting -> self time.
  const stack = [];
  for (const e of main) {
    e.kids = 0; e.parent = null;
    while (stack.length && stack[stack.length - 1].ts + stack[stack.length - 1].dur <= e.ts) stack.pop();
    if (stack.length) { e.parent = stack[stack.length - 1]; e.parent.kids += e.dur; }
    stack.push(e);
  }
  const label = (e) => {
    const d = e.args?.data || e.args?.beginData || {};
    switch (e.name) {
      case 'UpdateLayoutTree': return `style recalc${e.args?.elementCount != null ? '' : ''}`;
      case 'Layout': return 'layout';
      case 'FunctionCall': return `js ${mapLoc(d.url, d.lineNumber, d.columnNumber)}${d.functionName ? ` (${d.functionName})` : ''}`;
      case 'TimerFire': return 'timer';
      case 'FireAnimationFrame': return 'rAF';
      case 'EventDispatch': return `event ${d.type}`;
      case 'v8.compile': case 'v8.compileModule': case 'CompileScript': case 'v8.parseOnBackground': return 'compile';
      case 'MajorGC': case 'MinorGC': case 'V8.GC_SCAVENGER': case 'BlinkGC.AtomicPhase': return 'gc';
      case 'Paint': case 'PaintImage': case 'UpdateLayer': case 'Layerize': case 'PrePaint': case 'Commit': return e.name;
      case 'ParseAuthorStyleSheet': return 'parse css';
      default: return null;
    }
  };
  const taskOf = (e) => { let p = e; while (p.parent) p = p.parent; return p; };
  const tasks = new Map();
  const totals = new Map();
  let recalcElements = 0; let recalcN = 0; const bigRecalcs = [];
  for (const e of main) {
    if (e.name === 'UpdateLayoutTree') {
      recalcN += 1; recalcElements += e.args?.elementCount || 0;
      if ((e.args?.elementCount || 0) > 1500) {
        const st = e.args?.beginData?.stackTrace || [];
        bigRecalcs.push({ ms: +(e.dur / 1000).toFixed(1), elements: e.args.elementCount, forcedBy: st.slice(0, 2).map((f) => mapLoc(f.url, f.lineNumber, f.columnNumber)).join(' < ') || 'frame' });
      }
    }
    const l = label(e);
    if (!l) continue;
    // Attribute to the nearest labelled ancestor-free self time: self = dur - kids.
    const self = (e.dur - e.kids) / 1000;
    let key = l;
    if (l === 'timer' || l === 'rAF' || l.startsWith('event')) {
      // The interesting part is the script entry under it.
      key = l;
    }
    totals.set(key, (totals.get(key) || 0) + self);
    const t = taskOf(e);
    if (t.dur / 1000 >= MIN) {
      if (!tasks.has(t)) tasks.set(t, new Map());
      const m = tasks.get(t);
      const k2 = e.name === 'UpdateLayoutTree' ? `style recalc` : key;
      const v = m.get(k2) || { ms: 0, n: 0, el: 0 }; v.ms += self; v.n += 1; v.el += e.args?.elementCount || 0; m.set(k2, v);
    }
  }
  const t0 = main.length ? main[0].ts : 0;
  console.log(`\n# ${path.basename(file)}: ${main.length} events, ${recalcN} style recalcs (${recalcElements} elements)`);
  for (const [t, m] of [...tasks.entries()].sort((a, b) => a[0].ts - b[0].ts)) {
    const parts = [...m.entries()].filter(([, v]) => v.ms >= 1).sort((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([k, v]) => `${k}${v.n > 1 ? ` x${v.n}` : ''}${v.el ? ` [${v.el} el]` : ''} ${v.ms.toFixed(1)}`);
    console.log(`task @${((t.ts - t0) / 1000).toFixed(0)}ms ${(t.dur / 1000).toFixed(1)}ms: ${parts.join(' | ')}`);
  }
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  console.log('totals (self ms):', top.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' | '));
  if (bigRecalcs.length) console.log('big recalcs:', bigRecalcs.slice(0, 12).map((r) => `${r.ms}ms/${r.elements}el by ${r.forcedBy}`).join(' ; '));
  // Invalidation tracking.
  const inv = new Map();
  for (const e of evs) {
    if (!/InvalidationTracking/.test(e.name)) continue;
    const d = e.args?.data || {};
    const k = `${e.name.replace('InvalidationTracking', '')} ${d.reason || ''} ${d.invalidationList ? JSON.stringify(d.invalidationList.map((x) => x.classes || x.id || x.attributes || x.tagNames || x.subtree).slice(0, 2)).slice(0, 80) : ''} ${d.changedClass || d.changedAttribute || d.changedPseudo || ''} ${d.selectors ? JSON.stringify(d.selectors).slice(0, 80) : ''} ${d.nodeName || ''}`.replace(/\s+/g, ' ').trim();
    inv.set(k, (inv.get(k) || 0) + 1);
  }
  if (inv.size) console.log('invalidations:\n  ' + [...inv.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v} x ${k}`).join('\n  '));
}

for (const f of files) summarize(f);
