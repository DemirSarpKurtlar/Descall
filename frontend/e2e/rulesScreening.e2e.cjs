'use strict';

/**
 * Server rules screening, owner pick draft A "Kapıda kabul" (docs/design/rules-screening/draft-a.*)
 * in the real built app against the local mock backend (perf/mockBackend.cjs + the rules routes
 * below). Every other URL is aborted, so nothing leaves the machine. Synthetic data only.
 *
 * Desktop web 1440x900:
 *   1. dark: a member who joined with screening on opens a channel: the rules card is in the
 *      middle, focus is on the checkbox (no text field), Esc = "Şimdilik sadece oku";
 *   2. light: the composer is the lock bar ("Yazmak için kuralları kabul et."), the header pill
 *      shows, a voice row shows the lock hint, a reaction tap opens the card again;
 *   3. dark: checkbox by keyboard (Space), "Kabul ediyorum": the card closes, the composer is
 *      back, the "Sadece sen görüyorsun" line and the welcome toast show, the POST carried the
 *      version;
 *   4. dark: owner opens Kurallar from the server menu (Server Settings › Kurallar): switch, numbered rows, KABUL DURUMU,
 *      save choice; "Herkes yeniden kabul etsin" asks first and names the count; "Üye gibi önizle";
 *   5. geometry (owner bug report): in every card each number badge is centred on the FIRST line
 *      of its rule title (also when the title wraps: 15 rules with long Turkish and German titles),
 *      every badge has the same size and the same left edge; the settings rows too.
 * iPhone 390x844: the card is a bottom sheet (geometry again), "Şimdilik sadece oku" leaves the
 * locked capsule.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/rulesScreening.e2e.cjs [--dist=dist-e2e] [--out=/tmp/rules-e2e] [--shots=../docs/design/rules-screening]
 * `--shots` also copies the reference screens as built-*.png.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-rules-e2e');
const SHOTS = args.shots ? path.resolve(args.shots) : null;
const PORT = Number(args.port || 5361);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/* ---------------- fixtures ---------------- */

const ME = mock.ME;
const people = mock.FRIENDS.slice(0, 6);
const sender = (u) => ({ id: u.id, username: u.username, display_name: u.displayName, displayName: u.displayName, avatar_url: null });
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

const RULES = [
  { id: 'r001', title: 'Saygılı ol', detail: 'Hakaret, nefret söylemi ve kişisel saldırı yok. Fikirleri eleştir, kişileri değil.' },
  { id: 'r002', title: 'Spam ve reklam yok', detail: 'Davet linki, reklam ve tekrar eden mesaj paylaşma. Tanıtım için #kendini-tanıt var.' },
  { id: 'r003', title: 'Doğru kanalı kullan', detail: 'Kod soruları #yardım kanalına, gündelik sohbet #genel kanalına.' },
  { id: 'r004', title: 'Kişisel bilgi paylaşma', detail: 'Kendinin ya da başkasının adres, telefon ve şifre bilgisini yazma.' },
  { id: 'r005', title: 'Yöneticileri dinle', detail: 'Uyarı alırsan kanalda tartışma, bir yöneticiye özelden yaz.' },
];
const LONG_TITLES = [
  'Başkalarının kişisel bilgilerini, fotoğraflarını ve konumlarını izinsiz paylaşma',
  'Keine Werbung, Einladungslinks oder Eigenwerbung ohne Erlaubnis der Moderatoren',
  'Datenschutzgrundverordnungskonforme Kommunikation ist hier selbstverständlich',
  'Kısa kural',
  'Sesli kanallarda başkalarının sözünü kesme, mikrofonunu gereksiz yere açık bırakma',
  'Spoiler içeren mesajları işaretle',
  'Verbreite keine Falschinformationen über Gesundheit, Wahlen oder Notfälle',
  'Yaş sınırına uy',
  'Hesap satışı, takas ve dolandırıcılık girişimleri kalıcı yasakla sonuçlanır',
  'Sei freundlich zu Neuankömmlingen und hilf ihnen, sich zurechtzufinden',
  'Botları ve otomatik mesaj araçlarını yalnızca yöneticilerin izin verdiği kanallarda kullan',
  'Telif hakkı',
  'Rahatsız edici, şiddet içeren ya da müstehcen içerik paylaşma, link olarak bile gönderme',
  'Benutzernamen und Profilbilder müssen jugendfrei und respektvoll gewählt werden',
  'Kurallar her zaman geçerlidir, sunucu menüsünden yeniden okuyabilirsin',
];
const LONG_RULES = LONG_TITLES.map((title, i) => ({ id: `q${String(i + 1).padStart(3, '0')}`, title: title.slice(0, 80), detail: i % 3 === 0 ? '' : 'Ayrıntı satırı: bu kural tüm kanallarda geçerlidir ve tekrarında uyarı verilir.' }));
const rulesText = (list) => list.map((r, i) => `${i + 1}. ${r.title}${r.detail ? `: ${r.detail}` : ''}`).join('\n');

const MEMBER_FLAGS = { VIEW_CHANNEL: true, SEND_MESSAGES: true, READ_MESSAGE_HISTORY: true, ADD_REACTIONS: true, CONNECT: true, SPEAK: true, ATTACH_FILES: true, EMBED_LINKS: true };
const OWNER_FLAGS = { ADMINISTRATOR: true, VIEW_CHANNEL: true, SEND_MESSAGES: true, MANAGE_CHANNELS: true, MANAGE_GUILD: true, KICK_MEMBERS: true };

function makeServer(id, name, { owner = false, rules = RULES, pending = true, members = 134 } = {}) {
  const ch = (n, cname, type, parentId, pos) => ({ id: `${id}-${n}`, serverId: id, name: cname, type, position: pos, parentId, topic: null, slowmodeSeconds: 0, nsfw: false });
  const channels = [
    ch('cat-info', 'BİLGİ', 'category', null, 0),
    ch('kurallar', 'kurallar', 'text', `${id}-cat-info`, 1),
    ch('duyurular', 'duyurular', 'announcement', `${id}-cat-info`, 2),
    ch('cat-chat', 'SOHBET', 'category', null, 3),
    ch('genel', 'genel', 'text', `${id}-cat-chat`, 4),
    ch('yardim', 'yardım', 'text', `${id}-cat-chat`, 5),
    ch('tanit', 'kendini-tanıt', 'text', `${id}-cat-chat`, 6),
    ch('cat-voice', 'SES', 'category', null, 7),
    ch('oda', 'Sohbet odası', 'voice', `${id}-cat-voice`, 8),
    ch('oyun', 'Oyun', 'voice', `${id}-cat-voice`, 9),
  ];
  channels.find((c) => c.name === 'genel').topic = 'Gündelik sohbet, kod dışı her şey';
  return {
    id, name, iconUrl: null, ownerId: owner ? ME.id : people[5].id, isOwner: owner, memberCount: members, listPosition: 0,
    notificationLevel: 'all', channels, permissionsLoaded: true,
    roles: [{ id: `${id}-everyone`, name: '@everyone', isEveryone: true, permissions: '0', position: 0 }],
    myPermissions: owner ? { bits: '8', isOwner: true, flags: OWNER_FLAGS, highestPosition: 99 } : { bits: '3214400', isOwner: false, flags: MEMBER_FLAGS, highestPosition: 0 },
    communityEnabled: true, rules, rulesText: rulesText(rules), rulesVersion: 3, rulesScreening: true, rulesUpdatedAt: ago(600),
    rulesPending: owner ? false : pending, rulesAcceptedAt: null, rulesAcceptedVersion: null,
  };
}

const SID = 's-rsc-kahve';
const LONG_SID = 's-rsc-uzun';
const OWN_SID = 's-rsc-sahip';
const state = {
  servers: {
    [SID]: makeServer(SID, 'Kahve ve Kod'),
    [LONG_SID]: makeServer(LONG_SID, 'Lange Regeln Kulübü', { rules: LONG_RULES }),
    [OWN_SID]: makeServer(OWN_SID, 'Kahve ve Kod Ekibi', { owner: true, members: 135 }),
  },
  accepts: [],
  saves: [],
};
const chan = (sid, n) => `${sid}-${n}`;
const msg = (sid, id, who, content, minAgo, extra = {}) => ({ id, server_id: sid, channel_id: chan(sid, 'genel'), sender_id: who.id, sender: sender(who), content, media_url: null, media_type: null, created_at: ago(minAgo), reactions: [], ...extra });
const messages = (sid) => [
  msg(sid, `${sid}-m1`, people[1], "Akşam canlı kod oturumu var, 21:00'de Sohbet odası kanalında buluşuyoruz.", 40),
  msg(sid, `${sid}-m2`, people[2], 'Ben de geliyorum. React 19 geçişini konuşalım mı?', 36, {
    reactions: [0, 1, 3, 4].map((i) => ({ emoji: '👍', userId: people[i].id, username: people[i].username, messageId: `${sid}-m2` })).concat([1, 3].map((i) => ({ emoji: '❤️', userId: people[i].id, username: people[i].username, messageId: `${sid}-m2` }))),
  }),
  msg(sid, `${sid}-m3`, people[3], 'Yeni gelenler hoş geldiniz. Takıldığınız yerleri #yardım kanalına yazabilirsiniz.', 28),
];
const pendingPeople = [
  { user: { id: people[3].id, username: people[3].username, displayName: 'Deniz', avatarUrl: null }, joinedAt: ago(12), acceptedAt: null, pending: true },
  { user: { id: people[4].id, username: people[4].username, displayName: 'Elif', avatarUrl: null }, joinedAt: ago(60), acceptedAt: null, pending: true },
  { user: { id: people[5].id, username: people[5].username, displayName: 'Burak', avatarUrl: null }, joinedAt: ago(180), acceptedAt: null, pending: true },
];
const acceptedPeople = people.slice(0, 3).map((u, i) => ({ user: { id: u.id, username: u.username, displayName: u.displayName, avatarUrl: null }, joinedAt: ago(3000), acceptedAt: ago(200 + i * 60), acceptedVersion: 3, pending: false }));

function extraApi(p, method, q) {
  if (/\/api\/servers\/my$/.test(p)) {
    const own = Object.values(state.servers);
    return { servers: [...own, ...mock.SERVERS.slice(1, 4)], ownedCount: 1, maxOwned: 100 };
  }
  let m = p.match(/^\/api\/servers\/(s-rsc-[a-z]+)$/);
  if (m) return { server: state.servers[m[1]] };
  m = p.match(/^\/api\/servers\/(s-rsc-[a-z]+)\/channels\/([^/]+)\/messages$/);
  if (m) return { messages: m[2] === chan(m[1], 'genel') ? messages(m[1]) : [], hasMore: false, reactionsIncluded: true };
  m = p.match(/^\/api\/servers\/(s-rsc-[a-z]+)\/accept-rules$/);
  if (m && method === 'POST') {
    state.accepts.push(m[1]);
    const s = state.servers[m[1]];
    s.rulesPending = false;
    s.rulesAcceptedAt = new Date().toISOString();
    s.rulesAcceptedVersion = s.rulesVersion;
    return { serverId: m[1], rulesAcceptedAt: s.rulesAcceptedAt, rulesAcceptedVersion: s.rulesVersion, rulesPending: false, communityEnabled: true, hasRules: true };
  }
  m = p.match(/^\/api\/servers\/(s-rsc-[a-z]+)\/rules\/acceptance$/);
  if (m) {
    const status = q.get('status') || 'pending';
    return { ready: true, status, counts: { accepted: 128, pending: 6 }, items: status === 'accepted' ? acceptedPeople : pendingPeople, nextCursor: null };
  }
  m = p.match(/^\/api\/servers\/(s-rsc-[a-z]+)\/rules$/);
  if (m) {
    const s = state.servers[m[1]];
    if (method === 'PUT') state.saves.push(m[1]);
    return { ready: true, rules: s.rules, rulesText: s.rulesText, screening: s.rulesScreening, version: s.rulesVersion, updatedAt: s.rulesUpdatedAt, reacceptCount: 128 };
  }
  return undefined;
}

/* ---------------- geometry ---------------- */

/** Badge vs first title line, per rule, measured in the page. */
const measureRules = (page, root) => page.evaluate((sel) => {
  const out = [];
  for (const li of document.querySelectorAll(`${sel} .rsc-rule`)) {
    const n = li.querySelector('.rsc-num').getBoundingClientRect();
    const t = li.querySelector('.rsc-rule-title');
    const tr = t.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(t).lineHeight);
    let glyph = null;
    const tn = t.firstChild;
    if (tn && tn.nodeType === 3 && tn.length) {
      const r = document.createRange();
      r.setStart(tn, 0); r.setEnd(tn, 1);
      const g = r.getClientRects()[0];
      if (g) glyph = { top: g.top, bottom: g.bottom };
    }
    out.push({ x: n.left, y: n.top, w: n.width, h: n.height, top: tr.top, lh, lines: Math.round(tr.height / lh), glyph, title: t.textContent.slice(0, 30) });
  }
  return out;
}, root);

function checkGeometry(rows, label, fails, { expectWrap = false, expectCount = null } = {}) {
  if (!rows.length) { fails.push(`${label}: no rules measured`); return; }
  if (expectCount != null && rows.length !== expectCount) fails.push(`${label}: ${rows.length} rules, expected ${expectCount}`);
  const w0 = rows[0].w; const h0 = rows[0].h; const x0 = rows[0].x;
  let wrapped = 0;
  rows.forEach((r, i) => {
    const centre = r.y + r.h / 2;
    const lineTop = r.top;
    const lineBottom = r.top + r.lh;
    const lineCentre = r.top + r.lh / 2;
    if (Math.abs(r.w - w0) > 0.5 || Math.abs(r.h - h0) > 0.5) fails.push(`${label} rule ${i + 1}: badge ${r.w}x${r.h}, first ${w0}x${h0}`);
    if (Math.abs(r.x - x0) > 0.5) fails.push(`${label} rule ${i + 1}: badge left ${r.x}, first ${x0}`);
    if (!(centre >= lineTop && centre <= lineBottom)) fails.push(`${label} rule ${i + 1} ("${r.title}"): badge centre ${centre.toFixed(1)} outside the first line ${lineTop.toFixed(1)}-${lineBottom.toFixed(1)}`);
    if (Math.abs(centre - lineCentre) > 1.5) fails.push(`${label} rule ${i + 1} ("${r.title}"): badge centre ${centre.toFixed(1)} vs first line centre ${lineCentre.toFixed(1)}`);
    if (r.glyph) {
      const gc = (r.glyph.top + r.glyph.bottom) / 2;
      if (!(gc >= r.y && gc <= r.y + r.h)) fails.push(`${label} rule ${i + 1}: first letter centre ${gc.toFixed(1)} outside the badge ${r.y.toFixed(1)}-${(r.y + r.h).toFixed(1)}`);
    }
    if (r.lines >= 2) wrapped += 1;
  });
  if (expectWrap && !wrapped) fails.push(`${label}: no title wrapped, the wrap case was not measured`);
  return wrapped;
}

/* ---------------- run ---------------- */

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT, extraApi });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const errors = [];
  const shots = [];
  const notes = [];

  const newCtx = async (opts, theme) => {
    const ctx = await browser.newContext({ ...opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme, permissions: ['notifications'] });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (/^(data|blob):/.test(url) || url.startsWith(baseUrl)) return r.continue();
      return r.abort();
    });
    await ctx.addInitScript(([api, me, th]) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall_theme', th);
    }, [baseUrl, ME, theme]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    return { ctx, page };
  };
  const setTheme = (page, theme) => page.evaluate((t) => {
    const r = document.documentElement;
    r.setAttribute('data-theme', t);
    r.classList.toggle('theme-light', t === 'light');
    r.setAttribute('data-palette', t);
  }, theme);
  const noSplash = (page) => page.waitForFunction(() => !document.querySelector('#boot-splash, .boot-splash, [data-boot-splash]'), null, { timeout: 15000 }).catch(() => {});
  const shot = async (page, name, ref) => {
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    shots.push(file);
    if (SHOTS && ref) fs.copyFileSync(file, path.join(SHOTS, `built-${ref}.png`));
  };
  const check = (ok, label) => { if (!ok) fails.push(label); };
  const visible = (loc, timeout = 8000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
  const gone = (loc, timeout = 5000) => loc.first().waitFor({ state: 'hidden', timeout }).then(() => true, () => false);
  const open = async (page, sid, theme, ready = '.server-channel-list, .channel-list, [data-testid="rsc-card"]') => {
    await page.goto(`${baseUrl}/servers/${sid}/${chan(sid, 'genel')}`, { waitUntil: 'load' });
    await noSplash(page);
    await setTheme(page, theme);
    await page.locator(ready).first().waitFor({ state: 'visible', timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(700);
  };
  const focusInText = (page) => page.evaluate(() => {
    const a = document.activeElement;
    return Boolean(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable));
  });

  try {
    /* 1 + 3: desktop dark, member: card, Esc, accept */
    {
      const tag = 'desktop-dark';
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, 'dark');
      await open(page, SID, 'dark');
      const card = page.locator('[data-testid="rsc-card"]');
      check(await visible(card, 20000), `${tag} 1: the rules card did not open after joining`);
      check((await page.locator('[data-testid="rsc-card"] .rsc-rule').count()) === 5, `${tag} 1: card does not list 5 rules`);
      check(!(await focusInText(page)), `${tag} 1: a text field has focus`);
      const focusIsCheck = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'rsc-check');
      check(focusIsCheck, `${tag} 1: focus is not on the checkbox`);
      check(await page.locator('[data-testid="rsc-accept"]').isDisabled(), `${tag} 1: accept is enabled before the checkbox`);
      checkGeometry(await measureRules(page, '[data-testid="rsc-card"]'), `${tag} card`, fails, { expectCount: 5 });
      await page.waitForTimeout(300);
      await shot(page, `${tag}-card`, 'card-desktop-dark');
      // Esc = "Şimdilik sadece oku"
      await page.keyboard.press('Escape');
      check(await gone(card), `${tag} 1: Esc did not close the card`);
      check(await visible(page.locator('[data-testid="rsc-lockbar"]')), `${tag} 1: no lock bar after "Şimdilik sadece oku"`);
      check((await page.locator('.message-composer').count()) === 0, `${tag} 1: the composer is still there while locked`);
      check(await visible(page.locator('[data-testid="rsc-pill"]')), `${tag} 1: no header pill`);
      // the lock bar opens the card again; keyboard checkbox + accept
      await page.locator('[data-testid="rsc-open"]').click();
      check(await visible(card), `${tag} 3: "Kuralları aç" did not open the card`);
      await page.waitForTimeout(250);
      await page.locator('[data-testid="rsc-check"]').focus();
      await page.keyboard.press('Space');
      check((await page.locator('[data-testid="rsc-check"]').getAttribute('aria-checked')) === 'true', `${tag} 3: Space did not tick the checkbox`);
      check(!(await page.locator('[data-testid="rsc-accept"]').isDisabled()), `${tag} 3: accept stays disabled after the checkbox`);
      await page.locator('[data-testid="rsc-accept"]').click();
      check(await gone(card), `${tag} 3: the card did not close after accepting`);
      check(state.accepts.includes(SID), `${tag} 3: no accept request`);
      check(await visible(page.locator('.message-composer')), `${tag} 3: the composer did not come back`);
      check(await visible(page.locator('[data-testid="rsc-done-line"]')), `${tag} 3: no "Sadece sen görüyorsun" line`);
      check(await visible(page.locator('[data-testid="rsc-toast"]')), `${tag} 3: no welcome toast`);
      check((await page.locator('[data-testid="rsc-pill"]').count()) === 0, `${tag} 3: the pill is still there`);
      await page.waitForTimeout(400);
      await shot(page, `${tag}-accepted`, 'accepted-desktop-dark');
      // 5: 15 long rules (Turkish + German, wrapping)
      await open(page, LONG_SID, 'dark');
      if (await visible(card, 15000)) {
        await page.waitForTimeout(300);
        const rows = await measureRules(page, '[data-testid="rsc-card"]');
        const wrapped = checkGeometry(rows, `${tag} long`, fails, { expectWrap: true, expectCount: 15 });
        notes.push(`${tag} long rules: ${rows.length} measured, ${wrapped} wrapped`);
        await shot(page, `${tag}-long`, null);
        // scroll to the end and measure again
        await page.locator('.rsc-card-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
        await page.waitForTimeout(150);
        checkGeometry(await measureRules(page, '[data-testid="rsc-card"]'), `${tag} long scrolled`, fails, { expectCount: 15 });
        await shot(page, `${tag}-long-end`, null);
      } else fails.push(`${tag} 5: the long-rules card did not open`);
      await ctx.close();
    }

    /* 2: desktop light, member (fresh server state): locked composer, pill, voice hint, reaction */
    {
      const tag = 'desktop-light';
      Object.assign(state.servers[SID], { rulesPending: true, rulesAcceptedAt: null });
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, 'light');
      await open(page, SID, 'light');
      const card = page.locator('[data-testid="rsc-card"]');
      if (await visible(card, 20000)) {
        checkGeometry(await measureRules(page, '[data-testid="rsc-card"]'), `${tag} card`, fails, { expectCount: 5 });
        await shot(page, `${tag}-card`, 'card-desktop-light');
        await page.locator('[data-testid="rsc-later"]').click();
      } else fails.push(`${tag}: the rules card did not open`);
      check(await gone(card), `${tag}: "Şimdilik sadece oku" did not close the card`);
      check(await visible(page.locator('[data-testid="rsc-lockbar"]')), `${tag}: no lock bar`);
      check(await visible(page.locator('[data-testid="rsc-pill"]')), `${tag}: no header pill`);
      const voice = page.locator('.server-channel-item, .channel-row, [data-channel-id]').filter({ hasText: 'Sohbet odası' }).first();
      if (await visible(voice, 4000)) {
        await voice.click();
        check(await visible(page.locator('[data-testid="rsc-voice-hint"]')), `${tag}: no voice lock hint`);
      } else fails.push(`${tag}: voice row not found`);
      await page.mouse.move(700, 400);
      await page.waitForTimeout(300);
      await shot(page, `${tag}-locked`, 'locked-desktop-light');
      // a reaction tap opens the card instead of sending
      const chip = page.locator('.reaction-chip').first();
      if (await visible(chip, 4000)) {
        await chip.click();
        check(await visible(card), `${tag}: a reaction tap did not open the rules card`);
        await page.keyboard.press('Escape');
      } else fails.push(`${tag}: no reaction chip`);
      await ctx.close();
    }

    /* 4: desktop dark, owner settings */
    {
      const tag = 'desktop-dark-owner';
      const { ctx, page } = await newCtx({ viewport: { width: 1440, height: 900 } }, 'dark');
      await open(page, OWN_SID, 'dark');
      check((await page.locator('[data-testid="rsc-card"]').count()) === 0, `${tag}: the owner got the rules card`);
      check((await page.locator('[data-testid="rsc-lockbar"]').count()) === 0, `${tag}: the owner is locked`);
      // Server menu v2: the name opens the header menu; "Kurallar" opens Server Settings › Kurallar.
      await page.locator('[data-testid="smv2-title"]').first().click().catch(() => fails.push(`${tag}: no server menu button`));
      const item = page.locator('.ctxm.smv2-menu [data-ctxm-id="rules"]').first();
      if (await visible(item, 5000)) {
        await item.click();
        const desk = page.locator('[data-testid="smv2-desk"] [data-testid="rsc-pane"]');
        check(await visible(desk), `${tag}: the rules settings did not open`);
        check(await page.locator('[data-testid="smv2-desk"] [data-smv2-page="ru"].is-on').count() === 1, `${tag}: Kurallar is not the selected settings page`);
        check(!(await focusInText(page)), `${tag}: a text field has focus on open`);
        check((await page.locator('[data-testid="rsc-switch"]').getAttribute('aria-checked')) === 'true', `${tag}: switch is not on`);
        check((await page.locator('[data-testid="rsc-edit-row"]').count()) === 5, `${tag}: not 5 rule rows`);
        check(await visible(page.locator('[data-testid="rsc-acceptance"]')), `${tag}: no acceptance card`);
        check(((await page.locator('[data-testid="rsc-acceptance"]').textContent()) || '').includes('128'), `${tag}: acceptance count missing`);
        // settings rows: number badge centred on the title field
        const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="rsc-edit-row"]')].map((li) => {
          const n = li.querySelector('.rsc-num').getBoundingClientRect();
          const t = li.querySelector('.rsc-in-title').getBoundingClientRect();
          return { d: Math.abs((n.top + n.height / 2) - (t.top + t.height / 2)), x: n.left };
        }));
        rows.forEach((r, i) => { if (r.d > 1.5) fails.push(`${tag}: settings row ${i + 1} badge off its title by ${r.d.toFixed(1)}px`); });
        if (rows.some((r) => Math.abs(r.x - rows[0].x) > 0.5)) fails.push(`${tag}: settings badges not in one column`);
        await page.mouse.move(10, 890);
        await page.waitForTimeout(300);
        await shot(page, `${tag}-settings`, 'settings-desktop-dark');
        // keyboard sort: ArrowDown on the first grip moves rule 1 down
        await page.locator('.rsc-grip').first().focus();
        await page.keyboard.press('ArrowDown');
        const first = await page.locator('.rsc-in-title').first().inputValue();
        check(first === 'Spam ve reklam yok', `${tag}: ArrowDown on the grip did not move the rule (first is "${first}")`);
        await page.keyboard.press('ArrowUp');
        // "Herkes yeniden kabul etsin" asks first and names the count
        await page.locator('[data-testid="rsc-reaccept"]').click();
        await page.locator('[data-testid="rsc-save"]').click();
        const confirm = page.locator('.g-alert, .conv-confirm-card, [role="alertdialog"]');
        if (await visible(confirm, 4000)) {
          const txt = (await confirm.first().textContent()) || '';
          check(txt.includes('128'), `${tag}: the re-accept confirm does not name the count (${txt.slice(0, 120)})`);
          await page.waitForTimeout(450);
          await shot(page, `${tag}-reaccept`, null);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(250);
          check(!state.saves.includes(OWN_SID), `${tag}: cancelling the confirm still saved`);
        } else fails.push(`${tag}: "Herkes yeniden kabul etsin" saved without asking`);
        await page.locator('[data-testid="rsc-onlynew"]').click().catch(() => {});
        // "Üye gibi önizle"
        await page.locator('[data-testid="rsc-preview"]').click();
        const prev = page.locator('[data-testid="rsc-card"]');
        check(await visible(prev), `${tag}: preview did not open the card`);
        if (await prev.isVisible().catch(() => false)) {
          checkGeometry(await measureRules(page, '[data-testid="rsc-card"]'), `${tag} preview`, fails, { expectCount: 5 });
          await page.keyboard.press('Escape');
        }
      } else fails.push(`${tag}: no "Kurallar" in the server menu`);
      await ctx.close();
    }

    /* iPhone */
    {
      const tag = 'iphone';
      Object.assign(state.servers[SID], { rulesPending: true, rulesAcceptedAt: null });
      const { ctx, page } = await newCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, 'dark');
      await open(page, SID, 'dark');
      const card = page.locator('[data-testid="rsc-card"]');
      if (await visible(card, 20000)) {
        check(await card.evaluate((el) => el.classList.contains('is-sheet')), `${tag}: the card is not a bottom sheet`);
        checkGeometry(await measureRules(page, '[data-testid="rsc-card"]'), `${tag} sheet`, fails, { expectCount: 5 });
        check(!(await focusInText(page)), `${tag}: a text field has focus`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-sheet`, 'iphone-sheet');
        await page.locator('[data-testid="rsc-later"]').click();
        check(await gone(card), `${tag}: "Şimdilik sadece oku" did not close the sheet`);
        const bar = page.locator('[data-testid="rsc-lockbar"]');
        check(await visible(bar), `${tag}: no locked capsule`);
        await page.waitForTimeout(400);
        await shot(page, `${tag}-locked`, 'iphone-locked');
        // 15 long rules on the phone
        await open(page, LONG_SID, 'dark');
        if (await visible(card, 15000)) {
          await page.waitForTimeout(400);
          const wrapped = checkGeometry(await measureRules(page, '[data-testid="rsc-card"]'), `${tag} long`, fails, { expectWrap: true, expectCount: 15 });
          notes.push(`${tag} long rules wrapped: ${wrapped}`);
          await shot(page, `${tag}-long`, null);
        } else fails.push(`${tag}: the long-rules sheet did not open`);
      } else fails.push(`${tag}: the rules sheet did not open`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }

  const relevant = errors.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|Load failed/i.test(e));
  if (relevant.length) fails.push(...relevant.map((e) => `page error: ${e}`));
  console.log(`shots: ${shots.join(', ')}`);
  if (notes.length) console.log(notes.join('\n'));
  const real = fails.filter(Boolean);
  if (real.length) {
    console.error(`rulesScreening e2e: ${real.length} problem(s)\n - ${real.join('\n - ')}`);
    process.exit(1);
  }
  console.log('rulesScreening e2e ok');
}

main().catch((err) => { console.error(err); process.exit(1); });
