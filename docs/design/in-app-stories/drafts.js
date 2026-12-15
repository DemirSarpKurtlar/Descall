/* In-app stories: three drafts (A cam halka, B tam ekran, C hikâye rafı). Builds every screen from kit.js. */
(function () {
"use strict";
const { P, ic, esc, avatar } = K;
const Q = new URLSearchParams(location.search);
const STATIC = Q.has("static");

// ------------------------------------------------------------------ sample data
const SETS = {
  ayse: { p: P.ayse, items: [{ k: "photo", t: "3 sa" }, { k: "text", t: "1 sa" }] },
  mert: { p: P.mert, items: [{ k: "streak", t: "2 sa" }] },
  zeynep: { p: P.zeynep, items: [{ k: "video", t: "5 sa" }, { k: "music", t: "4 sa" }] },
  can: { p: P.can, items: [{ k: "badge", t: "6 sa" }] },
  elif: { p: P.elif, items: [{ k: "game", t: "45 dk" }] },
  me: { p: P.me, items: [{ k: "lake", t: "3 sa" }, { k: "text", t: "40 dk" }] },
};
const SEQ = [["ayse", 0], ["ayse", 1], ["mert", 0], ["zeynep", 0], ["zeynep", 1], ["can", 0], ["elif", 0]];
const segsNew = (n) => Array.from({ length: n }, () => ({ seen: 0 }));
const segsSeen = (n) => Array.from({ length: n }, () => ({ seen: 1 }));

function deskRows(d, o = {}) {
  const r = [
    K.dmRow(d, P.ayse, { ring: "new", segs: segsNew(2), status: "on", prev: "Moda'daki fotoğrafı hikâyeme koydum", time: "18:45", act: o.act !== false, menu: o.menuAyse }),
    K.dmRow(d, P.mert, { ring: "new", status: "on", prev: "Seri kartını paylaştım, 30 gün oldu", time: "18:20", unread: 2 }),
    K.dmRow(d, P.zeynep, { ring: "seen", segs: segsSeen(2), status: "idle", prev: "Yarın görüşürüz", time: "17:02" }),
    K.dmRow(d, P.can, { ring: "new", status: "on", typing: 1, time: "16:40" }),
    K.dmRow(d, P.elif, { ring: o.elifNew ? "new" : "seen", status: "dnd", prev: "Oyuna giriyorum, sonra yazarım", time: "Dün" }),
    K.dmRow(d, P.burak, { status: "off", prev: "Tamamdır, haber ver", time: "Dün" }),
    K.dmRow(d, P.selin, { status: "on", prev: "Fotoğrafları attım", time: "Pzt" }),
    K.dmRow(d, P.emre, { status: "off", prev: "Görüşürüz", time: "Paz" }),
  ];
  return r.slice(0, o.n || 8).join("");
}
function phoneRows(d, o = {}) {
  const r = [
    K.phRow(d, P.ayse, { ring: "new", segs: segsNew(2), status: "on", prev: "Moda'daki fotoğrafı hikâyeme...", time: "18:45", unread: 1 }),
    K.phRow(d, P.mert, { ring: "new", status: "on", prev: "Seri kartını paylaştım", time: "18:20", unread: 2 }),
    K.phRow(d, P.zeynep, { ring: "seen", segs: segsSeen(2), status: "idle", prev: "Yarın görüşürüz", time: "17:02" }),
    K.phRow(d, P.can, { ring: "new", status: "on", typing: 1, time: "16:40" }),
    K.phRow(d, P.elif, { ring: "seen", status: "dnd", prev: "Oyuna giriyorum", time: "Dün" }),
    K.phRow(d, P.burak, { status: "off", prev: "Tamamdır, haber ver", time: "Dün" }),
    K.phRow(d, P.selin, { status: "on", prev: "Fotoğrafları attım", time: "Pzt" }),
    K.phRow(d, P.emre, { status: "off", prev: "Görüşürüz", time: "Paz" }),
  ];
  return r.slice(0, o.n || 8).join("");
}

// ------------------------------------------------------------------ trays (B: circles, C: cards)
function trayB(o = {}) {
  const ppl = o.empty ? [] : [["ayse", "new", 2], ["mert", "new", 1], ["can", "new", 1], ["zeynep", "seen", 2], ["elif", "seen", 1]];
  const sz = o.phone ? 66 : 54;
  const me = `<div class="tb-it">${avatar(P.me, sz, { draft: "b", state: o.ownHas ? "own" : "add" })}<span>Hikâyen</span></div>`;
  const items = ppl.map(([k, s]) => `<div class="tb-it ${s === "seen" ? "seen" : ""}">${avatar(SETS[k].p, sz, { draft: "b", state: s })}<span>${SETS[k].p.name}</span></div>`).join("");
  const empty = o.empty ? `<div class="tb-empty"><b>Henüz hikâye yok</b><span>Arkadaşların paylaşınca burada görünür.</span></div>` : "";
  return `<div class="trayb ${o.phone ? "ph" : ""}">${o.phone ? "" : `<div class="tray-h"><b>Hikâyeler</b><span>${o.empty ? "" : "3 yeni"}</span></div>`}<div class="trayb-row">${me}${items}${empty}</div></div>`;
}
function cardThumb(key, o = {}) {
  const s = SETS[key];
  const it = s.items[s.items.length - 1];
  const inner = it.k === "photo" || it.k === "video" || it.k === "lake" ? K.thumb(it.k === "lake" ? "lake" : it.k) : K.story(it.k);
  return `<div class="tc ${o.seen ? "seen" : ""}" style="width:${o.w}px;height:${o.h}px"><div class="st tc-st">${inner}</div><div class="tc-sh"></div>${o.seen ? "" : `<div class="tc-new"></div>`}<div class="tc-av">${avatar(s.p, o.av || 30, { draft: "c", state: o.seen ? "seen" : "new", segs: o.seen ? segsSeen(s.items.length) : segsNew(s.items.length) })}</div><div class="tc-n"><b>${s.p.name}</b><span>${it.t}</span></div></div>`;
}
function trayC(o = {}) {
  const w = o.phone ? 92 : 78, h = o.phone ? 140 : 118;
  const add = `<div class="tc tc-add" style="width:${w}px;height:${h}px"><div class="tc-addbg">${avatar(P.me, o.phone ? 52 : 44, {})}</div><div class="tc-plus">${ic("Plus", 16, "bold")}</div><div class="tc-n dark"><b>Hikâye ekle</b></div></div>`;
  const list = o.empty ? "" : [["ayse"], ["mert"], ["can"], ["zeynep", 1], ["elif", 1]].map(([k, seen]) => cardThumb(k, { w, h, seen, av: o.phone ? 32 : 28 })).join("");
  return `<div class="trayc ${o.phone ? "ph" : ""}"><div class="trayc-row">${add}${list}${o.empty ? `<div class="tc-ghost" style="width:${w}px;height:${h}px"></div><div class="tc-ghost" style="width:${w}px;height:${h}px"></div>` : ""}</div></div>`;
}

// ------------------------------------------------------------------ viewer chrome per draft
function chrome(d, o) {
  const p = o.who, n = o.n || 1, cur = o.cur || 0, prog = o.p == null ? 0.45 : o.p;
  const top = o.phone ? 54 : 14;
  const vid = o.kind === "video";
  const tools = `${ic(o.paused ? "Play" : "Pause", 18, "fill")}${vid ? ic(o.muted ? "SpeakerSlash" : "SpeakerHigh", 18, "fill") : ""}${ic("DotsThree", 20, "bold")}${o.phone ? ic("X", 20, "bold") : ""}`;
  if (d === "a") {
    const bot = o.own
      ? `<div class="ca-own"><div class="ca-seen glass-v">${ic("Eye", 16, "fill")}<b>14</b>${K.viewersStack([P.ayse, P.mert, P.can], 22)}<span>Görenler</span></div><div class="ca-btn glass-v">${ic("Trash", 18)}</div><div class="ca-btn glass-v">${ic("DotsThree", 20, "bold")}</div></div><div class="ca-exp">${ic("Clock", 12)} 21 sa sonra kaybolur</div>`
      : `<div class="ca-reacts">${K.REACTS.map(([nm, c]) => `<span class="ca-re glass-v" style="color:${c}">${ic(nm, 20, "fill")}</span>`).join("")}</div><div class="ca-field glass-v"><span>${o.field || "Yanıtla..."}</span>${ic("PaperPlaneRight", 19, "fill")}</div>`;
    return `<div class="ca-scrim-t"></div><div class="ca-scrim-b"></div><div class="ca-top" style="top:${top}px">${K.progress(n, cur, prog)}<div class="ca-who">${avatar(p, 34, {})}<div class="ca-id"><b>${esc(o.own ? "Hikâyen" : p.name)}</b><span>${o.time || "3 sa"}</span></div><div class="ca-tools glass-v">${tools}</div></div></div><div class="ca-bot ${o.phone ? "ph" : ""}">${bot}</div>${o.paused ? `<div class="ca-paused glass-v">${ic("Pause", 14, "fill")} Durduruldu</div>` : ""}`;
  }
  if (d === "b") {
    const bot = o.own
      ? `<div class="cb-own">${K.viewersStack([P.ayse, P.mert, P.can], 26)}<div><b>Görenler</b><span>14 kişi</span></div><i></i>${ic("Trash", 24)}${ic("DotsThreeVertical", 24, "bold")}</div>`
      : `<div class="cb-field"><span>${o.field || "Yanıtla..."}</span></div>${ic("Heart", 27)}${ic("PaperPlaneRight", 26)}`;
    return `<div class="cb-scrim-t"></div>${o.inside === false ? "" : `<div class="cb-scrim-b"></div>`}<div class="cb-top" style="top:${top - 4}px">${K.progress(n, cur, prog)}<div class="cb-who">${avatar(p, 34, { draft: "b" })}<b>${esc(o.own ? "Hikâyen" : p.name)}</b><span>${o.time || "3 sa"}</span><i></i><div class="cb-tools">${tools.replace(/width="18" height="18"/g, 'width="22" height="22"').replace(/width="20" height="20"/g, 'width="24" height="24"')}</div></div></div>${o.inside === false ? "" : `<div class="cb-bot">${bot}</div>`}`;
  }
  // c: only the progress + kind chip inside the card
  return `<div class="cc-scrim-t"></div><div class="cc-top" style="top:12px">${K.progress(n, cur, prog)}<div class="cc-kind">${ic(kindIcon(o.kind), 12, "fill")}${K.KIND_LABEL[o.kind]}${vid ? `<span class="cc-mute">${ic(o.muted ? "SpeakerSlash" : "SpeakerHigh", 13, "fill")}</span>` : ""}</div></div>`;
}
const kindIcon = (k) => ({ photo: "Image", lake: "Image", video: "VideoCamera", text: "TextAa", streak: "Fire", badge: "Medal", music: "MusicNotes", game: "GameController" })[k];
function storyCard(d, o, w, h, extraCls = "") {
  return `<div class="st vw-st ${extraCls}" style="width:${w}px;height:${h}px">${K.story(o.kind, o.storyOpts || {})}${chrome(d, o)}</div>`;
}

// ------------------------------------------------------------------ phone viewer per draft
function phoneViewerInner(d, o) {
  if (d === "a") return `<div class="pv-a">${storyCard("a", { ...o, phone: 1 }, 393, 852)}</div>`;
  if (d === "b") {
    const own = o.own;
    const band = own
      ? `<div class="cb-own ph">${K.viewersStack([P.ayse, P.mert, P.can], 26)}<div><b>Görenler</b><span>14 kişi</span></div><i></i>${ic("Trash", 24)}${ic("DotsThreeVertical", 24, "bold")}</div>`
      : `<div class="cb-field"><span>${o.field || "Yanıtla..."}</span></div>${ic("Heart", 27)}${ic("PaperPlaneRight", 26)}`;
    return `<div class="pv-b">${storyCard("b", { ...o, phone: 1, inside: false }, 393, 772, "pv-b-st")}<div class="pv-b-band">${band}</div>${o.replyFocus ? quickReactB() : ""}</div>`;
  }
  return `<div class="pv-c"><div class="pv-c-bg">${o.kind === "photo" || o.kind === "lake" || o.kind === "video" ? K.thumb(o.kind === "lake" ? "lake" : o.kind) : K.story(o.kind)}</div>
<div class="pv-c-card">${storyCard("c", o, 377, 670)}</div>
<div class="pv-c-info">${avatar(o.who, 36, { draft: "c", state: o.own ? "own" : "seen", segs: segsSeen(o.n || 1) })}<div><b>${esc(o.own ? "Hikâyen" : o.who.full)}</b><span>${o.time || "3 sa"} önce · ${K.KIND_LABEL[o.kind]}</span></div><i></i><span class="pv-c-ic">${ic(o.paused ? "Play" : "Pause", 18, "fill")}</span><span class="pv-c-ic">${ic("DotsThree", 20, "bold")}</span><span class="pv-c-ic">${ic("X", 18, "bold")}</span></div>
${o.own ? `<div class="pv-c-own"><div class="pv-c-seen">${ic("Eye", 16, "fill")}<b>14 kişi gördü</b>${K.viewersStack([P.ayse, P.mert, P.can, P.zeynep], 24)}</div><span class="pv-c-ic">${ic("Trash", 18)}</span></div>`
  : `<div class="pv-c-reply"><div class="pv-c-field">${o.field || "Yanıtla..."}</div><div class="pv-c-reacts">${K.REACTS.slice(0, 4).map(([nm, c]) => `<span style="color:${c}">${ic(nm, 20, "fill")}</span>`).join("")}</div></div>`}</div>`;
}
function quickReactB() {
  return `<div class="qr-b"><div class="qr-b-t">Hızlı tepki</div><div class="qr-b-g">${K.REACTS.concat([["ThumbsUp", "#6FA0FF"]]).map(([nm, c]) => `<span style="color:${c}">${ic(nm, 44, "fill")}</span>`).join("")}</div></div>`;
}
const phoneViewer = (d, o) => K.phone(phoneViewerInner(d, o), { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom: o.zoom || 0.892, cls: `pvw pvw-${d}` });

// ------------------------------------------------------------------ desktop: base app behind overlays
function homeDesk(d, theme, o = {}) {
  const extraNav = d === "c" ? `<div class="col-row ${o.storiesAct ? "is-act" : ""}">${ic("Circle", 19)}<span>Hikâyeler</span><i class="dmr-badge c-badge">3</i></div>` : "";
  const tray = d === "b" ? trayB({ empty: o.empty, ownHas: o.ownHas }) : d === "c" && o.shelf ? trayC({ empty: o.empty }) : "";
  const n = d === "b" ? 6 : d === "c" && o.shelf ? 5 : 7;
  const column = K.homeColumn(d, o.rowsHtml || deskRows(d, { n, act: o.act, menuAyse: o.menuAyse, elifNew: o.elifNew }), { extraNav, tray, own: o.own || "add", friendsAct: o.friendsAct });
  return { column };
}
function deskHome(d, theme, o = {}) {
  const { column } = homeDesk(d, theme, o);
  const main = o.main || K.dmChat(d, P.ayse, { segs: segsNew(2) });
  return K.deskWindow(theme, { column, main, overlay: o.overlay || "", cls: o.cls || "" });
}
function hoverCard(d, x, y) {
  return `<div class="hcard glass-h" style="left:${x}px;top:${y}px"><div class="hc-ban"></div><div class="hc-av">${avatar(P.ayse, 84, { draft: d, state: "new", status: "on", segs: segsNew(2) })}</div><div class="hc-story">${ic("Play", 12, "fill")} 2 yeni hikâye</div>
<div class="hc-b"><b>Ayşe Yılmaz</b><span>@ayse · Çevrimiçi</span><div class="hc-sec">HAKKINDA</div><p>Fotoğraf, kahve ve gece oyunları.</p><div class="hc-msg">Ayşe'ye mesaj gönder</div></div></div>`;
}
function serverColumn(d) {
  const ch = (t, n, act) => `<div class="sv-ch ${act ? "is-act" : ""}">${ic(t, 17)}<span>${n}</span></div>`;
  return `<div class="sv-ban"><div class="sv-ban-bg"></div><b>Oyun Gecesi</b>${ic("CaretDown", 16, "bold")}</div><div class="sv-list"><div class="sv-cat">BİLGİ</div>${ch("Hash", "kurallar")}${ch("Hash", "duyurular")}<div class="sv-cat">SOHBET</div>${ch("Hash", "genel", 1)}${ch("Hash", "oyun-sohbeti")}${ch("Hash", "ekran-görüntüleri")}<div class="sv-cat">SES</div>${ch("SpeakerHigh", "Sohbet odası")}<div class="sv-vc">${avatar(P.mert, 24, { draft: d, state: "new" })}<span>Mert</span></div><div class="sv-vc">${avatar(P.selin, 24, {})}<span>Selin</span></div>${ch("SpeakerHigh", "Oyun odası")}</div>${K.uvp(d, "own")}`;
}
function membersPanel(d, sel) {
  const m = (p, s, st, sub) => `<div class="mb ${sel === p ? "is-act" : ""}">${avatar(p, 34, { draft: d, state: s, status: st })}<div><b>${p.name}</b>${sub ? `<span>${sub}</span>` : ""}</div></div>`;
  return `<div class="mbp"><div class="mb-sec">ÇEVRİMİÇİ · 5</div>${m(P.ayse, "new", "on", "Fotoğraf düzenliyor")}${m(P.mert, "new", "on")}${m(P.can, "new", "on")}${m(P.selin, "none", "on")}${m(P.kaan, "none", "idle", "Sunucu üyesi")}<div class="mb-sec">ÇEVRİMDIŞI · 3</div>${m(P.zeynep, "seen", "off")}${m(P.burak, "none", "off")}${m(P.defne, "none", "off")}</div>`;
}
function serverChat(d) {
  const msgs = [{ p: P.can, t: "Bugün 20:12", lines: ["Akşam 21:00'de Sohbet odasında mıyız?"] }, { p: P.ayse, t: "Bugün 20:14", lines: ["Ben varım. Mert de geliyor."] }, { p: P.kaan, t: "Bugün 20:15", lines: ["Ben biraz geç katılırım."] }];
  return `<div class="chat sv-chat"><div class="ch-head"><div class="ch-pill">${ic("Hash", 18)}<div><b>genel</b></div></div><div class="ch-pill ch-acts">${ic("Bell", 18)}${ic("PushPin", 18)}${ic("Users", 18)}${ic("MagnifyingGlass", 18)}</div></div><div class="ch-msgs">${msgs.map((m) => `<div class="msg">${avatar(m.p, 38, {})}<div class="msg-b"><div class="msg-h"><b>${m.p.name}</b><span>${m.t}</span></div>${m.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div></div>`).join("")}</div><div class="ch-comp"><div class="cmp-plus">${ic("Plus", 20, "bold")}</div><div class="cmp-field"><span>#genel kanalına mesaj gönder</span><div>${ic("Smiley", 20)}</div></div></div></div>${membersPanel(d, P.ayse)}`;
}
function profilePop(d, x, y) {
  return `<div class="ppop glass-h" style="left:${x}px;top:${y}px"><div class="hc-ban pp"></div><div class="hc-av">${avatar(P.ayse, 96, { draft: d, state: "new", status: "on", segs: segsNew(2) })}</div>
<div class="hc-b"><b>Ayşe Yılmaz</b><span>@ayse</span><div class="pp-btns"><span class="btn pri sm">${ic("Play", 14, "fill")} Hikâyeyi gör</span><span class="btn gh sm">${ic("ChatCircle", 15)} Mesaj</span></div><div class="hc-sec">ORTAK SUNUCULAR</div><p>Oyun Gecesi, Descall Topluluk</p></div></div>`;
}

// ------------------------------------------------------------------ phone screens shared
function phoneSohbetler(d, o = {}) {
  const tray = d === "b" ? trayB({ phone: 1, empty: o.empty }) : d === "c" ? trayC({ phone: 1, empty: o.empty }) : "";
  const n = d === "a" ? 7 : d === "b" ? 5 : 4;
  return K.phone(`${K.phHeader(d, "Sohbetler", { own: o.own || "add" })}${tray}<div class="ph-list">${o.rows || phoneRows(d, { n })}</div>${o.extra || ""}${K.tabBar(0)}`, { theme: o.theme || "dark", zoom: o.zoom });
}
function phoneFriends(d, zoom) {
  const r = (p, s, st, sub) => `<div class="pfr">${avatar(p, 50, { draft: d, state: s, status: st, segs: s === "new" && p === P.ayse ? segsNew(2) : undefined })}<div class="pfr-t"><b>${p.full}</b><span>${sub}</span></div><span class="pfr-b glass-c">${ic("ChatCircle", 18)}</span><span class="pfr-b glass-c">${ic("Phone", 18)}</span></div>`;
  return K.phone(`<div class="phh"><div class="phh-bar"><div class="phh-me">${avatar(P.me, 38, { draft: d, state: "add" })}</div><div class="phh-grp glass-c">${ic("UserPlus", 18)}</div></div><h1>Arkadaşlar</h1><div class="seg ph-seg"><span class="on">Çevrimiçi</span><span>Tümü</span><span>İstekler</span></div></div>
<div class="ph-list pfl">${r(P.ayse, "new", "on", "Çevrimiçi · 2 yeni hikâye")}${r(P.mert, "new", "on", "Sohbet odasında")}${r(P.can, "new", "on", "Çevrimiçi")}${r(P.zeynep, "seen", "idle", "Boşta")}${r(P.selin, "none", "on", "Çevrimiçi")}${r(P.emre, "none", "on", "Çevrimiçi")}</div>${K.tabBar(2)}`, { theme: "dark", zoom });
}
function phoneChat(d, zoom) {
  return K.phone(`<div class="pch-h glass-h"><span class="pch-back">${ic("CaretLeft", 22, "bold")}</span>${avatar(P.ayse, 40, { draft: d, state: "new", status: "on", segs: segsNew(2) })}<div><b>Ayşe Yılmaz</b><span>Çevrimiçi · yeni hikâye</span></div><span class="pch-ic">${ic("Phone", 20)}</span><span class="pch-ic">${ic("VideoCamera", 20)}</span></div>
<div class="pch-msgs"><div class="bub in">Akşam sesli sohbete geliyor musun?</div><div class="bub out">Gelirim, 21:00 gibi.</div><div class="bub in">Moda'daki fotoğrafı hikâyeme koydum, bakarsın.</div><div class="bub-reply"><div class="bub-q"><div class="bub-qt">${K.thumb("photo")}</div><div><b>Ayşe'nin hikâyesine yanıt</b><span>Fotoğraf · 3 sa</span></div></div><div class="bub out">Renkler çok güzel olmuş</div></div></div>
<div class="pch-comp"><span class="glass-c">${ic("Plus", 20, "bold")}</span><div class="glass-c">Mesaj</div></div>`, { theme: "dark", zoom });
}
function phoneProfile(d, zoom) {
  return K.phone(`${K.phHeader(d, "Sohbetler", {})}<div class="ph-list">${phoneRows(d, { n: 4 })}</div><div class="ph-dim"></div><div class="ph-sheet glass-h prof"><div class="grab"></div><div class="prof-ban"></div><div class="prof-av">${avatar(P.ayse, 104, { draft: d, state: "new", status: "on", segs: segsNew(2) })}</div><h3>Ayşe Yılmaz</h3><div class="prof-h">@ayse · Çevrimiçi</div><div class="prof-btns"><span class="btn pri">${ic("Play", 15, "fill")} Hikâyeyi gör</span><span class="btn gh">${ic("ChatCircle", 16)} Mesaj</span><span class="btn gh ico">${ic("DotsThree", 18, "bold")}</span></div><div class="prof-sec">HAKKINDA</div><p class="prof-p">Fotoğraf, kahve ve gece oyunları.</p></div>`, { theme: "dark", zoom });
}

// ------------------------------------------------------------------ ring spec strip
function ringSpec(d) {
  const box = (theme) => {
    const cell = (lab, html) => `<div class="rs-c">${html}<span>${lab}</span></div>`;
    const segs = d === "c";
    return `<div class="rs th-${theme}"><div class="rs-t">${theme === "dark" ? "Koyu" : "Açık"}</div>
${cell("Görülmedi", avatar(P.ayse, 58, { draft: d, state: "new", segs: segs ? segsNew(2) : undefined }))}
${cell(segs ? "1 / 3 görüldü" : "Görüldü", avatar(P.zeynep, 58, { draft: d, state: segs ? "mixed" : "seen", segs: segs ? [{ seen: 1 }, { seen: 0 }, { seen: 0 }] : undefined }))}
${cell("Görüldü", avatar(P.elif, 58, { draft: d, state: "seen", segs: segs ? segsSeen(1) : undefined }))}
${cell("Kendi · yok", avatar(P.me, 58, { draft: d, state: "add" }))}
${cell("Kendi · var", avatar(P.me, 58, { draft: d, state: "own" }))}
${cell("Yükleniyor", avatar(P.mert, 58, { draft: d, state: "new", cls: "ring-loading" }))}
${theme === "light" ? "" : `<div class="rs-sizes">${[24, 32, 40, 58, 96].map((s) => `<div class="rs-c">${avatar(P.ayse, s, { draft: d, state: "new", segs: segs ? segsNew(2) : undefined })}<span>${s}</span></div>`).join("")}</div>`}</div>`;
  };
  return `<div class="rspec">${box("dark")}${box("light")}</div>`;
}

// ------------------------------------------------------------------ settings + menus (shared, draft-tinted)
function privacyCard(d, theme) {
  return `<div class="card hk-card hk-${d}">
<div class="cr"><span class="tile">${ic("Circle", 18, "bold")}</span><div class="ct"><b>Hikâyeler</b><span>Hikâyeler 24 saat sonra kendiliğinden silinir.</span></div></div>
<div class="cr"><div class="ct"><b>Kimler görebilir</b><span>Sunucu üyeleri ve tanımadığın kişiler hikâyelerini hiçbir zaman göremez.</span></div><div class="optline"><span class="radio"></span><b>Sadece arkadaşlar (Önerilen)</b><span class="lockchip">${ic("Lock", 13, "fill")} Sabit</span></div></div>
<div class="cr"><div class="ct"><b>Hikâyemi gizle</b><span>Seçtiğin arkadaşlar halkayı ve hikâyelerini görmez.</span></div><span class="pill">${avatar(P.burak, 20, {})} Burak</span><span class="pill">${avatar(P.emre, 20, {})} Emre</span><span class="pill">${ic("PencilSimple", 13)} Düzenle</span></div>
<div class="cr"><div class="ct"><b>Yanıtlar ve tepkiler</b><span>Yanıtlar sohbete hikâyeden alıntıyla düşer.</span></div><div class="seg"><span class="on">Arkadaşlar</span><span>Kapalı</span></div></div>
<div class="cr"><div class="ct"><b>Sessize aldıkların</b><span>Halkaları gri kalır, hikâyeleri sona eklenir.</span></div><span class="pill">${avatar(P.can, 20, {})} Can</span><span class="pill">${avatar(P.kaan, 20, {})} Kaan</span></div>
<div class="cr"><div class="ct"><b>Yanıt ve tepki bildirimleri</b><span>Biri hikâyene yanıt verince ya da tepki bırakınca.</span></div><span class="sw on"></span></div></div>`;
}
function settingsDesk(d, theme, o = {}) {
  const nav = [["UserCircle", "Hesabım"], ["User", "Profil"], ["Lock", "Gizlilik", 1], ["ShieldCheck", "Güvenlik"], ["Bell", "Bildirimler"], ["SpeakerHigh", "Ses ve Görüntü"], ["Palette", "Görünüm"], ["Storefront", "Mağaza"]];
  const prev = `<div class="prev-col"><h4>Başkaları ne görüyor</h4>
<div class="pv">${avatar(P.ayse, 34, { draft: d, state: "own" })}<div class="pt"><b>Arkadaş</b><span>Halkayı ve hikâyelerini görür</span></div><span class="pill ok">${ic("Check", 13, "bold")} Görür</span></div>
<div class="pv">${avatar(P.kaan, 34, {})}<div class="pt"><b>Sunucu üyesi</b><span>Halka hiç görünmez</span></div><span class="pill no">${ic("EyeSlash", 13)} Göremez</span></div>
<div class="pv">${avatar({ initial: "D", bg: "#5d6377" }, 34, {})}<div class="pt"><b>Diğerleri</b><span>Halka hiç görünmez</span></div><span class="pill no">${ic("EyeSlash", 13)} Göremez</span></div></div>`;
  const main = `<div class="set"><div class="set-nav"><div class="sn-h">KULLANICI AYARLARI</div>${nav.map(([i, l, on]) => `<div class="sn ${on ? "on" : ""}">${ic(i, 18)}${l}</div>`).join("")}</div>
<div class="set-body"><h2>Gizlilik</h2><div class="sub">Kimin neyi gördüğünü buradan yönet.</div><div class="set-grid">${privacyCard(d, theme)}${prev}</div></div></div>`;
  return K.deskWindow(theme, { column: K.homeColumn(d, deskRows(d, { n: 7, act: false }), { own: "own" }), main, cls: "win-set" });
}
function settingsPhone(d, zoom) {
  return K.phone(`<div class="pset"><div class="pset-h glass-c">${ic("CaretLeft", 20, "bold")}</div><h1>Gizlilik</h1>
<div class="pset-sec">HİKÂYELER</div><div class="pset-card glass-h">
<div class="pset-r"><div><b>Kimler görebilir</b><span>Sadece arkadaşlar (Önerilen)</span></div>${ic("Lock", 16, "fill")}</div>
<div class="pset-r"><div><b>Hikâyemi gizle</b><span>Burak, Emre</span></div>${ic("CaretRight", 16, "bold")}</div>
<div class="pset-r"><div><b>Yanıtlar ve tepkiler</b><span>Arkadaşlar</span></div>${ic("CaretRight", 16, "bold")}</div>
<div class="pset-r"><div><b>Sessize aldıkların</b><span>Can, Kaan</span></div>${ic("CaretRight", 16, "bold")}</div></div>
<div class="pset-note">${ic("Info", 14)} Hikâyeler yalnızca kabul ettiğin arkadaşlarına görünür ve 24 saat sonra silinir. Sunucu üyeleri göremez.</div>
<div class="pset-sec">BİLDİRİMLER</div><div class="pset-card glass-h"><div class="pset-r"><div><b>Yanıt ve tepkiler</b></div><span class="sw on"></span></div><div class="pset-r"><div><b>Arkadaşların yeni hikâyesi</b><span>Kapalı: sadece halka görünür</span></div><span class="sw"></span></div></div></div>`, { theme: "dark", zoom });
}
function dmContextMenu(theme) {
  return `<div class="menu" style="left:300px;top:160px"><div class="mi">${ic("UserCircle", 18)}Profil</div><div class="mi">${ic("ChatCircle", 18)}Mesaj gönder</div><div class="mi">${ic("Phone", 18)}Sesli ara</div><div class="msep"></div><div class="mi">${ic("Play", 18, "fill")}Hikâyeyi aç<small>2 yeni</small></div><div class="mi hl">${ic("EyeSlash", 18)}Hikâyelerini sessize al</div><div class="msep"></div><div class="mi">${ic("Check", 18)}Okundu işaretle</div><div class="mi">${ic("BellSlash", 18)}Sohbeti sessize al</div><div class="mi red">${ic("Prohibit", 18)}Engelle</div></div>`;
}
const mutedToast = () => `<div class="toast" style="right:20px;top:58px"><span class="tic">${ic("EyeSlash", 18)}</span><div class="tt"><b>Ayşe'nin hikâyeleri sessize alındı</b><span>Ona haber verilmez. Halkası gri kalır.</span></div><span class="tbtn">Geri al</span></div>`;
function phoneViewerMenu(d, zoom, own) {
  const o = { kind: own ? "lake" : "photo", who: own ? P.me : P.ayse, n: 2, cur: 0, p: 0.4, paused: 1, own };
  const items = own
    ? `<div class="am">Hikâyeyi kaydet${ic("DownloadSimple", 20)}</div><div class="am">Hikâye ayarları${ic("Gear", 20)}</div><div class="am red">Hikâyeyi sil${ic("Trash", 20)}</div>`
    : `<div class="am">Profili aç${ic("UserCircle", 20)}</div><div class="am">Hikâyelerini sessize al${ic("EyeSlash", 20)}</div><div class="am red">Bildir${ic("Flag", 20)}</div>`;
  return K.phone(phoneViewerInner(d, o) + `<div class="ph-dim"></div><div class="act-menu glass-h" style="bottom:92px">${items}</div><div class="act-menu glass-h cancel" style="bottom:30px"><div class="am c">Vazgeç</div></div>`, { theme: "dark", bare: 1, statusInk: "ink-w", homeDark: 1, zoom, cls: `pvw pvw-${d}` });
}
function phoneLongPress(d, zoom) {
  return K.phone(`${K.phHeader(d, "Sohbetler", {})}<div class="ph-list">${phoneRows(d, { n: 6 })}</div><div class="ph-dim blur"></div><div class="lp-row">${K.phRow(d, P.ayse, { ring: "new", segs: segsNew(2), status: "on", prev: "Moda'daki fotoğrafı hikâyeme...", time: "18:45" })}</div><div class="act-menu glass-h lp-menu" style="top:298px"><div class="am">Hikâyeyi aç${ic("Play", 20, "fill")}</div><div class="am">Profili aç${ic("UserCircle", 20)}</div><div class="am">Hikâyelerini sessize al${ic("EyeSlash", 20)}</div><div class="am">Sohbeti sabitle${ic("PushPin", 20)}</div><div class="am red">Engelle${ic("Prohibit", 20)}</div></div>`, { theme: "dark", zoom });
}

// ------------------------------------------------------------------ desktop viewers per draft
const SIDE_KINDS = { mert: "streak", zeynep: "video", can: "badge", elif: "game" };
function neighbour(d, key, w, h, op) {
  const s = SETS[key];
  const it = s.items[0];
  const bg = it.k === "photo" || it.k === "video" || it.k === "lake" ? K.thumb(it.k) : K.story(it.k);
  return `<div class="nb nb-${d}" style="width:${w}px;height:${h}px;opacity:${op}"><div class="st nb-st">${bg}</div><div class="nb-sh"></div><div class="nb-c">${avatar(s.p, Math.round(w * 0.3), { draft: d, state: key === "elif" ? "seen" : "new", segs: segsNew(s.items.length) })}<b>${s.p.name}</b><span>${it.t}</span></div></div>`;
}
function deskViewer(d, theme, o) {
  const base = d === "c" ? null : deskHome(d, theme, { overlay: "__OV__" });
  if (d === "a") {
    const W = 360, H = 640, L = 420, T = 82;
    const ov = `<div class="scrim"></div><div class="ov">
<div class="dva-left">${neighbour(d, "can", 150, 267, 0.45)}${neighbour(d, "zeynep", 196, 348, 0.7)}</div>
<div class="dva-card" style="left:${L}px;top:${T}px">${storyCard("a", o, W, H)}</div>
<div class="dva-right">${neighbour(d, "mert", 196, 348, 0.7)}${neighbour(d, "elif", 150, 267, 0.45)}</div>
<div class="dva-arrow l glass-v">${ic("CaretLeft", 20, "bold")}</div><div class="dva-arrow r glass-v">${ic("CaretRight", 20, "bold")}</div>
<div class="dva-close glass-v">${ic("X", 20, "bold")}</div>${o.side || ""}</div>`;
    return base.replace("__OV__", ov);
  }
  if (d === "b") {
    const W = 383, H = 680, L = 408, T = 60;
    const bgKind = o.kind;
    const ov = `<div class="dvb"><div class="dvb-bg">${bgKind === "photo" || bgKind === "video" || bgKind === "lake" ? K.thumb(bgKind) : K.story(bgKind)}</div><div class="dvb-dim"></div>
<div class="dvb-brand">${K.markGlyph(22, "#fff")}<b>Hikâyeler</b></div><div class="dvb-close">${ic("X", 26, "bold")}</div>
<div class="dvb-left">${neighbour(d, "can", 132, 235, 0.5)}${neighbour(d, "zeynep", 160, 284, 0.75)}</div>
<div class="dvb-card" style="left:${L}px;top:${T}px">${storyCard("b", o, W, H)}</div>
<div class="dvb-right">${neighbour(d, "mert", 160, 284, 0.75)}${neighbour(d, "elif", 132, 235, 0.5)}</div>
<div class="dvb-arrow l">${ic("CaretLeft", 18, "bold")}</div><div class="dvb-arrow r">${ic("CaretRight", 18, "bold")}</div>${o.side || ""}</div>`;
    return base.replace("__OV__", ov);
  }
  // C: docked page in the main area
  return K.deskWindow(theme, { column: homeDesk("c", theme, { storiesAct: 1, act: false }).column, main: storiesPageC(o), cls: "" });
}
function storiesPageC(o) {
  const people = [["me", 1], ["ayse"], ["mert"], ["can"], ["zeynep", 1], ["elif", 1]];
  const curKey = o.own ? "me" : o.whoKey || "ayse";
  const list = people.map(([k, seen]) => {
    const s = SETS[k];
    const lab = k === "me" ? "Hikâyen" : s.p.name;
    return `<div class="cpl ${k === curKey ? "is-act" : ""}">${avatar(s.p, 40, { draft: "c", state: k === "me" ? "own" : seen ? "seen" : "new", segs: seen || k === "me" ? segsSeen(s.items.length) : segsNew(s.items.length) })}<div><b>${lab}</b><span>${s.items[s.items.length - 1].t}${seen || k === "me" ? "" : ` · ${s.items.length} yeni`}</span></div></div>`;
  }).join("");
  const right = o.own
    ? `<div class="cdet"><div class="cdet-h"><b>Görenler</b><span>14</span></div><div class="vlist">${[[P.ayse, "12 dk önce", 1], [P.mert, "40 dk önce"], [P.can, "1 sa önce", 1], [P.zeynep, "2 sa önce"], [P.elif, "2 sa önce"], [P.selin, "3 sa önce"]].map(([p, t, r]) => `<div class="vr">${avatar(p, 34, {})}<div class="vt"><b>${p.name}</b><span>${t}</span></div>${r ? `<span class="vre">${ic("Heart", 16, "fill")}</span>` : ""}</div>`).join("")}</div><div class="cdet-f">${ic("Lock", 12, "fill")} Bu listeyi yalnızca sen görürsün.</div><div class="cdet-acts"><span class="btn gh sm">${ic("DownloadSimple", 15)} Kaydet</span><span class="btn gh sm red">${ic("Trash", 15)} Sil</span></div></div>`
    : `<div class="cdet"><div class="cdet-who">${avatar(o.who, 44, { draft: "c", state: "new", segs: segsNew(o.n || 1) })}<div><b>${esc(o.who.full)}</b><span>${o.time || "3 sa"} önce · ${K.KIND_LABEL[o.kind]}</span></div></div>
${{ photo: `<div class="cdet-cap">"Moda'da gün batımı"</div>`, video: `<div class="cdet-cap">"Konser çıkışı"</div>`, text: `<div class="cdet-cap">Yazı hikâyesi · 21:00 buluşması</div>` }[o.kind] || ""}<div class="cdet-sec">TEPKİ BIRAK</div><div class="cdet-re">${K.REACTS.map(([nm, c]) => `<span style="color:${c}">${ic(nm, 20, "fill")}</span>`).join("")}</div>
<div class="cdet-sec">YANITLA</div><div class="cdet-field">${{ ayse: "Ayşe'ye", mert: "Mert'e", zeynep: "Zeynep'e", can: "Can'a", elif: "Elif'e" }[o.who.handle] || "Ona"} yanıt yaz...</div><div class="cdet-hint">${ic("Info", 12)} Yanıtın DM'de hikâyeden alıntıyla gider.</div>
<div class="cdet-tools"><span>${ic("Pause", 15, "fill")} Duraklat</span><span>${ic("EyeSlash", 15)} Sessize al</span></div></div>`;
  return `<div class="cpage"><div class="cpage-h"><b>Hikâyeler</b><span class="pill">${ic("Lock", 12, "fill")} Sadece arkadaşlar</span><i></i><span class="btn pri sm">${ic("Plus", 15, "bold")} Hikâye ekle</span></div>
<div class="cpage-b"><div class="cplist"><div class="cpl-sec">BUGÜN</div>${list}</div><div class="cstage"><div class="cstage-card">${storyCard("c", o, 330, 587)}</div><div class="cstage-nav l">${ic("CaretLeft", 18, "bold")}</div><div class="cstage-nav r">${ic("CaretRight", 18, "bold")}</div></div>${right}</div></div>`;
}

// ------------------------------------------------------------------ composer
const TYPES = [["Image", "Fotoğraf / Video", "photo"], ["TextAa", "Yazı", "text"], ["Fire", "Seri kartı", "streak"], ["Medal", "Rozet kartı", "badge"], ["MusicNotes", "Şu an", "now"]];
const audience = (cls = "") => `<div class="aud ${cls}">${ic("Users", 15, "fill")}<span>Sadece arkadaşların görür</span><i>·</i><span>24 saat</span></div>`;
const COLORS = ["linear-gradient(160deg,#5B3FD9,#587AF5 55%,#2FB8D9)", "linear-gradient(160deg,#ff5c8a,#ff9a6b)", "linear-gradient(160deg,#0f9b8e,#3fd1a0)", "linear-gradient(160deg,#1b1d29,#3a3f5c)", "linear-gradient(160deg,#ffb443,#ff6a3d)", "linear-gradient(160deg,#7c5cff,#c05cff)"];
function streakPicker(compact) {
  const r = (p, n, tier, sel) => `<div class="pk ${sel ? "on" : ""}">${avatar(p, 36, {})}<div><b>${p.name} ile</b><span>${n} gün · ${["Kor", "Kıvılcım", "Alev", "Ateş", "Kızıl"][tier]}</span></div>${K.flame(tier, 26)}<span class="pk-r ${sel ? "on" : ""}"></span></div>`;
  return `<div class="pklist">${r(P.mert, 30, 4, 1)}${r(P.zeynep, 12, 2)}${r(P.can, 7, 2)}${compact ? "" : r(P.elif, 4, 1)}</div>`;
}
function badgePicker() {
  const cells = [["İlk 100", 1, "Efsanevi"], ["Gece kuşu", 0, "Nadir"], ["1. yıl", 0, "Nadir"], ["Dost", 0, "Nadir"]];
  return `<div class="bgrid">${cells.map(([n, sel, t], k) => `<div class="bcell ${sel ? "on" : ""}">${k === 0 ? K.badge(54) : `<div class="bgen t${k}">${ic(["Moon", "Star", "UsersThree"][k - 1], 24, "fill")}</div>`}<b>${n}</b><span>${t}</span></div>`).join("")}</div>`;
}
function nowPicker() {
  return `<div class="nowlist"><div class="nowc on"><div class="nowart m">${ic("MusicNotes", 22, "fill")}</div><div><b>Kuzey Işıkları</b><span>Lale Kaya · şu an çalıyor</span></div><span class="pk-r on"></span></div><div class="nowc"><div class="nowart g">${ic("GameController", 22, "fill")}</div><div><b>Minecraft</b><span>1 sa 12 dk · oynuyorsun</span></div><span class="pk-r"></span></div><div class="nowhint">${ic("Info", 13)} Etkinlik paylaşımın kapalıysa bu kart boş gelir. Uygulama adı yazılır, logo kullanılmaz.</div></div>`;
}
function composerDesk(d, theme, o) {
  const sel = o.sel;
  const preview = sel === "photo" ? `<div class="st cmp-st" style="width:${o.pw}px;height:${o.ph}px">${K.story("photo", { capTop: 56 })}<div class="cmp-sel" style="top:${o.ph * 0.56 - 10}px"></div></div>`
    : sel === "streak" ? `<div class="st cmp-st" style="width:${o.pw}px;height:${o.ph}px">${K.story("streak")}</div>`
      : sel === "badge" ? `<div class="st cmp-st" style="width:${o.pw}px;height:${o.ph}px">${K.story("badge")}</div>`
        : sel === "now" ? `<div class="st cmp-st" style="width:${o.pw}px;height:${o.ph}px">${K.story("music")}</div>`
          : `<div class="st cmp-st" style="width:${o.pw}px;height:${o.ph}px">${K.story("text")}</div>`;
  const opts = sel === "photo" ? `<div class="opt-h">Yazı</div><div class="opt-field">Moda'da gün batımı<i class="caret"></i></div><div class="opt-h">Yazı stili</div><div class="seg"><span class="on">Etiket</span><span>Sade</span><span>Vurgulu</span></div><div class="opt-h">Renk</div><div class="dots">${["#fff", "#141826", "#587AF5", "#ff5c8a", "#ffb443", "#30d158"].map((c, k) => `<i class="${k === 0 ? "on" : ""}" style="background:${c}"></i>`).join("")}</div><div class="opt-h">Medya</div><div class="opt-media"><div class="om">${K.thumb("photo")}</div><span class="btn gh sm">${ic("ArrowsClockwise", 14)} Değiştir</span><span class="opt-note">JPG, PNG, MP4 · en çok 60 sn</span></div>`
    : sel === "streak" ? `<div class="opt-h">Hangi seri</div>${streakPicker()}<div class="opt-note">Sadece ikinizin de arkadaş olduğu seriler listelenir. Kartta iki kişinin adı ve fotoğrafı görünür.</div>`
      : sel === "badge" ? `<div class="opt-h">Hangi rozet</div>${badgePicker()}`
        : sel === "now" ? `<div class="opt-h">Şu an</div>${nowPicker()}`
          : `<div class="opt-h">Arka plan</div><div class="dots big">${COLORS.map((c, k) => `<i class="${k === 0 ? "on" : ""}" style="background:${c}"></i>`).join("")}</div><div class="opt-h">Yazı tipi</div><div class="seg"><span class="on">Kalın</span><span>Sade</span><span>Daktilo</span></div>`;
  return { preview, opts };
}

window.DRAFTS = { cardThumb, SETS, SEQ, segsNew, segsSeen, deskRows, phoneRows, trayB, trayC, chrome, storyCard, phoneViewerInner, phoneViewer, deskHome, homeDesk, hoverCard, serverColumn, serverChat, profilePop, phoneSohbetler, phoneFriends, phoneChat, phoneProfile, ringSpec, settingsDesk, settingsPhone, dmContextMenu, mutedToast, phoneViewerMenu, phoneLongPress, deskViewer, neighbour, TYPES, audience, COLORS, streakPicker, badgePicker, nowPicker, composerDesk, quickReactB, kindIcon, STATIC };
})();
