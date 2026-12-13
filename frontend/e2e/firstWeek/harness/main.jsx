/* "İlk gün planı" harness. The real onboarding components inside a small stand-in of the app
   shell: desktop drawn like docs/design/first-week-v2/draft-b.html (window ?w x ?h, default
   1440x900; ?narrow=1 = list column closed, the main panel alone), phone like
   docs/design/first-week/draft-a.html (390x844). Every /api request is answered by capture.cjs
   (Playwright routes), the socket is local (window.__fwFire pushes a server event).
   Synthetic data only. */
import { useMemo } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/styles/design-tokens.css";
import { LocaleProvider } from "../../../src/context/LocaleContext.jsx";
import { ToastProvider } from "../../../src/context/ToastContext.jsx";
import { setToken } from "../../../src/lib/storage.js";
import { OnboardingProvider } from "../../../src/components/onboarding/OnboardingContext.jsx";
import { OnbListSlot, OnbMainSlot } from "../../../src/components/onboarding/slots.jsx";
import { Bell, Compass, Headphones, MessageSquare, Mic, Minus, Plus, Search, Settings, Square, Store, UserPlus, Users, X } from "../../../src/components/ui/Icon.jsx";

const q = new URLSearchParams(location.search);
try {
  localStorage.setItem("descall_language", q.get("lang") || "tr");
  localStorage.removeItem("descall:onb:inactive");
} catch {
  /* ignore */
}
setToken("harness-token");
const theme = q.get("theme") === "light" ? "light" : "dark";
const mode = q.get("mode") || "desk";
const narrow = q.get("narrow") === "1";
const winW = Number(q.get("w")) || 1440;
const winH = Number(q.get("h")) || 900;
document.documentElement.setAttribute("data-theme", theme);
document.body.style.margin = "0";
document.body.style.fontFamily = 'Inter, "Segoe UI", system-ui, sans-serif';
document.body.style.background = theme === "light" ? "#e9ecf5" : "#07080f";
document.body.style.color = theme === "light" ? "#14161c" : "#eef1fb";

function makeSocket() {
  const handlers = new Map();
  const sock = {
    connected: true,
    sent: [],
    on(ev, fn) {
      handlers.set(ev, [...(handlers.get(ev) || []), fn]);
    },
    off(ev, fn) {
      handlers.set(ev, (handlers.get(ev) || []).filter((x) => x !== fn));
    },
    emit(ev, p) {
      sock.sent.push({ ev, p });
    },
  };
  window.__fwFire = (ev, p) => (handlers.get(ev) || []).slice().forEach((fn) => fn(p));
  window.__fwSocket = sock;
  return sock;
}

const ME = { id: "00000000-0000-4000-8000-000000000001", username: "deniz", displayName: "Deniz", avatarUrl: null };
const MARK = "/brand/descall-mark.svg";

function Av({ text, h, size = 34, dot }) {
  return (
    <span className="h-av" style={{ "--h": h, width: size, height: size, fontSize: size * 0.36 }}>
      {text}
      {dot ? <i className={`h-dot ${dot}`} /> : null}
    </span>
  );
}

function Desk() {
  return (
    <div className="h-desk" style={{ width: winW, height: winH }}>
      <div className="h-tbar">
        <img className="h-mark" src={MARK} alt="" />
        Descall
        <span className="h-wc"><Minus size={14} /><Square size={12} /><X size={14} /></span>
      </div>
      <div className="h-dbody">
        <nav className="h-rail" aria-hidden="true">
          <span className="h-sv home act"><img src={MARK} alt="" /></span>
          <span className="h-sv dc"><img src={MARK} alt="" /></span>
          <span className="h-sv" style={{ "--h": 160 }}>KA</span>
          <span className="h-sv" style={{ "--h": 20 }}>MC</span>
          <span className="h-sv add"><Plus size={20} /></span>
          <span className="h-sv add disc"><Compass size={20} /></span>
        </nav>
        {narrow ? null : <aside className="h-side">
          <div className="h-srch"><Search size={14} />Ara veya sohbet başlat</div>
          <OnbListSlot isMobile={false} homeActive onHome={() => { window.__fwHome = (window.__fwHome || 0) + 1; }} />
          <div className="h-nav"><Users size={18} />Arkadaşlar<span className="h-n">1</span></div>
          <div className="h-nav"><Store size={18} />Mağaza</div>
          <div className="h-sec">Direkt mesajlar</div>
          <div className="h-dm act"><Av text="MA" h={28} dot="on" /><div>Mert<small>Akşam girelim mi?</small></div></div>
          <div className="h-dm dim"><span className="h-addav"><Plus size={14} /></span><div>Arkadaş ekle<small>Kullanıcı adı veya bağlantı</small></div></div>
          <div className="h-uvp">
            <Av text="DY" h={220} size={36} dot="on" />
            <div><div className="h-nm">Deniz</div><div className="h-st">Çevrimiçi</div></div>
            <span className="h-tools"><Mic size={16} /><Headphones size={16} /><Settings size={16} /></span>
          </div>
        </aside>}
        <main className="h-main"><OnbMainSlot isMobile={false} fallback={<div className="h-empty" data-testid="h-empty">Sohbetlerin burada</div>} /></main>
      </div>
    </div>
  );
}

function PhoneShell() {
  return (
    <div className="h-phone">
      <div className="h-sbar"><span>19:42</span><span className="h-isl" /><span className="h-sig">5G</span></div>
      <div className="h-scroll">
        <div className="h-top">
          <Av text="DY" h={220} size={38} />
          <span style={{ flex: 1 }} />
          <span className="h-gpill"><span className="h-coin" />60</span>
          <span style={{ flex: 1 }} />
          <span className="h-gbtn"><UserPlus size={18} /></span>
        </div>
        <h1 className="h-title">Başla</h1>
        <OnbListSlot isMobile />
      </div>
      <nav className="h-tabs">
        {[["Sohbetler", MessageSquare, true], ["Arkadaşlar", Users], ["Keşfet", Compass], ["Bildirimler", Bell], ["Mağaza", Store]].map(([label, I, on]) => (
          <span key={label} className={on ? "on" : ""}><I size={20} /><b>{label}</b></span>
        ))}
      </nav>
    </div>
  );
}

function App() {
  const socket = useMemo(makeSocket, []);
  const phone = mode !== "desk";
  return (
    <LocaleProvider>
      <ToastProvider>
      <OnboardingProvider
        me={ME}
        socket={socket}
        isMobile={phone}
        desktopApp={q.get("app") === "1"}
        servers={[]}
        onServerJoined={() => {}}
        onOpenChannel={() => {}}
        onLeaveServer={async () => {}}
        onOpenDm={(u) => { window.__fwDm = u; }}
        onCallUser={(u, type) => { window.__fwCall = { id: u?.id, type }; }}
        onOpenGroup={(g) => { window.__fwGroup = g; }}
        onOpenHome={() => { window.__fwHome = (window.__fwHome || 0) + 1; }}
        onOpenDownload={() => { window.__fwDownload = (window.__fwDownload || 0) + 1; }}
        onRefreshServers={() => {}}
      >
        {phone ? <PhoneShell /> : <Desk />}
      </OnboardingProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

const css = document.createElement("style");
css.textContent = `
.h-desk{margin:20px auto;border-radius:14px;overflow:hidden;position:relative;border:1px solid rgba(255,255,255,.1);
 box-shadow:0 40px 90px -30px rgba(0,0,0,.9);
 background:radial-gradient(700px 400px at 70% -10%,rgba(88,122,245,.22),transparent 60%),radial-gradient(600px 500px at 0% 100%,rgba(120,80,230,.16),transparent 60%),#0c0e18}
html[data-theme=light] .h-desk{border-color:rgba(0,0,0,.1);background:radial-gradient(700px 400px at 70% -10%,rgba(88,122,245,.16),transparent 60%),#eef0f6;box-shadow:0 30px 60px -30px rgba(0,0,0,.35)}
.h-tbar{height:38px;display:flex;align-items:center;gap:9px;padding:0 14px;font-size:12.5px;font-weight:650;color:#a2aac2;border-bottom:1px solid rgba(255,255,255,.05);background:rgba(8,9,16,.5)}
html[data-theme=light] .h-tbar{background:rgba(255,255,255,.6);color:#575961;border-color:rgba(0,0,0,.06)}
.h-mark{width:20px;height:20px}
.h-wc{margin-left:auto;display:flex;gap:18px;color:#6f7792}
.h-dbody{display:flex;height:calc(100% - 38px);padding:10px;gap:10px}
.h-rail{width:62px;flex:none;display:flex;flex-direction:column;align-items:center;gap:10px;padding:8px 0}
.h-sv{--h:220;width:44px;height:44px;border-radius:15px;display:grid;place-items:center;font-weight:750;font-size:14px;color:#fff;position:relative;
 background:linear-gradient(150deg,hsl(var(--h) 55% 46%),hsl(calc(var(--h) + 30) 50% 30%));box-shadow:inset 0 1px 0 rgba(255,255,255,.18)}
.h-sv img{width:26px;height:26px}
.h-sv.home{background:linear-gradient(150deg,#86a0ff,#4e6ff2)}
.h-sv.dc{background:linear-gradient(150deg,#3b4060,#262a3e)}
.h-sv.act::before{content:"";position:absolute;left:-10px;width:4px;height:26px;border-radius:0 4px 4px 0;background:#fff}
.h-sv.add{background:rgba(255,255,255,.06);color:#3ecf8e;border:1px dashed rgba(255,255,255,.14)}
.h-sv.disc{color:#a2aac2}
.h-side{width:262px;flex:none;display:flex;flex-direction:column;padding:12px 10px;gap:4px;border-radius:18px;
 background:rgba(22,25,38,.82);border:1px solid rgba(255,255,255,.08);box-shadow:inset 0 1px 0 rgba(255,255,255,.07)}
html[data-theme=light] .h-side{background:rgba(255,255,255,.72);border-color:rgba(0,0,0,.08)}
.h-srch{height:34px;border-radius:10px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.08);display:flex;align-items:center;gap:8px;padding:0 11px;font-size:12.5px;color:#6f7792;margin-bottom:8px}
html[data-theme=light] .h-srch{background:rgba(0,0,0,.04);border-color:rgba(0,0,0,.08)}
.h-nav{display:flex;align-items:center;gap:11px;height:38px;padding:0 10px;border-radius:10px;font-size:13.5px;font-weight:600;color:#a2aac2}
html[data-theme=light] .h-nav{color:#4b4f5c}
.h-n{margin-left:auto;font-size:11px;font-weight:800;background:#f0606e;color:#fff;border-radius:9px;padding:1px 6px}
.h-sec{font-size:11px;font-weight:700;letter-spacing:.09em;color:#6f7792;text-transform:uppercase;margin:14px 10px 6px}
.h-dm{display:flex;align-items:center;gap:10px;height:46px;padding:0 9px;border-radius:11px;font-size:13.5px;font-weight:600;color:#d8ddef}
html[data-theme=light] .h-dm{color:#23262f}
.h-dm small{display:block;font-size:11.5px;color:#6f7792;font-weight:500}
.h-dm.act{background:rgba(255,255,255,.07)}
html[data-theme=light] .h-dm.act{background:rgba(0,0,0,.05)}
.h-dm.dim{color:#8a91a8}
.h-addav{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;border:1px dashed rgba(255,255,255,.18);color:#6f7792}
.h-uvp{margin-top:auto;display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:14px;background:linear-gradient(180deg,rgba(88,122,245,.1),transparent),rgba(20,23,36,.85);border:1px solid rgba(255,255,255,.08)}
html[data-theme=light] .h-uvp{background:rgba(255,255,255,.8);border-color:rgba(0,0,0,.08)}
.h-nm{font-size:13px;font-weight:700}.h-st{font-size:11px;color:#6f7792}
.h-tools{margin-left:auto;display:flex;gap:10px;color:#a2aac2}
.h-main{flex:1;min-width:0;position:relative;display:flex;border-radius:18px;background:rgba(19,22,35,.74);-webkit-backdrop-filter:blur(30px) saturate(140%);backdrop-filter:blur(30px) saturate(140%);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.08),0 18px 48px rgba(0,0,0,.28);overflow:hidden}
html[data-theme=light] .h-main{background:rgba(255,255,255,.72);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.06),0 14px 36px -18px rgba(30,40,90,.25)}
.h-main > *{flex:1;min-width:0}
.h-av{--h:220;border-radius:50%;flex:none;display:inline-grid;place-items:center;position:relative;font-weight:700;color:#fff;
 background:linear-gradient(145deg,hsl(var(--h) 70% 62%),hsl(calc(var(--h) + 28) 62% 42%));box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.h-dot{position:absolute;right:-1px;bottom:-1px;width:31%;height:31%;border-radius:50%;background:#3ecf8e;border:2.5px solid #161926}
.h-empty{display:grid;place-items:center;opacity:.5}
.h-phone{width:390px;height:844px;margin:0 auto;position:relative;overflow:hidden;font-size:15px;
 background:radial-gradient(500px 360px at 30% -5%,rgba(88,122,245,.28),transparent 65%),radial-gradient(420px 380px at 100% 100%,rgba(120,80,230,.16),transparent 65%),#0b0d17}
html[data-theme=light] .h-phone{background:radial-gradient(500px 360px at 30% -5%,rgba(88,122,245,.18),transparent 65%),#eef0f6}
.h-sbar{height:50px;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0 36px;font-weight:650;font-size:15px}
.h-isl{width:120px;height:34px;border-radius:20px;background:#000}
.h-scroll{position:absolute;top:50px;left:0;right:0;bottom:0;overflow:auto;padding-bottom:110px}
.h-top{display:flex;align-items:center;gap:8px;padding:2px 16px 0}
.h-gbtn,.h-gpill{height:40px;min-width:40px;border-radius:20px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 12px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16);font-weight:700;color:#ffd27a}
.h-gbtn{color:inherit}
html[data-theme=light] .h-gbtn,html[data-theme=light] .h-gpill{background:rgba(255,255,255,.85);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.1);color:#a26a00}
.h-coin{width:14px;height:14px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9a8,#e7a531)}
.h-title{font-size:34px;font-weight:800;letter-spacing:-.03em;margin:14px 20px 10px}
.h-tabs{position:absolute;left:14px;right:14px;bottom:22px;height:66px;border-radius:33px;display:flex;justify-content:space-around;align-items:center;padding:0 6px;
 background:rgba(30,33,50,.86);-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16);z-index:5}
html[data-theme=light] .h-tabs{background:rgba(255,255,255,.88);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.1),0 10px 30px -10px rgba(0,0,0,.2)}
.h-tabs span{display:flex;flex-direction:column;align-items:center;gap:3px;width:66px;height:56px;justify-content:center;border-radius:28px;opacity:.72}
.h-tabs b{font-size:10.5px;font-weight:650}
.h-tabs span.on{opacity:1;background:rgba(88,122,245,.28)}
`;
document.head.appendChild(css);
createRoot(document.getElementById("root")).render(<App />);
