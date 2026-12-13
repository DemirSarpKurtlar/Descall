'use strict';

/**
 * Deterministic data for the desktop navigation harness (e2e/deskNav/run.cjs), mirroring
 * docs/design/desktop-nav/draft-a.png / draft-a-server.png exactly: who is in the list, in
 * which order, with which state, which servers sit on the rail and what Kamp Ateşi holds.
 *
 * Everything is delivered the way the app really receives it:
 *   - REST (answered by run.cjs): /auth/me, /friends, /dm/previews, /groups/my,
 *     /api/notify-prefs, /api/dm-streaks, /api/onboarding/state, /api/servers/* (the REAL
 *     servers router on a fake Supabase seeded with `supabaseSeed`, plus /me/unread and the
 *     events list answered here), /api/servers/:id/events;
 *   - socket (run.cjs's Socket.IO stand-in): connected, friend:list, friend:requests,
 *     users:update (presence: online / idle / dnd, Burak offline), sync:state (DM unread,
 *     previews, last activity, dmPrefs pinned / muted), group:call:active-banner (Akşam Ekibi
 *     live, 3 of 4), typing:update (Zeynep, repeated), server:voice:states (answer to
 *     server:voice:subscribe), mention:received (Kamp Ateşi #kamp-planı x3, Müzik Odası x1);
 *   - localStorage: the saved draft for Can Demir (lib/messageDrafts.js key), the notify-prefs
 *     cache (lib/notifyPrefs.js) is filled from /api/notify-prefs by the app itself.
 * Where the app has no field yet (a voice note's length in the list preview, a speaking /
 * streaming flag on a voice member, a group pin, a server mention count) the data carries an
 * extra, clearly named field next to what the app reads today: `lastMessageType` /
 * `lastVoiceSec` on friend rows and preview entries, `speaking` / `isScreenSharing` on voice
 * members, `pinned` / `muted` on group rows; mentions also arrive as mention:received.
 *
 * Variants: "first-day" (account 1 day old, first-day plan active, 2/5 steps, 60 DesCoin) and
 * "ended" (account 30 days old, plan window over: /api/onboarding/state answers inWindow:false).
 */

const MIN = 60000;
const DAY = 86400000;
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S = (n) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const C = (n) => `31000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const G = (n) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F = (n) => `33000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const iso = (t) => new Date(t).toISOString();

// ---- people -------------------------------------------------------------------------------
// presence: online | idle | dnd | offline (offline = not in the users:update roster).
const PEOPLE = {
  deniz: { n: 1, username: 'deniz', displayName: 'Deniz', presence: 'online' },
  mert: { n: 2, username: 'mert.aydin', displayName: 'Mert Aydın', presence: 'online' },
  zeynep: { n: 3, username: 'zeynep.kaya', displayName: 'Zeynep Kaya', presence: 'online' },
  elif: { n: 4, username: 'elif.sahin', displayName: 'Elif Şahin', presence: 'idle' },
  can: { n: 5, username: 'can.demir', displayName: 'Can Demir', presence: 'dnd' },
  burak: { n: 6, username: 'burak.tan', displayName: 'Burak Tan', presence: 'offline' },
  ece: { n: 7, username: 'ece.yildiz', displayName: 'Ece Yıldız', presence: 'online' },
  arda: { n: 8, username: 'arda.koc', displayName: 'Arda Koç', presence: 'online' },
  selin: { n: 9, username: 'selin.oz', displayName: 'Selin Öz', presence: 'online' },
  onur: { n: 10, username: 'onur.cinar', displayName: 'Onur Çınar', presence: 'online' },
  kaan: { n: 11, username: 'kaan.dogan', displayName: 'Kaan Doğan', presence: 'online' },
  // The two pending friend requests.
  defne: { n: 12, username: 'defne.ak', displayName: 'Defne Ak', presence: 'online' },
  emre: { n: 13, username: 'emre.sen', displayName: 'Emre Şen', presence: 'offline' },
};
for (const [key, p] of Object.entries(PEOPLE)) {
  p.key = key;
  p.id = U(p.n);
}
// Kamp Ateşi has 42 members, 38 of them online (the server header pill).
const CAMPERS = Array.from({ length: 31 }, (_, i) => ({ key: `kampci${i + 1}`, n: 100 + i, id: U(100 + i), username: `kampci${i + 1}`, displayName: `Kampçı ${i + 1}`, presence: i < 27 ? 'online' : 'offline' }));

const ME = PEOPLE.deniz;
const FRIENDS = ['mert', 'zeynep', 'elif', 'can', 'burak', 'ece', 'arda', 'selin', 'onur', 'kaan'].map((k) => PEOPLE[k]);
const REQUESTS = [PEOPLE.defne, PEOPLE.emre];

const pub = (p) => ({ id: p.id, username: p.username, displayName: p.displayName, display_name: p.displayName, avatarUrl: null, avatar_url: null });

// ---- conversations ------------------------------------------------------------------------
// In the draft's order. `ago` = minutes since the last activity; pinned rows are OLDER than
// the next unpinned ones on purpose, so "pinned first, then last activity" is really tested.
const CONVERSATIONS = [
  { kind: 'dm', who: 'mert', pinned: true, unread: 2, ago: 14, last: 'Akşam girelim mi?' },
  { kind: 'group', id: G(1), name: 'Akşam Ekibi', pinned: true, unread: 0, ago: 18, members: ['deniz', 'mert', 'zeynep', 'ece'], last: 'Mert: 21:00 gibi buradayım', voice: { participants: ['zeynep', 'ece', 'deniz'], startedAgo: 18 } },
  { kind: 'dm', who: 'zeynep', unread: 0, ago: 2, last: 'Tamamdır, birazdan yazarım', typing: true, streak: 4 },
  { kind: 'group', id: G(2), name: 'Ders Grubu 11-B', muted: true, unread: 14, ago: 6, members: ['deniz', 'selin', 'zeynep', 'burak', 'kaan', 'onur'], last: "Selin: Yarın 10'da kütüphane" },
  { kind: 'dm', who: 'elif', unread: 1, ago: 9, last: '📷 Photo', lastMessageType: 'image' },
  { kind: 'group', id: G(3), name: 'Kampüs Ağı', unread: 5, ago: 15, members: ['deniz', 'onur', 'selin', 'arda', 'kaan', 'mert', 'elif'], last: 'Onur: @Deniz anketi gördün mü?' },
  { kind: 'dm', who: 'can', unread: 0, ago: 30, last: 'Linki sonra atarım', draft: 'o linki atar mısın' },
  { kind: 'dm', who: 'burak', unread: 0, ago: 55, last: 'Tamam, yarın konuşuruz' },
  { kind: 'dm', who: 'ece', unread: 0, ago: 80, last: '🎤 Voice message', lastMessageType: 'voice', lastVoiceSec: 24, streak: 31 },
  { kind: 'group', id: G(4), name: 'Kamp Planı', unread: 0, ago: 130, members: ['deniz', 'arda', 'kaan', 'onur', 'ece'], last: 'Arda: çadırları kim getiriyor?' },
  { kind: 'dm', who: 'arda', unread: 0, ago: 200, last: 'Selam, sunucuda görmüştüm seni' },
];
const nameOf = (c) => (c.kind === 'dm' ? PEOPLE[c.who].displayName : c.name);
/** The merged list order the new home column must show: pinned first, then last activity. */
const EXPECTED_ORDER = [...CONVERSATIONS]
  .sort((a, b) => (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || (a.ago - b.ago))
  .map(nameOf);
// Sanity: the draft's own order is exactly that rule.
if (EXPECTED_ORDER.join('|') !== CONVERSATIONS.map(nameOf).join('|')) throw new Error('fixtures: conversation order does not follow pinned-first, last-activity');

// ---- servers ------------------------------------------------------------------------------
const SRV = {
  topluluk: S(1), kamp: S(2), mc: S(3), ns: S(4), mo: S(5), yazilim: S(6), ders: S(7), muzik: S(8),
};
const FOLDER_OYUN = F(1);
const CH = {
  // Kamp Ateşi
  catBilgi: C(1), duyurular: C(2), kurallar: C(3),
  catSohbet: C(4), genel: C(5), kampPlani: C(6), fotograflar: C(7), yemek: C(8),
  catSes: C(9), atesBasi: C(10), muzikKosesi: C(11),
  // one text channel per other server
  toplulukGenel: C(20), mcGenel: C(21), nsGenel: C(22), moGenel: C(23), yazilimGenel: C(24), dersGenel: C(25), muzikGenel: C(26),
  // a voice channel for the others (so they look like real servers)
  toplulukSes: C(30),
};
// Rail order (list_position): Topluluk, Kamp Ateşi, [Oyun: MC, NŞ, MO], Yazılım, Ders Kampı, Müzik Odası.
const SERVERS = [
  { key: 'topluluk', id: SRV.topluluk, name: 'Descall Topluluk', pos: 0, owner: 'deniz', icon: 'descall', channels: [['toplulukGenel', 'genel', 'text'], ['toplulukSes', 'Sohbet', 'voice']] },
  { key: 'kamp', id: SRV.kamp, name: 'Kamp Ateşi', pos: 1, owner: 'kaan', icon: 'kamp', banner: 'kamp', description: "Kamp Ateşi'nin ana sohbeti" },
  { key: 'mc', id: SRV.mc, name: 'Minecraft Ekibi', pos: 2, owner: 'onur', folder: true, channels: [['mcGenel', 'genel', 'text']] },
  { key: 'ns', id: SRV.ns, name: 'Nişancılar', pos: 3, owner: 'arda', folder: true, channels: [['nsGenel', 'genel', 'text']] },
  { key: 'mo', id: SRV.mo, name: 'Mobil Oyun', pos: 4, owner: 'kaan', folder: true, channels: [['moGenel', 'genel', 'text']] },
  { key: 'yazilim', id: SRV.yazilim, name: 'Yazılım Atölyesi', pos: 5, owner: 'selin', channels: [['yazilimGenel', 'genel', 'text']] },
  { key: 'ders', id: SRV.ders, name: 'Ders Kampı', pos: 6, owner: 'zeynep', channels: [['dersGenel', 'genel', 'text']] },
  { key: 'muzik', id: SRV.muzik, name: 'Müzik Odası', pos: 7, owner: 'ece', channels: [['muzikGenel', 'genel', 'text']] },
];
// Kamp Ateşi's tree: [key, name, type, parentKey, position]
const KAMP_TREE = [
  ['catBilgi', 'BİLGİ', 'category', null, 0],
  ['duyurular', 'duyurular', 'announcement', 'catBilgi', 1],
  ['kurallar', 'kurallar', 'text', 'catBilgi', 2],
  ['catSohbet', 'SOHBET', 'category', null, 3],
  ['genel', 'genel', 'text', 'catSohbet', 4],
  ['kampPlani', 'kamp-planı', 'text', 'catSohbet', 5],
  ['fotograflar', 'fotoğraflar', 'text', 'catSohbet', 6],
  ['yemek', 'yemek-listesi', 'text', 'catSohbet', 7],
  ['catSes', 'SES KANALLARI', 'category', null, 8],
  ['atesBasi', 'Ateş Başı', 'voice', 'catSes', 9],
  ['muzikKosesi', 'Müzik köşesi', 'voice', 'catSes', 10],
];
/** Plain unread (not mentions), as /api/servers/me/unread answers. */
const CHANNEL_UNREAD = {
  [CH.toplulukGenel]: 4,
  [CH.duyurular]: 2,
  [CH.mcGenel]: 3,
  [CH.yazilimGenel]: 6,
};
/** Mentions: sent as mention:received once the app has its server list (and counted in /me/unread after that). */
const MENTIONS = [
  { serverKey: 'kamp', channelKey: 'kampPlani', channelName: 'kamp-planı', from: 'onur', text: '@Deniz çadır sende mi?' },
  { serverKey: 'kamp', channelKey: 'kampPlani', channelName: 'kamp-planı', from: 'arda', text: '@Deniz sen de gel' },
  { serverKey: 'kamp', channelKey: 'kampPlani', channelName: 'kamp-planı', from: 'kaan', text: '@Deniz listeye bak' },
  { serverKey: 'muzik', channelKey: 'muzikGenel', channelName: 'genel', from: 'ece', text: '@Deniz akustik gece cuma' },
];
const MUTED_CHANNELS = [CH.yemek];
/** Kamp Ateşi voice rooms (server:voice:states). */
const VOICE = {
  [CH.atesBasi]: [
    { who: 'kaan', speaking: true },
    { who: 'onur', isScreenSharing: true },
    { who: 'arda' },
  ],
  [CH.muzikKosesi]: [{ who: 'kampci1' }, { who: 'kampci2' }],
};
// #genel of Kamp Ateşi (draft-a-server.png), minutes ago.
const GENEL = [
  // With the harness clock at 21:41 Istanbul these read 21:12, 21:14, 21:31, 21:33, 21:35, 21:38, 21:40.
  { who: 'mert', ago: 29, text: 'gitar akort edildi, yeni şarkı da hazır' },
  { who: 'arda', ago: 27, system: 'member_join' },
  { who: 'kaan', ago: 10, text: 'bu hafta sonu göl kenarına kim geliyor? cuma akşamı çıkıyoruz' },
  { who: 'selin', ago: 8, text: 'ben varım, termosu ben getiririm. çadır sayısı belli mi?' },
  { who: 'onur', ago: 6, text: '@deniz sen de gel, gitarı unutma' },
  { who: 'ece', ago: 3, text: 'hava 4 derece görünüyor, kalın giyinin. ben fener ve battaniye alıyorum' },
  { who: 'arda', ago: 1, text: 'ilk kampım olacak, heyecanlıyım. ne almam lazım?' },
];

const byKey = (k) => PEOPLE[k] || CAMPERS.find((c) => c.key === k);

/** Simple SVG art for the two pictures the draft uses (Kamp Ateşi icon + banner). */
const ART = {
  'kamp-icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2350"/><stop offset="1" stop-color="#6a4a8f"/></linearGradient></defs><rect width="96" height="96" fill="url(#s)"/><circle cx="70" cy="22" r="7" fill="#f4f1ff"/><path d="M0 74 L30 46 L52 66 L70 52 L96 72 L96 96 L0 96Z" fill="#231c3e"/><path d="M42 82c0-8 6-12 6-20 4 6 8 10 8 18a7 7 0 0 1-14 2z" fill="#f08a3c"/></svg>`,
  'kamp-banner.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2550"/><stop offset="1" stop-color="#7a4f9a"/></linearGradient></defs><rect width="600" height="200" fill="url(#s)"/><circle cx="470" cy="50" r="16" fill="#f4f1ff"/><g fill="#fff" opacity=".7"><circle cx="80" cy="40" r="1.5"/><circle cx="160" cy="70" r="1.2"/><circle cx="260" cy="30" r="1.4"/><circle cx="360" cy="80" r="1.1"/><circle cx="540" cy="110" r="1.3"/></g><path d="M0 170 L140 90 L240 150 L330 100 L460 160 L600 120 L600 200 L0 200Z" fill="#3b2c5e"/><path d="M290 190c0-14 10-20 10-34 7 10 14 17 14 31a12 12 0 0 1-24 3z" fill="#9a5bd0"/></svg>`,
};

/**
 * Builds every payload for one run.
 * @param {{ now?: number, variant?: "first-day"|"ended", apiBase: string }} opts
 */
function buildWorld({ now = Date.now(), variant = 'first-day', apiBase } = {}) {
  const ageDays = variant === 'ended' ? 30 : 1;
  const ago = (min) => iso(now - min * MIN);

  const me = {
    id: ME.id,
    username: ME.username,
    displayName: ME.displayName,
    display_name: ME.displayName,
    avatarUrl: null,
    birthDate: '2004-05-05',
    emailVerified: true,
    language: 'tr',
    blockedUsers: [],
    status: 'online',
    descoinBalance: 60,
    createdAt: iso(now - ageDays * DAY),
    created_at: iso(now - ageDays * DAY),
  };

  // Friend rows (REST /friends and socket friend:list) carry the list preview.
  const convOf = (key) => CONVERSATIONS.find((c) => c.kind === 'dm' && c.who === key);
  const friendRow = (p) => {
    const c = convOf(p.key);
    return {
      ...pub(p),
      status: p.presence === 'offline' ? 'offline' : p.presence,
      ...(c ? { lastMessage: c.last, lastActivity: ago(c.ago), ...(c.lastMessageType ? { lastMessageType: c.lastMessageType } : {}), ...(c.lastVoiceSec ? { lastVoiceSec: c.lastVoiceSec } : {}) } : {}),
    };
  };
  const friends = FRIENDS.map(friendRow);
  const requests = REQUESTS.map((p) => ({ ...pub(p), requestedAt: ago(20) }));
  const roster = [ME, ...FRIENDS, ...REQUESTS, ...CAMPERS]
    .filter((p) => p.presence !== 'offline')
    .map((p) => ({ ...pub(p), status: p.presence }));

  const dms = CONVERSATIONS.filter((c) => c.kind === 'dm');
  const dmUnreadByPeer = Object.fromEntries(dms.filter((c) => c.unread).map((c) => [PEOPLE[c.who].id, c.unread]));
  const dmPreviewsByPeer = Object.fromEntries(dms.map((c) => [PEOPLE[c.who].id, c.last]));
  const dmLastActivityByPeer = Object.fromEntries(dms.map((c) => [PEOPLE[c.who].id, ago(c.ago)]));
  const previews = Object.fromEntries(dms.map((c) => [PEOPLE[c.who].id, { preview: c.last, timestamp: ago(c.ago), ...(c.lastMessageType ? { mediaType: c.lastMessageType } : {}), ...(c.lastVoiceSec ? { durationSec: c.lastVoiceSec } : {}) }]));
  const dmPrefs = dms.filter((c) => c.pinned || c.muted).map((c) => ({ peerId: PEOPLE[c.who].id, pinned: Boolean(c.pinned), muted: Boolean(c.muted), hidden: false, markedUnread: false }));
  const syncState = { dmUnreadByPeer, dmPreviewsByPeer, dmLastActivityByPeer, dmPrefs, notifications: [] };

  const groups = CONVERSATIONS.filter((c) => c.kind === 'group').map((c) => ({
    id: c.id,
    name: c.name,
    created_by: ME.id,
    owner_id: ME.id,
    created_at: ago(60 * 24 * 7),
    avatar_url: null,
    avatarUrl: null,
    memberCount: c.members.length,
    memberIds: c.members.map((k) => PEOPLE[k].id),
    adminIds: [],
    members: c.members.map((k) => ({ ...pub(PEOPLE[k]), status: PEOPLE[k].presence })),
    joinedAt: ago(60 * 24 * 7),
    lastMessage: c.last,
    lastActivity: ago(c.ago),
    unreadCount: c.unread,
    pinned: Boolean(c.pinned),
    muted: Boolean(c.muted),
  }));
  const notifyPrefs = CONVERSATIONS.filter((c) => c.muted).map((c) => ({ convType: c.kind, convId: c.kind === 'dm' ? PEOPLE[c.who].id : c.id, level: 'none', mutedUntil: null }));
  const voiceGroup = CONVERSATIONS.find((c) => c.voice);
  const groupCallBanner = {
    groupId: voiceGroup.id,
    initiatorId: PEOPLE[voiceGroup.voice.participants[0]].id,
    initiatorUsername: PEOPLE[voiceGroup.voice.participants[0]].username,
    callType: 'voice',
    hangout: false,
    // Before the user joins: the others (ids, as the server sends them); run.cjs answers
    // group:call:join with group:call:banner-update carrying `groupCallBannerJoined`.
    participantCount: voiceGroup.voice.participants.filter((k) => k !== 'deniz').length,
    participants: voiceGroup.voice.participants.filter((k) => k !== 'deniz').map((k) => PEOPLE[k].id),
    startTime: now - voiceGroup.voice.startedAgo * MIN,
  };
  const groupCallBannerJoined = { ...groupCallBanner, participantCount: voiceGroup.voice.participants.length, participants: voiceGroup.voice.participants.map((k) => PEOPLE[k].id) };
  const typing = CONVERSATIONS.filter((c) => c.typing).map((c) => ({ context: 'dm', fromUser: pub(PEOPLE[c.who]), typing: true, toUserId: ME.id }));

  // Streaks: the server's own view function (backend/lib/dmStreaks/model.js), so the shape is real.
  let streaks = { ready: true, streaks: [], best: 31, freeRestoresLeft: 1, plus: false, settings: { showBest: true, notifyRisk: true, notifyBreak: true } };
  try {
    const M = require('../../backend/lib/dmStreaks/model.js');
    const today = M.istDay(now);
    for (const c of CONVERSATIONS.filter((x) => x.streak)) {
      const peer = PEOPLE[c.who].id;
      const row = { user_a: ME.id, user_b: peer, count: c.streak, last_day: today, a_day: today, b_day: today, best: c.streak };
      const view = M.viewFor(row, ME.id, { now, freeLeft: 1 });
      if (view) streaks.streaks.push(view);
    }
  } catch (err) {
    streaks = { ...streaks, error: String(err && err.message || err) };
  }

  // Drafts: lib/messageDrafts.js keeps { "dm:<peerId>": { text, at } } per account.
  const drafts = Object.fromEntries(CONVERSATIONS.filter((c) => c.draft).map((c) => [`dm:${PEOPLE[c.who].id}`, { text: c.draft, at: now - 10 * MIN }]));
  const localStorageSeed = { [`descall:drafts:v1:${ME.id}`]: JSON.stringify(drafts) };

  // First-day plan (shape from e2e/firstWeek/capture.cjs): 2 of 5 steps, 60 DesCoin.
  const items = [['friend', 50, true], ['first_message', 10, true], ['team', 50, false], ['voice', 30, false], ['reach', 20, false]]
    .map(([id, reward, done]) => ({ id, reward, done, paid: done, paidAmount: done ? reward : 0 }));
  const onboarding = variant === 'ended'
    ? { active: false, inWindow: false, hidden: false, enabled: true, schema: true, day: 30, windowDays: 5 }
    : {
      active: true,
      inWindow: true,
      hidden: false,
      enabled: true,
      schema: true,
      day: 1,
      windowDays: 5,
      me: { id: ME.id, username: ME.username, displayName: ME.displayName },
      balance: 60,
      interests: [],
      interestCatalog: [],
      online: { now: 38, spark: [] },
      interestLive: { servers: 0, online: 0, lastHour: 0 },
      suggestions: [],
      community: null,
      rehber: null,
      inviter: null,
      viaServer: null,
      sameInvite: [],
      sameInviteCount: 0,
      myServers: [],
      checklist: { items, doneCount: 2, total: 5, next: 'team', earned: 60, rewardTotal: 160, complete: false },
      newlyPaid: [],
      firstHello: { at: ago(30), pending: false, reward: 10, badge: 'ilkselam' },
      plan: {
        ready: true,
        pair: { ...pub(PEOPLE.mert), online: true, onStart: true, replyAt: ago(2) },
        team: [pub(ME), pub(PEOPLE.mert)],
        teamLink: { url: 'https://descall.com/d/deniz-k7m2', code: 'k7m2', opens: 2, signingUp: false },
        tanidiklar: [
          { ...pub(PEOPLE.arda), viaPair: true, mutualServers: 1, server: null, online: true },
          { ...pub(PEOPLE.zeynep), viaPair: true, mutualServers: 2, server: null, online: true },
          { ...pub(PEOPLE.onur), viaPair: false, mutualServers: 1, server: 'Kamp Ateşi', online: true },
        ],
        voicePlan: { hour: 21, startsAt: iso(now + 2 * 3600000), tomorrow: false, remind: true, byMe: true, reminded: false },
        groupId: null,
        reachDone: false,
      },
      generatedAt: iso(now),
    };

  // ---- fake Supabase seed for the REAL servers router ----
  const everyone = [ME, ...FRIENDS, ...REQUESTS, ...CAMPERS];
  const users = everyone.map((p) => ({ id: p.id, username: p.username, display_name: p.displayName, avatar_url: null, active_sessions: [{ id: `s${p.n}` }], descoin_balance: p === ME ? 60 : 100, created_at: iso(now - (p === ME ? ageDays : 200) * DAY), status: p.presence }));
  const servers = [];
  const channels = [];
  const members = [];
  const roles = [];
  const memberIdsOf = (key) => {
    if (key === 'kamp') return ['deniz', 'mert', 'zeynep', 'elif', 'burak', 'ece', 'arda', 'selin', 'onur', 'kaan', ...CAMPERS.map((c) => c.key)];
    return ['deniz', 'mert', 'zeynep', 'onur', 'arda', 'kaan', 'selin', 'ece'];
  };
  let everyoneBits = '70375290818113';
  try { everyoneBits = String(require('../../backend/lib/serverPermissions.js').EVERYONE_DEFAULT); } catch { /* keep the copy */ }
  for (const s of SERVERS) {
    servers.push({
      id: s.id,
      name: s.name,
      owner_id: byKey(s.owner).id,
      icon_url: s.icon === 'kamp' ? `${apiBase}/e2e-media/kamp-icon.svg` : null,
      banner_url: s.banner === 'kamp' ? `${apiBase}/e2e-media/kamp-banner.svg` : null,
      description: s.description || null,
      created_at: iso(now - 90 * DAY),
      verification_level: 0,
      is_public: false,
    });
    // @everyone with the bits a new server gets (lib/serverPermissions.js EVERYONE_DEFAULT).
    roles.push({ id: `32000000-0000-4000-8000-${String(s.pos + 1).padStart(12, '0')}`, server_id: s.id, name: '@everyone', color: 0, permissions: everyoneBits, position: 0, hoist: false, mentionable: false, is_everyone: true, created_at: iso(now - 90 * DAY) });
    memberIdsOf(s.key).forEach((k, i) => members.push({
      server_id: s.id,
      user_id: byKey(k).id,
      list_position: k === 'deniz' ? s.pos : 0,
      joined_at: iso(now - (60 - i) * DAY),
      nickname: null,
      notification_level: 'all',
      rules_accepted_at: null,
      timeout_until: null,
      folder_id: k === 'deniz' && s.folder ? FOLDER_OYUN : null,
    }));
    if (s.key === 'kamp') {
      for (const [k, name, type, parent, position] of KAMP_TREE) {
        channels.push({ id: CH[k], server_id: s.id, name, type, position, parent_id: parent ? CH[parent] : null, topic: k === 'genel' ? "Kamp Ateşi'nin ana sohbeti" : null, created_at: iso(now - 90 * DAY) });
      }
    } else {
      s.channels.forEach(([k, name, type], position) => channels.push({ id: CH[k], server_id: s.id, name, type, position, parent_id: null, topic: null, created_at: iso(now - 90 * DAY) }));
    }
  }
  const serverMessages = GENEL.map((m, i) => {
    const p = byKey(m.who);
    const sender = { id: p.id, username: p.username, display_name: p.displayName, avatar_url: null };
    return {
      id: `34000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      server_id: SRV.kamp,
      channel_id: CH.genel,
      sender_id: p.id,
      content: m.system ? '' : m.text,
      media_url: null,
      media_type: null,
      reply_to: null,
      created_at: ago(m.ago),
      updated_at: null,
      edited_at: null,
      pinned_at: null,
      pinned_by: null,
      message_type: m.system ? 'system' : 'text',
      system_kind: m.system || null,
      system_meta: m.system ? { userId: p.id, username: p.username, displayName: p.displayName } : null,
      sender,
    };
  });
  const supabaseSeed = {
    users,
    friendships: FRIENDS.map((p) => ({ id: `f${p.n}`, user_id: ME.id, friend_id: p.id, status: 'accepted' })),
    servers,
    server_members: members,
    server_channels: channels,
    server_roles: roles,
    server_member_roles: [],
    server_channel_overrides: [],
    server_invites: [],
    server_bans: [],
    server_messages: serverMessages,
    server_message_reactions: [],
    server_folders: [{ id: FOLDER_OYUN, user_id: ME.id, name: 'Oyun', position: 2, created_at: iso(now - 30 * DAY) }],
    server_channel_mutes: MUTED_CHANNELS.map((id) => ({ user_id: ME.id, channel_id: id, muted_at: iso(now - DAY) })),
    server_channel_reads: Object.entries(CHANNEL_UNREAD).map(([channel_id, unread_count]) => ({ user_id: ME.id, channel_id, unread_count, last_read_at: ago(120) })),
  };

  const serverEvents = {
    [SRV.kamp]: {
      ready: true,
      events: [{
        id: '35000000-0000-4000-8000-000000000001',
        serverId: SRV.kamp,
        name: 'Göl kenarında kamp ateşi',
        description: 'Cuma akşamı göl kenarında buluşuyoruz.',
        locationKind: 'voice',
        channelId: CH.atesBasi,
        status: 'scheduled',
        startsAt: iso(now + 90 * MIN),
        endsAt: iso(now + 210 * MIN),
        occurrence: { start: iso(now + 90 * MIN), end: iso(now + 210 * MIN), open: false },
        repeat: 'none',
        interestedCount: 12,
        interested: true,
        createdBy: PEOPLE.kaan.id,
      }],
      can: { create: false, manage: false },
      channels: [],
      counts: { upcoming: 1, interested: 1, past: 0 },
    },
  };

  const voiceStates = (serverId) => {
    if (serverId !== SRV.kamp) return [];
    return Object.entries(VOICE).map(([channelId, list]) => ({
      channelId,
      memberCount: list.length,
      members: list.map((m) => ({ ...pub(byKey(m.who)), selfMuted: false, selfDeafened: false, speaking: Boolean(m.speaking), isScreenSharing: Boolean(m.isScreenSharing), cameraOn: false })),
    }));
  };

  const serverById = Object.fromEntries(SERVERS.map((s) => [s.key, s]));
  const mentions = MENTIONS.map((m, i) => ({
    serverId: serverById[m.serverKey].id,
    serverName: serverById[m.serverKey].name,
    channelId: CH[m.channelKey],
    channelName: m.channelName,
    messageId: `36000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    from: PEOPLE[m.from].username,
    fromId: PEOPLE[m.from].id,
    text: m.text,
  }));
  /** /me/unread: plain unread, plus the mentions once they were sent (they count as unread too). */
  const channelUnread = (mentionsSent) => {
    const out = { ...CHANNEL_UNREAD };
    if (mentionsSent) for (const m of mentions) out[m.channelId] = (out[m.channelId] || 0) + 1;
    return out;
  };

  return {
    variant,
    me,
    friends,
    requests,
    roster,
    syncState,
    previewsResponse: { dmPreviewsByPeer, dmLastActivityByPeer, previews },
    groups,
    notifyPrefs,
    groupCallBanner,
    groupCallBannerJoined,
    typing,
    streaks,
    localStorageSeed,
    onboarding,
    supabaseSeed,
    serverEvents,
    voiceStates,
    mentions,
    channelUnread,
    art: ART,
    expectedOrder: EXPECTED_ORDER,
  };
}

module.exports = {
  PEOPLE,
  CAMPERS,
  ME,
  CONVERSATIONS,
  EXPECTED_ORDER,
  SERVERS,
  SRV,
  CH,
  FOLDER_OYUN,
  GROUP_IDS: { aksamEkibi: G(1), dersGrubu: G(2), kampusAgi: G(3), kampPlani: G(4) },
  buildWorld,
};
