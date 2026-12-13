'use strict';

/**
 * Text / icon contrast on every theme (Dec 2026, owner: "every text must be visible on all of
 * them"). Used by e2e/deskNav/run.cjs scene `contrast` (Tauri emulation of the desktop app,
 * glass-desktop + the left navigation).
 *
 * For each surface (home column + start page, a DM chat, a server channel + member list, the
 * friends page, settings pages, the server context menu) the page is opened once, then every
 * theme of the catalog is switched in place (data-theme + theme-light exactly as
 * lib/themeDocument.js does) and measured:
 *   1. collect every visible text element (an element with its own non-empty text node),
 *      input placeholders, icons (svg) and presence dots inside the app;
 *   2. screenshot, then hide the text / icons (color transparent, visibility hidden) and take a
 *      second screenshot: the "background" actually painted behind each element;
 *   3. composite the element's colour (alpha x opacity chain) over the background pixels in
 *      its box and compute the WCAG ratio; the 15th percentile of the box is the score (so a
 *      bright spot of the aurora behind a word counts, a single stray pixel does not).
 * Targets: text 4.5:1, large text (>= 24px, or >= 18.66px bold) 3:1, icons and dots 3:1.
 * Disabled controls, elements covered by an overlay, decorative text inside images and text
 * drawn with background-clip are skipped.
 */

const fs = require('fs');
const path = require('path');

const TARGET = { text: 4.5, large: 3, icon: 3, dot: 3 };

/** Every theme the desktop glass knows: the generated palette + the shop scene themes. */
function themeList(fe) {
  const read = (p) => { try { return fs.readFileSync(path.join(fe, p), 'utf8'); } catch { return ''; } };
  const ids = new Set(['dark']);
  for (const src of [read('src/styles/glass-desktop/palette.css'), read('src/styles/glass-desktop/themes.css'), read('src/styles/shop2-c3.css')]) {
    for (const m of src.matchAll(/html\.glass-desktop\[data-theme="([\w-]+)"\]/g)) ids.add(m[1]);
  }
  return [...ids];
}

/** In-page: apply a theme the way the app does, and keep it (the app re-applies its own). */
function applyThemeInPage(id) {
  const el = document.documentElement;
  window.__ctrTheme = id;
  const set = () => {
    const want = window.__ctrTheme;
    if (el.getAttribute('data-theme') !== want) el.setAttribute('data-theme', want);
    const light = String(getComputedStyle(el).colorScheme || '').trim().split(/\s+/)[0] === 'light' || want === 'light';
    if (el.classList.contains('theme-light') !== light) el.classList.toggle('theme-light', light);
    if (el.getAttribute('data-palette') !== (light ? 'light' : 'dark')) el.setAttribute('data-palette', light ? 'light' : 'dark');
  };
  if (!window.__ctrObs) {
    window.__ctrObs = new MutationObserver(set);
    window.__ctrObs.observe(el, { attributes: true, attributeFilter: ['data-theme', 'class', 'data-palette'] });
  }
  set();
  return { theme: el.getAttribute('data-theme'), light: el.classList.contains('theme-light') };
}

/** In-page: collect the items to measure; marks them with data-ctr="<n>". */
function collectInPage(scope) {
  for (const el of document.querySelectorAll('[data-ctr]')) el.removeAttribute('data-ctr');
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const opacityChain = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity || 1); return o; };
  // Mostly cut off by a scrolling / clipping ancestor (the last rows of a list at the
  // bottom edge of a card): the box would sample whatever lies outside the clip.
  // Returns the part of the box left inside every clipping ancestor (the box that is sampled),
  // or null when less than 85 % of it is left.
  const clipBox = (el, r) => {
    let x0 = r.left; let y0 = r.top; let x1 = r.right; let y1 = r.bottom;
    for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const q = e.getBoundingClientRect();
      x0 = Math.max(x0, q.left); y0 = Math.max(y0, q.top); x1 = Math.min(x1, q.right); y1 = Math.min(y1, q.bottom);
      if (x1 <= x0 || y1 <= y0) return null;
    }
    if ((x1 - x0) * (y1 - y0) < 0.85 * r.width * r.height) return null;
    return { left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 };
  };
  const visibleBox = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return null;
    return clipBox(el, r);
  };
  // Every probe point (left, centre, right) must reach the element: text half under a menu
  // or a popover is not measured against the wrong surface.
  const onTop = (el, r) => {
    const y = r.top + r.height / 2;
    const pts = [[r.left + Math.min(6, r.width / 3), y], [r.left + r.width / 2, y], [r.right - Math.min(6, r.width / 3), y]];
    return pts.every(([x, y]) => {
      const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, x)), Math.min(innerHeight - 1, Math.max(0, y)));
      return hit && (hit === el || el.contains(hit) || hit.contains(el));
    });
  };
  const skip = (el) => el.closest('[disabled], [aria-disabled="true"], .is-disabled, .boot-splash, #boot-splash, img, video, canvas, [data-ctr-skip]');
  const describe = (el) => {
    const parts = [];
    for (let e = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) {
      const cls = [...e.classList].filter((c) => !/^(is-|has-)/.test(c)).slice(0, 2).join('.');
      parts.unshift(`${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`);
    }
    return parts.join(' > ');
  };
  const roots = scope.roots.flatMap((s) => [...document.querySelectorAll(s)]);
  const items = [];
  const seen = new Set();
  const add = (el, kind, color, r, text) => {
    if (seen.has(el) || items.length >= 400) return;
    seen.add(el);
    const c = rgba(color);
    // Fully transparent (or still fading in: a menu's entry animation) is not visible text.
    if (c[3] === 0 || c[3] * opacityChain(el) < 0.05) return;
    const n = items.length;
    el.setAttribute('data-ctr', String(n));
    items.push({ n, kind, rgb: c.slice(0, 3), alpha: c[3] * opacityChain(el), box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], what: describe(el), text: text.slice(0, 40) });
  };
  for (const root of roots) {
    for (const el of root.querySelectorAll('*')) {
      if (skip(el)) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === 'svg') {
        if (el.parentElement && el.parentElement.closest('svg')) continue;
        const r = visibleBox(el);
        if (!r || r.width > 48 || r.height > 48 || r.width < 8) continue;
        if (el.closest('.dms-flame, .cosmetic-avatar-effect, .chat-media, .dnav-coin, .avatar, [class*="avatar"]')) continue;
        if (!onTop(el, r)) continue;
        // The paint is on the shapes (the <svg> root's computed fill is black by default even
        // when its paths only stroke currentColor): first visible stroke / fill of a shape.
        const shapes = el.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse, use, text');
        let paint = null;
        for (const sh of (shapes.length ? shapes : [el])) {
          const cs = getComputedStyle(sh);
          const ok = (p) => p && p !== 'none' && !/url\(/.test(p) && rgba(p)[3] > 0;
          if (ok(cs.stroke) && parseFloat(cs.strokeWidth) > 0) { paint = cs.stroke; break; }
          if (ok(cs.fill) && (shapes.length || el.getAttribute('fill'))) { paint = cs.fill; break; }
        }
        add(el, 'icon', paint || getComputedStyle(el).color, r, el.getAttribute('aria-label') || '');
        continue;
      }
      if (/^(input|textarea)$/.test(tag)) {
        if (el.value || !el.placeholder || el.type === 'hidden') continue;
        const r = visibleBox(el);
        if (!r || !onTop(el, r)) continue;
        // Only where the placeholder is drawn: a composer's box also runs under its own
        // buttons (emoji, mic, send), which are not the placeholder's background.
        const cs = getComputedStyle(el);
        cx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const tw = cx.measureText(el.placeholder).width;
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
        const left = r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
        const top = el.tagName === 'TEXTAREA' ? r.top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth) : r.top + (r.height - lh) / 2;
        const pr = { left, top, right: Math.min(r.right, left + tw), bottom: Math.min(r.bottom, top + lh) };
        add(el, 'text', getComputedStyle(el, '::placeholder').color, pr, el.placeholder);
        continue;
      }
      if (scope.dots && el.matches(scope.dots)) {
        const r = visibleBox(el);
        if (!r || !onTop(el, r)) continue;
        const cs = getComputedStyle(el);
        add(el, 'dot', cs.backgroundColor, r, 'dot');
        // A dot sits on its own ring (box-shadow): it must stand out from the ring.
        const ring = /(rgba?\([^)]*\)|#[0-9a-f]{3,8})/i.exec(cs.boxShadow || '');
        const last = items[items.length - 1];
        if (last && last.kind === 'dot' && ring) { const rc = rgba(ring[1]); if (rc[3] >= 0.9) last.ring = rc.slice(0, 3); }
        continue;
      }
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
      if (!own) continue;
      const r = visibleBox(el);
      if (!r || !onTop(el, r)) continue;
      const cs = getComputedStyle(el);
      if (/text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '') || (cs.webkitTextFillColor && rgba(cs.webkitTextFillColor)[3] === 0)) continue;
      const size = parseFloat(cs.fontSize) || 14;
      const bold = Number(cs.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      // The real glyph box: the text nodes' own rectangles (not the whole block).
      const range = document.createRange();
      let tr = null;
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !node.textContent.trim()) continue;
        range.selectNodeContents(node);
        const b = range.getBoundingClientRect();
        if (b.width < 2) continue;
        tr = tr ? { left: Math.min(tr.left, b.left), top: Math.min(tr.top, b.top), right: Math.max(tr.right, b.right), bottom: Math.max(tr.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }
      const box = tr && tr.right > tr.left ? { left: Math.max(r.left, tr.left), top: Math.max(r.top, tr.top), right: Math.min(r.right, tr.right), bottom: Math.min(r.bottom, tr.bottom) } : r;
      if (box.right - box.left < 3 || box.bottom - box.top < 3) continue;
      add(el, large ? 'large' : 'text', cs.webkitTextFillColor && rgba(cs.webkitTextFillColor)[3] > 0 ? cs.webkitTextFillColor : cs.color, box, own);
    }
  }
  return items;
}

/** In-page: hide (true) / show (false) the marked items for the background shot. */
function hideInPage(on) {
  let st = document.getElementById('__ctr-style');
  if (!st) { st = document.createElement('style'); st.id = '__ctr-style'; document.head.appendChild(st); }
  const k = ':root body [data-ctr][data-ctr][data-ctr][data-ctr][data-ctr][data-ctr][data-ctr][data-ctr]';
  st.textContent = on ? `${k}, ${k} * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }
${k}:is(svg), ${k} svg { visibility: hidden !important; }
${k}::placeholder { color: transparent !important; }
*, *::before, *::after { transition: none !important; animation-play-state: paused !important; caret-color: transparent !important; }` : `*, *::before, *::after { transition: none !important; animation-play-state: paused !important; caret-color: transparent !important; }`;
}

// ---- math -------------------------------------------------------------------------------------
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Ratio of one item against the background screenshot `bg` ({width, height, data}). */
function scoreItem(item, bg) {
  if (item.ring) return { ratio: Math.round(ratio(item.rgb, item.ring) * 100) / 100, bg: item.ring };
  const [l, t, r, b] = item.box;
  const x0 = Math.max(0, l); const y0 = Math.max(0, t); const x1 = Math.min(bg.width - 1, r - 1); const y1 = Math.min(bg.height - 1, b - 1);
  if (x1 < x0 || y1 < y0) return null;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 12)); const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
  const vals = [];
  for (let y = y0; y <= y1; y += stepY) {
    for (let x = x0; x <= x1; x += stepX) {
      const i = (y * bg.width + x) * 4;
      const px = [bg.data[i], bg.data[i + 1], bg.data[i + 2]];
      const a = Math.min(1, item.alpha);
      const fg = item.rgb.map((v, k) => v * a + px[k] * (1 - a));
      vals.push({ r: ratio(fg, px), px });
    }
  }
  if (!vals.length) return null;
  vals.sort((p, q) => p.r - q.r);
  const pick = vals[Math.floor(vals.length * 0.15)];
  return { ratio: Math.round(pick.r * 100) / 100, bg: pick.px };
}

/**
 * Runs the contrast pass. `ctx` = { page, sleep, go, log, readPngBuffer, writePng, out, themes,
 * steps } where steps = [{ id, open: async (page) => void, roots: [selectors], dots }].
 * Returns { perTheme: { theme: { fails, worst, measured } }, failures: [] }.
 */
async function runContrast(ctx) {
  const { page, sleep, log, readPngBuffer, themes, steps } = ctx;
  const perTheme = {};
  const failures = [];
  const thumbs = {};
  for (const step of steps) {
    try { await step.open(page); } catch (err) { log(`contrast: step ${step.id} could not open (${String(err.message || err).split('\n')[0]})`); continue; }
    await sleep(600);
    // Steady-state colours only: a theme switch must not be sampled half way through a
    // background-color / color transition.
    await page.evaluate(() => {
      if (document.getElementById('ctr-still')) return;
      const st = document.createElement('style');
      st.id = 'ctr-still';
      st.textContent = '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; }';
      document.head.appendChild(st);
    });
    for (const theme of themes) {
      await page.evaluate(applyThemeInPage, theme);
      await page.evaluate(hideInPage, false);
      await sleep(260);
      const items = await page.evaluate(collectInPage, { roots: step.roots, dots: step.dots || null });
      const shot = await page.screenshot({ type: 'png' });
      if (ctx.shotsDir) { fs.mkdirSync(ctx.shotsDir, { recursive: true }); fs.writeFileSync(path.join(ctx.shotsDir, `${step.id}-${theme}.png`), shot); }
      if (step.thumb) thumbs[theme] = shot;
      await page.evaluate(hideInPage, true);
      await sleep(60);
      const bgShot = readPngBuffer(await page.screenshot({ type: 'png' }));
      await page.evaluate(hideInPage, false);
      const t = perTheme[theme] || (perTheme[theme] = { measured: 0, fails: 0, worst: null, worstByKind: {} });
      for (const it of items) {
        const s = scoreItem(it, bgShot);
        if (!s) continue;
        t.measured += 1;
        const target = TARGET[it.kind];
        const rec = { step: step.id, kind: it.kind, ratio: s.ratio, target, what: it.what, text: it.text, box: it.box, color: `rgba(${it.rgb.join(',')},${Math.round(it.alpha * 100) / 100})`, bg: `rgb(${s.bg.join(',')})` };
        const margin = s.ratio / target;
        if (!t.worst || margin < t.worst.ratio / t.worst.target) t.worst = rec;
        if (!t.worstByKind[it.kind] || s.ratio < t.worstByKind[it.kind].ratio) t.worstByKind[it.kind] = rec;
        if (s.ratio < target) { t.fails += 1; failures.push({ theme, ...rec }); }
      }
    }
    log(`contrast: step ${step.id} measured on ${themes.length} themes`);
  }
  return { perTheme, failures, thumbs };
}

/** Contact sheet: one thumbnail per theme (the `thumb` step), name and worst ratio under it. */
async function contactSheet(page, thumbs, perTheme, file) {
  const entries = Object.entries(thumbs).map(([id, buf]) => ({ id, src: `data:image/png;base64,${buf.toString('base64')}`, w: perTheme[id] && perTheme[id].worst, fails: perTheme[id] ? perTheme[id].fails : 0 }));
  const cols = 6;
  const html = `<!doctype html><html><body style="margin:0;background:#101014;font:12px/1.35 system-ui,sans-serif;color:#eee">
<div style="display:grid;grid-template-columns:repeat(${cols},360px);gap:10px;padding:10px">
${entries.map((e) => `<div style="background:#1b1b22;border-radius:8px;overflow:hidden;outline:2px solid ${e.fails ? '#e5484d' : '#2f9e5c'}"><img src="${e.src}" style="width:360px;height:225px;display:block"><div style="padding:6px 8px"><b>${e.id}</b> · ${e.fails ? `${e.fails} below target` : 'all pass'}${e.w ? `<br>worst ${e.w.ratio}:1 (${e.w.kind}, target ${e.w.target}) ${String(e.w.text || '').replace(/</g, '&lt;')}` : ''}</div></div>`).join('\n')}
</div></body></html>`;
  const rows = Math.ceil(entries.length / cols);
  await page.setViewportSize({ width: cols * 370 + 10, height: Math.max(200, rows * 290 + 20) });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: file, fullPage: true, type: 'png' });
}

module.exports = { TARGET, themeList, runContrast, contactSheet, scoreItem, ratio };
