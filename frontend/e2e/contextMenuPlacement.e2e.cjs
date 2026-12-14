'use strict';

/**
 * Right-click menus open at the pointer and stay inside the window (owner, 29 Nov 2026:
 * "sağ tık menüleri farenin bastığı yerde açılsın, ekranın üstünde/altında kesilmesin";
 * example: the server member list). Real built app against the local mock backend
 * (perf/mockBackend.cjs); every other URL is aborted. Synthetic data only.
 *
 * Two window sizes (1440x900 and 900x600; the docked member list is hidden at <= 1024 px
 * wide, so the small-window member check runs at 1100x600). For each target kind the test right-clicks
 * the visible item point closest to each window corner and to the centre, then checks
 * the menu that appeared:
 *   - fully inside the viewport (8 px margin, a little slack for subpixels)
 *   - its top-left is at the click; flipped to the click's left / above it when it
 *     would not fit; clamped only when neither side fits
 * Targets: a chat message, a DM row, a server channel row, a server member row,
 * a member in a voice channel (sidebar), a server list row (Dec 2026: item set, icons,
 * hover submenus beside the menu and inside the window, arrow keys / Right / Left / Escape). Keyboard: Shift+F10 on a focused DM row and
 * member row anchors the menu to the row.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5363 VITE_SOCKET_URL=http://127.0.0.1:5363 npx vite build --outDir dist-e2e
 *   DESCALL_E2E_PORT=5363 node e2e/contextMenuPlacement.e2e.cjs [--dist=dist-e2e] [--out=/tmp/ctxmenu-e2e]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-ctxmenu-e2e');
const PORT = Number(args.port || process.env.DESCALL_E2E_PORT || 5363);
const MARGIN = 8;
const SLACK = 2.5;

const SERVER = mock.SERVERS[1];
const TEXT_CH = SERVER.channels.find((c) => c.type === 'text');
const VOICE_CHS = SERVER.channels.filter((c) => c.type === 'voice');
const MEMBERS = [mock.ME, ...mock.FRIENDS.slice(0, 39)].map((u, i) => ({
  userId: u.id, username: u.username, displayName: u.displayName, nickname: null, avatarUrl: null,
  roleIds: [], isOwner: i === 0, joinedAt: '2025-03-01T10:00:00.000Z',
}));
const voiceMember = (u) => ({ ...mock.sender(u), muted: false, deafened: false });
const VOICE_STATES = VOICE_CHS.map((c, i) => ({
  channelId: c.id,
  members: mock.FRIENDS.slice(1 + i * 6, 7 + i * 6).map(voiceMember),
  memberCount: 6,
}));

function extraApi(p) {
  if (p === `/api/servers/${SERVER.id}/members`) return { members: MEMBERS };
  if (p === `/api/servers/${SERVER.id}/roles`) return { roles: SERVER.roles };
  return undefined;
}
function onSocket(socket) {
  const send = () => socket.emit('server:voice:states', { serverId: SERVER.id, states: VOICE_STATES });
  socket.on('server:subscribe', ({ serverId } = {}) => { if (serverId === SERVER.id) setTimeout(send, 50); });
  setTimeout(send, 300);
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi, onSocket });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const stats = { checked: 0 };

  const newPage = async (viewport) => {
    const ctx = await browser.newContext({ viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(base)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall.serverMembersPanel.v1', '1');
    }, [base, mock.ME]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page };
  };
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 12000 }).catch(() => {});

  /** Visible menus right now: [role=menu] (plus the member-list menu class). */
  const menusNow = (page) => page.evaluate(() => {
    const out = [];
    document.querySelectorAll('[role="menu"], .server-member-menu, .server-voice-member-menu, .server-channel-menu.is-ported, .gd-row-menu, .server-dropdown').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 4 || r.height < 4 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) return;
      if (out.some((o) => o.node === el)) return;
      // A menu inside another counted menu (role=menu on a sub-list) is the same menu.
      if (el.parentElement?.closest('[role="menu"], .server-member-menu, .server-voice-member-menu')) return;
      el.dataset.ctxProbe = el.dataset.ctxProbe || `m${Date.now()}${i}`;
      out.push({ node: el, id: el.dataset.ctxProbe, cls: String(el.className?.baseVal ?? el.className).slice(0, 60), left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
    });
    return out.map(({ node, ...rest }) => rest);
  });

  const closeMenus = async (page) => {
    for (let i = 0; i < 3; i++) {
      if (!(await menusNow(page)).length) return;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(220);
    }
    if ((await menusNow(page)).length) {
      await page.mouse.click(2, 2);
      await page.waitForTimeout(250);
    }
  };

  /** Point inside a visible candidate closest to (tx, ty), with the element under it. */
  const pickPoint = (page, selector, tx, ty, avoid) => page.evaluate(([sel, tx, ty, avoid]) => {
    const vw = innerWidth; const vh = innerHeight;
    let best = null;
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const box = { l: Math.max(r.left, 0) + 4, t: Math.max(r.top, 0) + 4, r: Math.min(r.right, vw) - 4, b: Math.min(r.bottom, vh) - 4 };
      if (box.r - box.l < 4 || box.b - box.t < 4) continue;
      const tries = [];
      const cx = Math.min(Math.max(tx, box.l), box.r);
      const cy = Math.min(Math.max(ty, box.t), box.b);
      tries.push([cx, cy]);
      for (const f of [0.25, 0.5, 0.75]) tries.push([cx, box.t + (box.b - box.t) * f], [box.l + (box.r - box.l) * f, cy]);
      for (const [fx, fy] of tries) {
        // Hit-test the rounded point the mouse will really click (a fractional point inside
        // the list can round onto its clipping edge).
        const x = Math.round(fx); const y = Math.round(fy);
        const hit = document.elementFromPoint(x, y);
        if (!hit || !(hit === el || el.contains(hit))) continue;
        if (avoid && hit.closest(avoid)) continue;
        const d = Math.hypot(x - tx, y - ty);
        if (!best || d < best.d) best = { x, y, d };
        break;
      }
    }
    return best;
  }, [selector, tx, ty, avoid || null]);

  /** Check one menu against the click point (or an anchor rect for keyboard). */
  const judge = (label, menu, vw, vh, at) => {
    stats.checked += 1;
    const out = [];
    if (menu.left < MARGIN - SLACK || menu.top < MARGIN - SLACK || menu.right > vw - MARGIN + SLACK || menu.bottom > vh - MARGIN + SLACK) {
      out.push(`not inside the window: menu ${Math.round(menu.left)},${Math.round(menu.top)} ${Math.round(menu.width)}x${Math.round(menu.height)} in ${vw}x${vh}`);
    }
    const w = menu.width; const h = menu.height;
    const tol = 4;
    // Horizontal: at the point, else to its left, else clamped.
    const ax = at.x; const ay = at.y; const ayTop = at.yTop ?? at.y;
    let okX;
    if (ax + w <= vw - MARGIN) okX = Math.abs(menu.left - ax) <= tol;
    else if (ax - w >= MARGIN) okX = Math.abs(menu.right - ax) <= tol;
    else okX = Math.abs(menu.left - MARGIN) <= tol || Math.abs(menu.right - (vw - MARGIN)) <= tol;
    if (!okX) out.push(`left ${Math.round(menu.left)} (right ${Math.round(menu.right)}) not at x=${ax} (w ${Math.round(w)}, vw ${vw})`);
    let okY;
    if (ay + h <= vh - MARGIN) okY = Math.abs(menu.top - ay) <= tol;
    else if (ayTop - h >= MARGIN) okY = Math.abs(menu.bottom - ayTop) <= tol;
    else okY = menu.top >= MARGIN - SLACK && menu.bottom <= vh - MARGIN + SLACK;
    if (!okY) out.push(`top ${Math.round(menu.top)} (bottom ${Math.round(menu.bottom)}) not at y=${ay}${at.yTop != null ? `/${ayTop}` : ''} (h ${Math.round(h)}, vh ${vh})`);
    if (out.length) fails.push(`${label}: ${out.join('; ')}`);
    return !out.length;
  };

  // A menu opens after a lazy chunk / layout pass; on a loaded runner one look after a fixed
  // 450 ms missed it (PR 544). Wait the same 450 ms for the placement to settle, then keep
  // looking up to 2 s before calling it "no menu".
  const newMenus = async (page, before) => {
    await page.waitForTimeout(450);
    let found = (await menusNow(page)).filter((m) => !before.has(m.id));
    for (let i = 0; i < 16 && !found.length; i += 1) {
      await page.waitForTimeout(100);
      found = (await menusNow(page)).filter((m) => !before.has(m.id));
    }
    if (found.length) await page.waitForTimeout(150);
    return found.length ? (await menusNow(page)).filter((m) => !before.has(m.id)) : found;
  };

  const rightClickProbe = async (page, vp, kind, selector, { avoid = null, shotName = null } = {}) => {
    const { width: vw, height: vh } = vp;
    const targets = { 'top-left': [0, 0], 'top-right': [vw, 0], centre: [vw / 2, vh / 2], 'bottom-left': [0, vh], 'bottom-right': [vw, vh] };
    let found = 0;
    for (const [name, [tx, ty]] of Object.entries(targets)) {
      await closeMenus(page);
      const pt = await pickPoint(page, selector, tx, ty, avoid);
      if (!pt) continue;
      found += 1;
      const before = new Set((await menusNow(page)).map((m) => m.id));
      await page.mouse.click(pt.x, pt.y, { button: 'right' });
      const menus = await newMenus(page, before);
      const label = `${vw}x${vh} ${kind} @${name} (${pt.x},${pt.y})`;
      if (!menus.length) { fails.push(`${label}: no menu opened`); continue; }
      const menu = menus[menus.length - 1];
      judge(label, menu, vw, vh, { x: pt.x, y: pt.y });
      if (shotName && (name === 'bottom-right' || name === 'centre' || name === 'top-left')) {
        await page.screenshot({ path: path.join(OUT, `${shotName}-${vw}x${vh}-${name}.png`) }).catch(() => {});
      }
    }
    await closeMenus(page);
    if (!found) fails.push(`${vw}x${vh} ${kind}: no visible "${selector}" to right-click`);
  };

  const keyboardProbe = async (page, vp, kind, selector) => {
    const { width: vw, height: vh } = vp;
    await closeMenus(page);
    const rect = await page.evaluate((sel) => {
      // Lowest row that is fully visible (not clipped by its scroll list): exercises the flip.
      const shown = (el) => {
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.top >= 0 && r.bottom <= innerHeight)) return false;
        const x = r.left + Math.min(20, r.width / 2);
        return [r.top + 2, r.bottom - 2].every((y) => { const hit = document.elementFromPoint(x, y); return hit && (hit === el || el.contains(hit)); });
      };
      const list = [...document.querySelectorAll(sel)].filter(shown);
      const el = list[list.length - 1];
      if (!el) return null;
      document.querySelectorAll('[data-kb-probe]').forEach((n) => n.removeAttribute('data-kb-probe'));
      el.setAttribute('data-kb-probe', '1');
      el.focus({ preventScroll: true });
      if (document.activeElement !== el) { el.setAttribute('tabindex', '0'); el.focus({ preventScroll: true }); }
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, bottom: r.bottom, focused: document.activeElement === el };
    }, selector);
    const label = `${vw}x${vh} ${kind} keyboard (Shift+F10)`;
    if (!rect?.focused) { fails.push(`${label}: could not focus a "${selector}"`); return; }
    const before = new Set((await menusNow(page)).map((m) => m.id));
    await page.keyboard.press('Shift+F10');
    const menus = await newMenus(page, before);
    if (!menus.length) { fails.push(`${label}: no menu opened`); return; }
    // Where the focused element is now (the browser may scroll it into view first).
    const now = await page.evaluate(() => { const r = document.querySelector('[data-kb-probe]')?.getBoundingClientRect?.(); return r ? { left: r.left, top: r.top, bottom: r.bottom } : null; });
    const at = now || rect;
    judge(label, menus[menus.length - 1], vw, vh, { x: Math.round(at.left), y: Math.round(at.bottom), yTop: Math.round(at.top) });
    await closeMenus(page);
  };

  const rectOfSel = (page, sel) => page.evaluate((q) => {
    const el = document.querySelector(q);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 4 || cs.display === 'none' || cs.visibility === 'hidden') return null;
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }, sel);
  const insideWin = (r, vw, vh) => r && r.left >= MARGIN - SLACK && r.top >= MARGIN - SLACK && r.right <= vw - MARGIN + SLACK && r.bottom <= vh - MARGIN + SLACK;
  const activeId = (page) => page.evaluate(() => {
    const a = document.activeElement;
    return a?.closest?.('.ctxm') ? { id: a.dataset.ctxmId || null, sub: Boolean(a.closest('.ctxm.is-sub')) } : null;
  });

  /** The server row menu: item set, icons, hover submenus beside the menu, keyboard. */
  const serverRowMenuDetails = async (page, vp) => {
    const { width: vw, height: vh } = vp;
    const tag = `${vw}x${vh} server row menu`;
    for (const corner of ['top-left', 'bottom-right']) {
      await closeMenus(page);
      const [tx, ty] = corner === 'top-left' ? [0, 0] : [vw, vh];
      const pt = await pickPoint(page, '.server-list-row-wrap', tx, ty);
      if (!pt) { fails.push(`${tag} @${corner}: no row`); continue; }
      await page.mouse.click(pt.x, pt.y, { button: 'right' });
      await page.waitForTimeout(400);
      const root = await rectOfSel(page, '.ctxm:not(.is-sub)');
      if (!root) { fails.push(`${tag} @${corner}: no .ctxm menu`); continue; }
      stats.checked += 1;
      if (corner === 'top-left') {
        const info = await page.evaluate(() => {
          const m = document.querySelector('.ctxm:not(.is-sub)');
          const rows = [...m.querySelectorAll('.ctxm-item')];
          return {
            labels: rows.map((r) => r.querySelector('.ctxm-label')?.textContent || ''),
            noIcon: rows.filter((r) => !r.querySelector('.ctxm-ic svg')).map((r) => r.textContent),
            last: rows.slice(-1).map((r) => r.classList.contains('is-danger')),
            danger: rows.filter((r) => r.classList.contains('is-danger')).length,
          };
        });
        for (const want of ['Okundu olarak işaretle', 'Sunucuyu sessize al', 'Bildirim ayarları', 'Davet et', 'Sunucu ayarları', 'Kanal oluştur', 'Kategori oluştur', 'Sunucu profilim', 'Klasöre taşı', "Sunucu ID'sini kopyala", 'Sunucudan ayrıl']) {
          if (!info.labels.includes(want)) fails.push(`${tag}: missing "${want}" (has ${info.labels.join(' | ')})`);
        }
        if (info.noIcon.length) fails.push(`${tag}: rows without an icon: ${info.noIcon.join(', ')}`);
        // Server menu v2 (draft A): Sunucuyu sil lives in Server Settings; Sunucudan ayrıl is the one red row, last.
        if (info.labels.includes('Sunucuyu sil')) fails.push(`${tag}: the server menu must not offer "Sunucuyu sil"`);
        if (!info.last.every(Boolean) || info.danger !== 1) fails.push(`${tag}: leave must be the only red row, at the bottom`);
      }
      // Hover "Sunucuyu sessize al": its submenu opens beside the menu, inside the window.
      const muteRow = await rectOfSel(page, '.ctxm:not(.is-sub) [data-ctxm-id="mute"]');
      if (!muteRow) { fails.push(`${tag} @${corner}: no mute row`); continue; }
      await page.mouse.move(muteRow.left + 20, muteRow.top + muteRow.height / 2, { steps: 4 });
      await page.waitForTimeout(450);
      const sub = await rectOfSel(page, '.ctxm.is-sub');
      stats.checked += 1;
      if (!sub) fails.push(`${tag} @${corner}: hovering the mute row opened no submenu`);
      else {
        if (!insideWin(sub, vw, vh)) fails.push(`${tag} @${corner}: submenu not inside the window (${Math.round(sub.left)},${Math.round(sub.top)} ${Math.round(sub.width)}x${Math.round(sub.height)})`);
        const beside = Math.abs(sub.left - (root.right - 4)) <= 6 || Math.abs(sub.right - (root.left + 4)) <= 6;
        if (!beside && vw >= 900) fails.push(`${tag} @${corner}: submenu not beside the menu (menu ${Math.round(root.left)}-${Math.round(root.right)}, sub ${Math.round(sub.left)}-${Math.round(sub.right)})`);
        const subLabels = await page.evaluate(() => [...document.querySelectorAll('.ctxm.is-sub .ctxm-label')].map((n) => n.textContent));
        for (const want of ['15 dakika', '1 saat', '8 saat', '24 saat', 'Ben açana kadar']) {
          if (!subLabels.includes(want)) fails.push(`${tag}: mute submenu missing "${want}"`);
        }
        await page.screenshot({ path: path.join(OUT, `server-row-submenu-${vw}x${vh}-${corner}.png`) }).catch(() => {});
      }
      if (corner !== 'top-left') continue;
      // Hover "Bildirim ayarları": the submenu switches and ticks the current level.
      const ntRow = await rectOfSel(page, '.ctxm:not(.is-sub) [data-ctxm-id="notifications"]');
      if (ntRow) {
        await page.mouse.move(ntRow.left + 20, ntRow.top + ntRow.height / 2, { steps: 3 });
        await page.waitForTimeout(600);
        const checked = await page.evaluate(() => [...document.querySelectorAll('.ctxm.is-sub [aria-checked="true"] .ctxm-label')].map((n) => n.textContent));
        if (checked.join() !== 'Tüm mesajlar') fails.push(`${tag}: notification submenu should tick "Tüm mesajlar", got [${checked.join(', ')}]`);
      }
      // Keyboard: Down to the mute row, Right opens its submenu on the first item, Left comes back, Escape closes.
      await closeMenus(page);
      await page.mouse.click(pt.x, pt.y, { button: 'right' });
      await page.waitForTimeout(400);
      let at = null;
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(60);
        at = await activeId(page);
        if (at?.id === 'mute') break;
      }
      if (at?.id !== 'mute') fails.push(`${tag}: ArrowDown never reached the mute row (at ${JSON.stringify(at)})`);
      else {
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(200);
        at = await activeId(page);
        if (!(at?.sub && at.id === 'mute:m15')) fails.push(`${tag}: ArrowRight should focus the first submenu row, at ${JSON.stringify(at)}`);
        await page.keyboard.press('ArrowLeft');
        await page.waitForTimeout(200);
        at = await activeId(page);
        if (!(at && !at.sub && at.id === 'mute')) fails.push(`${tag}: ArrowLeft should return to the mute row, at ${JSON.stringify(at)}`);
        if (await rectOfSel(page, '.ctxm.is-sub')) fails.push(`${tag}: ArrowLeft should close the submenu`);
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      if (await rectOfSel(page, '.ctxm')) fails.push(`${tag}: Escape did not close the menu`);
    }
    await closeMenus(page);
  };

  try {
    for (const vp of [{ width: 1440, height: 900 }, { width: 900, height: 600 }]) {
      const tag = `${vp.width}x${vp.height}`;
      const { ctx, page } = await newPage(vp);

      // DMs + messages
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await noSplash(page);
      const dmRow = await page.locator('.dm-item').first().waitFor({ timeout: 25000 }).then(() => true, () => false);
      if (!dmRow) fails.push(`${tag}: no DM rows`);
      else {
        await page.waitForTimeout(800);
        await rightClickProbe(page, vp, 'DM row', '.dm-item');
        await keyboardProbe(page, vp, 'DM row', '.dm-item');
        await page.locator('.dm-item').first().click();
        const msgs = await page.locator('.message-bubble[data-message-id]').first().waitFor({ timeout: 15000 }).then(() => true, () => false);
        if (!msgs) fails.push(`${tag}: DM did not open (no messages)`);
        else {
          await page.waitForTimeout(1200);
          await page.mouse.move(vp.width / 2, 4);
          await rightClickProbe(page, vp, 'message', '.message-bubble[data-message-id]', { avoid: 'a, button, img, video, input, textarea, .message-reactions, .message-hover-bar, .message-media', shotName: 'message' });
        }
      }

      // Server: channels, voice members, member list
      await page.goto(`${base}/servers/${SERVER.id}/${TEXT_CH.id}`, { waitUntil: 'load' });
      await noSplash(page);
      const chOk = await page.locator('.server-channel-row-wrap').first().waitFor({ timeout: 25000 }).then(() => true, () => false);
      if (!chOk) fails.push(`${tag}: no channel rows`);
      else {
        await page.waitForTimeout(1200);
        await rightClickProbe(page, vp, 'channel row', '.server-channel-row-wrap', { avoid: 'button.icon-btn' });
        await rightClickProbe(page, vp, 'server header', '.server-shell-header', { avoid: 'button' });
        const voiceOk = await page.locator('li.server-voice-user').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
        if (!voiceOk) fails.push(`${tag}: no voice channel members in the sidebar`);
        else await rightClickProbe(page, vp, 'voice member', 'li.server-voice-user', { avoid: 'button' });
        // The docked member list is hidden at <= 1024 px wide (glass-desktop/shell.css):
        // check it in a window just wide enough, same short height.
        let memberVp = vp;
        if (vp.width <= 1024) {
          memberVp = { width: 1100, height: vp.height };
          await page.setViewportSize(memberVp);
          await page.waitForTimeout(600);
        }
        const panel = page.locator('aside.server-members-panel');
        if (!(await panel.isVisible().catch(() => false))) {
          await page.locator('.header-right button[aria-label="Üyeler"]').first().click().catch(() => {});
        }
        const memOk = await page.locator('.server-member-row').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
        if (!memOk) fails.push(`${memberVp.width}x${memberVp.height}: no server member rows`);
        else {
          await page.waitForTimeout(600);
          await rightClickProbe(page, memberVp, 'server member', '.server-member-row', { shotName: 'members' });
          await keyboardProbe(page, memberVp, 'server member', '.server-member-row');
        }
      }
      // Server list rows (Dec 2026, Discord-style menu with side submenus).
      await page.setViewportSize(vp);
      await page.goto(`${base}/servers`, { waitUntil: 'load' });
      await noSplash(page);
      const listOk = await page.locator('.server-list-row-wrap').first().waitFor({ timeout: 25000 }).then(() => true, () => false);
      if (!listOk) fails.push(`${tag}: no server list rows at /servers`);
      else {
        await page.waitForTimeout(800);
        await rightClickProbe(page, vp, 'server row', '.server-list-row-wrap', { shotName: 'server-row' });
        await serverRowMenuDetails(page, vp);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const relevantErrors = errors.filter((e) => !/ResizeObserver loop/.test(e));
  if (relevantErrors.length) fails.push(`page errors: ${relevantErrors.slice(0, 5).join(' | ')}`);
  if (fails.length) {
    console.error(`[e2e-ctxmenu] FAIL (${fails.length} of ${stats.checked} checks)\n - ${fails.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`[e2e-ctxmenu] OK: ${stats.checked} menus checked; shots in ${OUT}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[e2e-ctxmenu] crashed:', err);
  process.exit(1);
});
