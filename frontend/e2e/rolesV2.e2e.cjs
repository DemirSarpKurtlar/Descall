'use strict';

/**
 * Roles v2 (Dec 2026, owner pick draft A + B's search and "3 / 6 açık" counters,
 * /mnt/project-files/descall-report/toplu-surum/12-rol-izinleri) in the real built app against
 * the local mock backend (perf/mockBackend.cjs); the roles / members / overrides API is answered
 * here (stateful), every other URL is aborted.
 *
 * Desktop 1440x900 dark (+ light for the main screen):
 *   1. Server Settings › Roller: grouped permissions with descriptions, "N / M açık", member counts
 *   2. two switches on -> the unsaved bar; picking another role, another settings page and Esc
 *      are all blocked (bar turns red, "Değişiklikleri at"), selection and desk stay
 *   3. search "sus" filters across groups and highlights; Kaydet sends one PATCH with the flags
 *   4. Yönetici: confirm dialog on, choice dialog off (default "Hepsini kapat")
 *   5. Görünüm tab + "…" menu; drag reorder = one PUT roles/positions
 *   6. channel permissions modal: groups, Sonuç line, add-box search, unsaved guard, keysVersion 2
 * iPhone 393x852: role list (search, N üye · M izin), role page segments, Yönetici sheet,
 * unsaved bar.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:6510 VITE_SOCKET_URL=http://127.0.0.1:6510 npx vite build --outDir dist-e2e-rv2
 *   node e2e/rolesV2.e2e.cjs --dist=dist-e2e-rv2 --port=6510 [--out=/tmp/rolesv2-e2e]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || '/tmp/descall-roles-v2-e2e');
const PORT = Number(args.port || 6510);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const B = (n) => 1n << BigInt(n);
const P = {
  CREATE_INSTANT_INVITE: B(0), KICK_MEMBERS: B(1), BAN_MEMBERS: B(2), ADMINISTRATOR: B(3), MANAGE_CHANNELS: B(4), MANAGE_GUILD: B(5),
  ADD_REACTIONS: B(6), VIEW_AUDIT_LOG: B(7), PRIORITY_SPEAKER: B(8), STREAM: B(9), VIEW_CHANNEL: B(10), SEND_MESSAGES: B(11),
  MANAGE_MESSAGES: B(13), EMBED_LINKS: B(14), ATTACH_FILES: B(15), READ_MESSAGE_HISTORY: B(16), MENTION_EVERYONE: B(17),
  CONNECT: B(20), SPEAK: B(21), MUTE_MEMBERS: B(22), DEAFEN_MEMBERS: B(23), MOVE_MEMBERS: B(24), CHANGE_NICKNAME: B(26),
  MANAGE_NICKNAMES: B(27), MANAGE_ROLES: B(28), MANAGE_EMOJIS_AND_STICKERS: B(30), USE_APPLICATION_COMMANDS: B(31),
  REQUEST_TO_SPEAK: B(32), MANAGE_EVENTS: B(33), MODERATE_MEMBERS: B(40), CREATE_EVENTS: B(44), SEND_VOICE_MESSAGES: B(46),
};
const bits = (keys) => String(keys.reduce((a, k) => a | P[k], 0n));
const KEYS_V2 = ['VIEW_CHANNEL', 'SEND_MESSAGES', 'MANAGE_MESSAGES', 'MANAGE_CHANNELS', 'MANAGE_GUILD', 'MANAGE_ROLES', 'USE_APPLICATION_COMMANDS', 'CREATE_INSTANT_INVITE', 'KICK_MEMBERS', 'BAN_MEMBERS', 'MODERATE_MEMBERS', 'CHANGE_NICKNAME', 'MANAGE_NICKNAMES', 'VIEW_AUDIT_LOG', 'MENTION_EVERYONE', 'ATTACH_FILES', 'EMBED_LINKS', 'ADD_REACTIONS', 'READ_MESSAGE_HISTORY', 'CONNECT', 'SPEAK', 'REQUEST_TO_SPEAK', 'PRIORITY_SPEAKER', 'STREAM', 'MUTE_MEMBERS', 'DEAFEN_MEMBERS', 'MOVE_MEMBERS', 'CREATE_EVENTS', 'MANAGE_EVENTS', 'MANAGE_EMOJIS_AND_STICKERS', 'SEND_VOICE_MESSAGES', 'ADMINISTRATOR'];
const KEYS_LEGACY = KEYS_V2.filter((k) => k !== 'MANAGE_EMOJIS_AND_STICKERS' && k !== 'SEND_VOICE_MESSAGES');

const base = JSON.parse(JSON.stringify(mock.SERVERS[1]));
const SID = base.id;
const TEXT = base.channels.find((c) => c.type === 'text');
TEXT.name = 'duyurular';
const CAT = base.channels.find((c) => c.type === 'category');
CAT.name = 'Topluluk';
const EV = ['VIEW_CHANNEL', 'CREATE_INSTANT_INVITE', 'CHANGE_NICKNAME', 'SEND_MESSAGES', 'SEND_VOICE_MESSAGES', 'EMBED_LINKS', 'ATTACH_FILES', 'ADD_REACTIONS', 'READ_MESSAGE_HISTORY', 'USE_APPLICATION_COMMANDS', 'CONNECT', 'SPEAK', 'STREAM', 'REQUEST_TO_SPEAK'];
function freshRoles() {
  const r = (id, name, color, position, keys, extra = {}) => ({ id, serverId: SID, name, color, position, permissions: bits(keys), hoist: false, mentionable: false, isEveryone: false, ...extra });
  return [
    r('kurucu', 'Kurucu Ekip', 0xf0b232, 7, ['ADMINISTRATOR'], { hoist: true }),
    r('ekip', 'Descall Ekibi', 0x5b7cf7, 6, ['MANAGE_CHANNELS', 'MANAGE_ROLES', 'MANAGE_EMOJIS_AND_STICKERS', 'VIEW_AUDIT_LOG', 'MANAGE_GUILD', 'MANAGE_NICKNAMES', 'KICK_MEMBERS', 'BAN_MEMBERS', 'MODERATE_MEMBERS', 'MENTION_EVERYONE', 'MANAGE_MESSAGES', 'PRIORITY_SPEAKER', 'MUTE_MEMBERS', 'DEAFEN_MEMBERS', 'MOVE_MEMBERS', 'CREATE_EVENTS', 'MANAGE_EVENTS']),
    r('mod', 'Moderatör', 0x3ba55d, 5, ['VIEW_AUDIT_LOG', 'MANAGE_NICKNAMES', 'KICK_MEMBERS', 'MANAGE_MESSAGES', 'MUTE_MEMBERS', 'MOVE_MEMBERS'], { mentionable: true, hoist: true }),
    r('rehber', 'Gönüllü Rehber', 0x3ba6e8, 4, ['MANAGE_MESSAGES', 'PRIORITY_SPEAKER']),
    r('etkinlik', 'Etkinlik Ekibi', 0xa970e8, 3, ['CREATE_EVENTS', 'MANAGE_EVENTS', 'MENTION_EVERYONE', 'PRIORITY_SPEAKER']),
    r('yayinci', 'Yayıncı', 0xeb459e, 2, ['PRIORITY_SPEAKER']),
    r('bildirim', 'Etkinlik Bildirimi', 0x8e96a8, 1, [], { mentionable: true }),
    r('everyone', '@everyone', 0, 0, EV, { isEveryone: true }),
  ];
}
const PEOPLE = [['Ayşe Kaya', 'aysekaya'], ['Mert Yılmaz', 'mertyilmaz'], ['Zeynep Arslan', 'zeyneparslan'], ['Emre Demir', 'emredemir'], ['Elif Şahin', 'elifsahin'], ['Can Öztürk', 'canozturk'], ['Selin Aydın', 'selinaydin'], ['Barış Çelik', 'barisc']];
function freshMembers() {
  const list = PEOPLE.map(([n, u], i) => ({ userId: `u-${i}`, username: u, displayName: n, nickname: null, avatarUrl: null, roleIds: i < 4 ? ['mod'] : i === 4 ? ['rehber'] : [], highestPosition: i < 4 ? 5 : 0, joinedAt: '2026-01-01T00:00:00Z' }));
  list.unshift({ userId: mock.ME.id, username: mock.ME.username, displayName: 'Demir', roleIds: ['kurucu'], isOwner: true, highestPosition: 7, joinedAt: '2025-01-01T00:00:00Z' });
  return list;
}
const MEMBER_COUNTS = { kurucu: 2, ekip: 4, mod: 6, rehber: 11, etkinlik: 5, yayinci: 3, bildirim: 214 };

const SERVER = { ...base, name: 'Descall Topluluk', memberCount: 1284, roles: freshRoles() };
const SERVERS = mock.SERVERS.map((s) => (s.id === SID ? SERVER : s));

function extraApi(p) {
  if (/\/api\/servers\/my$/.test(p)) return { servers: SERVERS, ownedCount: 10, maxOwned: 100 };
  if (p === `/api/servers/${SID}`) return { server: SERVER };
  return undefined;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const log = [];

  const newCtx = async (opts, theme) => {
    const state = { roles: freshRoles(), members: freshMembers(), overrides: { [TEXT.id]: [{ id: 'o1', channelId: TEXT.id, targetType: 'role', targetId: 'everyone', allow: {}, deny: { SEND_MESSAGES: true } }] }, calls: [] };
    const ctx = await browser.newContext({ ...opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(baseUrl)) return r.continue();
      return r.abort();
    });
    const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    await ctx.route(new RegExp(`/api/servers/${SID}/(roles|members|channels/[^/]+/overrides)(/.*)?(\\?.*)?$`), async (r) => {
      const req = r.request();
      const url = new URL(req.url());
      const p = url.pathname.replace(`/api/servers/${SID}/`, '');
      const m = req.method();
      const body = req.postDataJSON?.() ?? null;
      state.calls.push({ m, p, body });
      if (p === 'roles' && m === 'GET') return json(r, { roles: state.roles, editablePermissions: KEYS_LEGACY, editablePermissionsV2: KEYS_V2, memberCounts: MEMBER_COUNTS });
      if (p.startsWith('members') && m === 'GET') return json(r, { members: state.members });
      if (p === 'roles/positions' && m === 'PUT') {
        const ids = body.roleIds;
        state.roles = state.roles.map((x) => (x.isEveryone ? x : { ...x, position: ids.length - ids.indexOf(x.id) }));
        return json(r, { roles: state.roles, changed: ids.length });
      }
      const rm = p.match(/^roles\/([^/]+)$/);
      if (rm && m === 'PATCH') {
        const role = state.roles.find((x) => x.id === rm[1]);
        let b = BigInt(role.permissions);
        for (const [k, v] of Object.entries(body.permissions || {})) b = v ? b | P[k] : b & ~P[k];
        Object.assign(role, { ...('name' in body ? { name: body.name } : {}), color: body.color, hoist: body.hoist, mentionable: body.mentionable, permissions: String(b) });
        return json(r, { role });
      }
      if (p === 'roles' && m === 'POST') {
        const id = `new-${state.roles.length}`;
        let b = 0n;
        for (const [k, v] of Object.entries(body.permissions || {})) if (v) b |= P[k];
        const role = { id, serverId: SID, name: body.name, color: body.color, position: 1, permissions: String(b), hoist: body.hoist, mentionable: body.mentionable, isEveryone: false };
        state.roles = [...state.roles.map((x) => (x.isEveryone ? x : { ...x, position: x.position + 1 })), role];
        return json(r, { role, roles: state.roles }, 201);
      }
      const om = p.match(/^channels\/([^/]+)\/overrides$/);
      if (om && m === 'GET') {
        const ch = om[1] === TEXT.id ? TEXT : base.channels.find((c) => c.id === om[1]);
        const legacy = ch.type === 'category' ? ['VIEW_CHANNEL', 'CONNECT', 'SPEAK', 'SEND_MESSAGES', 'CREATE_INSTANT_INVITE'] : ['VIEW_CHANNEL', 'SEND_MESSAGES', 'MANAGE_MESSAGES', 'CREATE_INSTANT_INVITE', 'MENTION_EVERYONE', 'ATTACH_FILES', 'EMBED_LINKS', 'ADD_REACTIONS', 'READ_MESSAGE_HISTORY'];
        const v2 = ch.type === 'category'
          ? ['VIEW_CHANNEL', 'SEND_MESSAGES', 'SEND_VOICE_MESSAGES', 'MANAGE_MESSAGES', 'CREATE_INSTANT_INVITE', 'MENTION_EVERYONE', 'ATTACH_FILES', 'EMBED_LINKS', 'ADD_REACTIONS', 'READ_MESSAGE_HISTORY', 'CONNECT', 'SPEAK', 'PRIORITY_SPEAKER', 'STREAM', 'MUTE_MEMBERS', 'DEAFEN_MEMBERS', 'MOVE_MEMBERS', 'REQUEST_TO_SPEAK']
          : ['VIEW_CHANNEL', 'SEND_MESSAGES', 'SEND_VOICE_MESSAGES', 'MANAGE_MESSAGES', 'CREATE_INSTANT_INVITE', 'MENTION_EVERYONE', 'ATTACH_FILES', 'EMBED_LINKS', 'ADD_REACTIONS', 'READ_MESSAGE_HISTORY'];
        const own = state.overrides[om[1]] || [];
        return json(r, { channelId: om[1], channelType: ch.type, editableKeys: legacy, editableKeysV2: v2, overrides: own, synced: false, parentId: null, inherited: [] });
      }
      if (om && m === 'PUT') {
        const list = (state.overrides[om[1]] ||= []);
        const allow = {}; const deny = {};
        for (const [k, v] of Object.entries(body.permissions || {})) (v === 'allow' ? allow : deny)[k] = true;
        const i = list.findIndex((o) => o.targetType === body.targetType && o.targetId === body.targetId);
        const row = { id: `o-${Date.now()}`, channelId: om[1], targetType: body.targetType, targetId: body.targetId, allow, deny };
        if (i >= 0) list[i] = row; else list.push(row);
        return json(r, { override: row });
      }
      return json(r, { ok: true });
    });
    await ctx.addInitScript(([api, me]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
    }, [baseUrl, mock.ME]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page, state };
  };
  const setTheme = (page, theme) => page.evaluate((t) => {
    const r = document.documentElement;
    r.setAttribute('data-theme', t);
    r.classList.toggle('theme-light', t === 'light');
    r.setAttribute('data-palette', t);
  }, theme);
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
  const shot = async (page, name) => {
    await page.mouse.move(2, 2).catch(() => {});
    await page.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});
    log.push(name);
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);

  try {
    // ---------------- desktop ----------------
    for (const theme of ['dark', 'light']) {
      const tag = `desktop-${theme}`;
      const { ctx, page, state } = await newCtx({ viewport: { width: 1440, height: 900 } }, theme);
      await page.goto(`${baseUrl}/servers/${SID}/${TEXT.id}`, { waitUntil: 'load' });
      if (!(await visible(page.locator('[data-testid="smv2-title"]'), 25000))) { fails.push(`${tag}: app did not open the server`); await ctx.close(); continue; }
      await noSplash(page);
      await setTheme(page, theme);
      await page.waitForTimeout(600);
      await page.locator('[data-testid="smv2-title"]').click();
      await page.locator('.ctxm.smv2-menu [data-ctxm-id="settings"]').first().click();
      const desk = page.locator('[data-testid="smv2-desk"]');
      check(await visible(desk), `${tag}: no settings desk`);
      await desk.locator('[data-smv2-page="rl"]').click();
      const roles = page.locator('[data-testid="roles-v2"]');
      check(await visible(roles), `${tag} 1: roles v2 page did not render`);
      await page.locator('[data-testid="role-row-mod"]').click();
      await page.waitForTimeout(300);
      const counts = await page.locator('.rv2-r-ct').allInnerTexts();
      check(counts.join(',') === '2,4,6,11,5,3,214,1284', `${tag} 1: member counts ${counts.join(',')}`);
      const groups = await page.locator('.rv2-gh > span:nth-child(2)').allInnerTexts();
      check(groups.length === 6, `${tag} 1: ${groups.length} groups (${groups.join(' | ')})`);
      const memberCnt = await page.locator('.rv2-group').nth(1).locator('.rv2-gh-cnt').innerText();
      check(/2 \/ 6/.test(memberCnt), `${tag} 1: Üyelik counter "${memberCnt}"`);
      check(await page.locator('[data-perm="MANAGE_EMOJIS_AND_STICKERS"]').count() === 1, `${tag} 1: İfadeleri yönet not grantable`);
      check(await page.locator('[data-perm="SEND_VOICE_MESSAGES"]').count() === 1, `${tag} 1: Sesli mesaj gönder not grantable`);
      const embed = await page.locator('[data-perm="EMBED_LINKS"] .rv2-p-name').innerText();
      check(/Bağlantı gönder/.test(embed), `${tag} 1: EMBED_LINKS label "${embed}"`);
      const ev = await page.locator('[data-perm="CREATE_INSTANT_INVITE"] .rv2-p-note').count();
      check(ev === 1, `${tag} 1: no @everyone hint on Davet oluştur`);
      if (theme === 'dark') await shot(page, `${tag}-1-perms`);

      // 2. unsaved bar + guards
      await page.locator('[data-perm="MODERATE_MEMBERS"] [role="switch"]').click();
      await page.locator('[data-perm="DEAFEN_MEMBERS"] [role="switch"]').click();
      const bar = page.locator('[data-testid="unsaved-bar"]');
      check(await visible(bar, 3000), `${tag} 2: unsaved bar did not appear`);
      const barText = await bar.innerText().catch(() => '');
      check(/2 izin değişti/.test(barText), `${tag} 2: bar text "${barText}"`);
      await page.locator('[data-perm="MODERATE_MEMBERS"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(350);
      await shot(page, `${tag}-2-unsaved`);
      await page.locator('[data-testid="role-row-rehber"]').click();
      await page.waitForTimeout(250);
      check(await page.locator('[data-testid="role-row-mod"].is-on').count() === 1, `${tag} 2: role switch was not blocked`);
      check(await page.locator('.ucb.is-alert').count() === 1, `${tag} 2: bar did not turn red`);
      check(await page.locator('[data-testid="unsaved-bar-discard"]').count() === 1, `${tag} 2: no Değişiklikleri at`);
      await page.waitForTimeout(450);
      if (theme === 'dark') await shot(page, `${tag}-2b-blocked`);
      await desk.locator('[data-smv2-page="ov"]').click();
      await page.waitForTimeout(250);
      check(await desk.locator('[data-smv2-page="rl"].is-on').count() === 1, `${tag} 2: settings page change was not blocked`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      check(await desk.isVisible(), `${tag} 2: Esc closed the desk with unsaved changes`);

      // 3. search + save
      await page.locator('[data-testid="perm-search"]').fill('sus');
      await page.waitForTimeout(250);
      const shown = await page.locator('.rv2-p[data-perm]').evaluateAll((els) => els.map((e) => e.getAttribute('data-perm')));
      check(shown.includes('MODERATE_MEMBERS') && shown.includes('MUTE_MEMBERS') && !shown.includes('SEND_MESSAGES'), `${tag} 3: search "sus" shows ${shown.join(',')}`);
      check(await page.locator('mark.rv2-hl').count() >= 2, `${tag} 3: no highlight`);
      if (theme === 'dark') await shot(page, `${tag}-3-search`);
      await page.locator('[data-testid="perm-search"]').fill('');
      const before = state.calls.length;
      await page.locator('[data-testid="unsaved-bar-save"]').click();
      await page.waitForTimeout(600);
      const patch = state.calls.slice(before).find((c) => c.m === 'PATCH' && c.p === 'roles/mod');
      check(patch && patch.body.permissions.MODERATE_MEMBERS === true && patch.body.permissions.DEAFEN_MEMBERS === true && patch.body.permissions.KICK_MEMBERS === true, `${tag} 3: PATCH body ${JSON.stringify(patch?.body?.permissions)}`);
      check(patch && 'SEND_VOICE_MESSAGES' in patch.body.permissions, `${tag} 3: v2 key missing from PATCH`);
      const barGone = await bar.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false);
      check(barGone, `${tag} 3: bar still visible after save`);

      // 4. Yönetici
      await page.locator('[data-perm="ADMINISTRATOR"]').scrollIntoViewIfNeeded();
      await page.locator('[data-testid="perm-ADMINISTRATOR"]').click();
      check(await visible(page.locator('[data-testid="admin-on-dialog"]'), 3000), `${tag} 4: no Yönetici confirm`);
      await page.waitForTimeout(300);
      if (theme === 'dark') await shot(page, `${tag}-4-admin-on`);
      await page.locator('[data-testid="admin-on-confirm"]').click();
      await page.waitForTimeout(250);
      const locked = await page.locator('[data-testid="perm-KICK_MEMBERS"]').isDisabled();
      check(locked, `${tag} 4: other switches not locked under Yönetici`);
      await page.locator('[data-testid="perm-ADMINISTRATOR"]').click();
      check(await visible(page.locator('[data-testid="admin-off-dialog"]'), 3000), `${tag} 4: no Yönetici off choice`);
      check(await page.locator('[data-testid="admin-off-clear"]').isChecked(), `${tag} 4: default is not Hepsini kapat`);
      if (theme === 'dark') await shot(page, `${tag}-4b-admin-off`);
      await page.locator('[data-testid="admin-off-confirm"]').click();
      await page.waitForTimeout(250);
      const onAfter = await page.locator('.rv2-p [role="switch"][aria-checked="true"]').count();
      check(onAfter === 0, `${tag} 4: ${onAfter} switches still on after Hepsini kapat`);
      await page.locator('[data-testid="unsaved-bar-reset"]').click();
      await page.waitForTimeout(250);

      // 5. display + menu + reorder
      await page.locator('[data-testid="role-tab-display"]').click();
      await page.waitForTimeout(250);
      await page.locator('[data-testid="role-more"]').click();
      await page.waitForTimeout(200);
      await shot(page, `${tag}-5-display`);
      await page.keyboard.press('Escape');
      const before2 = state.calls.length;
      await page.locator('[data-testid="role-row-yayinci"]').dragTo(page.locator('[data-testid="role-row-ekip"]'));
      await page.waitForTimeout(500);
      const puts = state.calls.slice(before2).filter((c) => c.m === 'PUT' && c.p === 'roles/positions');
      const patches = state.calls.slice(before2).filter((c) => c.m === 'PATCH');
      check(puts.length === 1 && patches.length === 0, `${tag} 5: reorder sent ${puts.length} PUT / ${patches.length} PATCH`);
      await page.locator('[data-testid="role-row-everyone"]').click();
      await page.locator('[data-testid="role-tab-perms"]').click();
      await page.locator('[data-perm="MENTION_EVERYONE"]').scrollIntoViewIfNeeded();
      await page.locator('[data-testid="perm-MENTION_EVERYONE"]').click();
      check(await page.locator('[data-perm="MENTION_EVERYONE"] .rv2-p-warn').count() === 1, `${tag} 5: no @everyone mention warning`);
      check(await page.locator('[data-testid="perm-KICK_MEMBERS"]').isDisabled(), `${tag} 5: Üyeleri at grantable on @everyone`);
      if (theme === 'dark') await shot(page, `${tag}-5b-everyone`);
      await page.locator('[data-testid="unsaved-bar-reset"]').click();

      // 5c. new role: the bar guards the draft, Rol oluştur sends one POST with the chosen bits
      if (theme === 'dark') {
        await page.locator('[data-testid="role-create"]').click();
        check(await visible(page.locator('[data-testid="role-name"]'), 3000), `${tag} 5c: no name field for a new role`);
        await page.locator('[data-testid="role-name"]').fill('Yardımcı');
        await page.locator('[data-testid="role-tab-perms"]').click();
        await page.locator('[data-perm="MANAGE_EMOJIS_AND_STICKERS"] [role="switch"]').click();
        await page.locator('[data-testid="role-row-mod"]').click();
        check(await page.locator('[data-testid="role-row-mod"].is-on').count() === 0, `${tag} 5c: leaving an unsaved new role was not blocked`);
        const b5 = state.calls.length;
        await page.locator('[data-testid="unsaved-bar-save"]').click();
        await page.waitForTimeout(600);
        const post = state.calls.slice(b5).find((c) => c.m === 'POST' && c.p === 'roles');
        check(post && post.body.name === 'Yardımcı' && post.body.permissions.MANAGE_EMOJIS_AND_STICKERS === true && post.body.permissions.SEND_MESSAGES === false, `${tag} 5c: POST ${JSON.stringify(post?.body)}`);
        check(await visible(page.locator('.rv2-r.is-on').filter({ hasText: 'Yardımcı' }), 3000), `${tag} 5c: the new role is not selected after create`);
      }

      // 6. channel modal
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      if (theme === 'dark') {
        const row = page.locator('[data-channel-id="' + TEXT.id + '"], .server-channel-row, .dnav-ch').filter({ hasText: 'duyurular' }).first();
        if (await visible(row, 5000)) {
          await row.click({ button: 'right' });
          const item = page.locator('.server-channel-menu .server-dropdown-item').filter({ hasText: 'Kanal erişimi' }).first();
          if (await visible(item, 3000)) {
            await item.click();
            const modal = page.locator('[data-testid="channel-perms-v2"]');
            check(await visible(modal), `${tag} 6: channel modal did not open`);
            await page.waitForTimeout(500);
            check(await modal.locator('[data-perm="SEND_VOICE_MESSAGES"]').count() === 1, `${tag} 6: Sesli mesaj gönder missing from text channel`);
            const res = await modal.locator('[data-perm="SEND_MESSAGES"] .cpv2-eff').innerText();
            check(/engelli/.test(res) && /bu kanalda/.test(res), `${tag} 6: Sonuç line "${res}"`);
            await modal.locator('[data-testid="tri-SEND_VOICE_MESSAGES-deny"]').click();
            check(await visible(page.locator('[data-testid="chperm-ubar"]'), 2000), `${tag} 6: no unsaved bar in the modal`);
            await page.locator('[data-testid="chperm-add-search"]').fill('ay');
            await page.waitForTimeout(300);
            await shot(page, `${tag}-6-channel`);
            await page.locator('[data-testid="chperm-add-search"]').fill('');
            await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
            check(await modal.isVisible(), `${tag} 6: Esc dropped unsaved channel edits`);
            const before3 = state.calls.length;
            await page.locator('[data-testid="chperm-ubar-save"]').click();
            await page.waitForTimeout(600);
            const put = state.calls.slice(before3).find((c) => c.m === 'PUT');
            check(put && put.body.keysVersion === 2 && put.body.permissions.SEND_VOICE_MESSAGES === 'deny' && put.body.permissions.SEND_MESSAGES === 'deny', `${tag} 6: PUT ${JSON.stringify(put?.body)}`);
            await page.waitForTimeout(300);
            await shot(page, `${tag}-6b-channel-saved`);
          } else fails.push(`${tag} 6: no Kanal erişimi in the channel menu`);
        } else fails.push(`${tag} 6: channel row not found`);
      }
      await ctx.close();
    }

    // ---------------- iPhone ----------------
    {
      const tag = 'iphone-dark';
      const { ctx, page, state } = await newCtx({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, 'dark');
      await page.goto(`${baseUrl}/servers/${SID}`, { waitUntil: 'load' });
      if (await visible(page.locator('[data-testid="smv2-title"]'), 25000)) {
        await noSplash(page);
        await page.waitForTimeout(600);
        await page.locator('[data-testid="smv2-title"]').first().click();
        await page.locator('[data-testid="smv2-sheet-settings"]').click();
        await page.waitForTimeout(500);
        const rolesRow = page.locator('.svh-row').filter({ hasText: /^Roller/ }).first();
        if (await visible(rolesRow, 4000)) {
          await rolesRow.click();
          await page.waitForTimeout(700);
          const sub = await page.locator('.svh-row').filter({ hasText: 'Moderatör' }).first().innerText();
          check(/6 üye/.test(sub) && /6 izin/.test(sub), `${tag}: role row "${sub.replace(/\n/g, ' ')}"`);
          await shot(page, `${tag}-1-list`);
          await page.locator('.svh-row').filter({ hasText: 'Moderatör' }).first().click();
          await page.waitForTimeout(600);
          const tg = page.locator('.svh-row[aria-label="Zaman aşımı uygula"]');
          await tg.click();
          await page.locator('.svh-row[aria-label="Üyelerin sesini kapat"]').click();
          check(await visible(page.locator('[data-testid="ph-unsaved"]'), 2000), `${tag}: no unsaved bar`);
          await page.waitForTimeout(300);
          await shot(page, `${tag}-2-perms`);
          await page.locator('.svh-row[aria-label="Yönetici"]').scrollIntoViewIfNeeded();
          await page.locator('.svh-row[aria-label="Yönetici"]').click();
          check(await visible(page.locator('[data-testid="ph-admin-sheet"]'), 2000), `${tag}: no Yönetici sheet`);
          await page.waitForTimeout(500);
          await shot(page, `${tag}-3-admin`);
          await page.locator('[data-testid="ph-admin-confirm"]').click();
          await page.waitForTimeout(400);
          const before = state.calls.length;
          await page.locator('[data-testid="ph-unsaved"] .rv2h-ubar-save').click();
          await page.waitForTimeout(700);
          const patch = state.calls.slice(before).find((c) => c.m === 'PATCH');
          check(patch && patch.body.permissions.ADMINISTRATOR === true && patch.body.permissions.MODERATE_MEMBERS === true && patch.body.permissions.BAN_MEMBERS === false, `${tag}: PATCH ${JSON.stringify(patch?.body?.permissions)}`);
        } else fails.push(`${tag}: no Roller row in the settings list`);
      } else fails.push(`${tag}: app did not open`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close?.();
  }
  const real = errors.filter((e) => !/ResizeObserver|socket|WebSocket|Failed to fetch|NetworkError/i.test(e));
  for (const e of real) fails.push(`page error: ${e}`);
  console.log(`shots in ${OUT}: ${log.join(', ')}`);
  if (fails.length) {
    console.error(`rolesV2.e2e: ${fails.length} failed`);
    for (const f of fails) console.error('  FAIL ' + f);
    process.exit(1);
  }
  console.log('rolesV2.e2e: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
