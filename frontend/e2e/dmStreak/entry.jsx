// DM serisi + Dürt gallery for screenshots (capture.cjs): every streak surface rendered with the
// real app styles, no backend. Query: lang, theme, solid, compact, name, count, scene.
import "../../src/styles.css";
import { createRoot } from "react-dom/client";
import { createElement as h } from "react";
import { LocaleProvider } from "../../src/context/LocaleContext.jsx";
import { loadI18nCatalogs } from "../../src/i18n/index.js";
import { MILESTONES } from "../../src/lib/dmStreakModel.js";
import StreakHeaderChip from "../../src/components/streaks/StreakHeaderChip.jsx";
import StreakRiskStrip from "../../src/components/streaks/StreakRiskStrip.jsx";
import TodayCard from "../../src/components/streaks/TodayCard.jsx";
import StreakCardPanel from "../../src/components/streaks/StreakCardPanel.jsx";
import StreakRestoreSheet from "../../src/components/streaks/StreakRestoreSheet.jsx";
import StreakCelebration from "../../src/components/streaks/StreakCelebration.jsx";
import StreakSheet from "../../src/components/streaks/StreakSheet.jsx";
import PokeBubble from "../../src/components/streaks/PokeBubble.jsx";
import PokeButton from "../../src/components/streaks/PokeButton.jsx";
import { StreakCapsuleView } from "../../src/components/streaks/StreakCapsule.jsx";
import { StreakBestView } from "../../src/components/streaks/StreakBest.jsx";
import { DmStreakSettingsView } from "../../src/components/streaks/DmStreakSettingsCard.jsx";

const q = new URLSearchParams(location.search);
const lang = q.get("lang") || "tr";
const scene = q.get("scene") || "inline";
const compact = q.get("compact") === "1";
const name = q.get("name") || "Elif";
document.documentElement.setAttribute("data-theme", q.get("theme") || "dark");
if (q.get("solid")) document.documentElement.classList.add("a11y-solid");
const H = 3600000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const peer = { id: "p1", username: "elif", displayName: name };
const me = { id: "me1", username: "deniz", displayName: "Deniz", descoinBalance: 340 };
const sock = { emit() {}, on() {}, off() {} };
const count = Number(q.get("count") || 12);
const next = MILESTONES.find((m) => m > count) || null;
const alive = { peerId: "p1", count, best: Math.max(20, count), status: "alive", doneToday: false, meToday: true, peerToday: false, startedOn: "2026-11-22", lastDay: "2026-12-03", nextMilestone: next, toNext: next ? next - count : 0, endsAt: iso(now + 5 * H) };
const risk = { ...alive, status: "risk", atRisk: true, meToday: false, endsAt: iso(now + 2 * H + 20 * 60000) };
const broken = { peerId: "p1", count: 0, best: 20, tier: 0, status: "broken", lastDay: "2026-12-02", restore: { count, until: iso(now + 26 * H + 5 * 60000), price: 100, freeLeft: 1 } };
const sheet = (cls, child) => h(StreakSheet, { onClose() {}, label: "x", className: cls }, child);

function App() {
  if (scene === "card") return sheet("is-card", h(StreakCardPanel, { view: { ...alive, meToday: true, peerToday: true, doneToday: q.get("done") === "1" }, peer, me, firsts: { me: now - 2 * H, peer: now - 3 * H }, freeRestoresLeft: 1, socket: sock, now, timeLeft: "5 sa", initialCollection: q.get("coll") === "1" }));
  if (scene === "cardbroken") return sheet("is-card", h(StreakCardPanel, { view: broken, peer, me, now, onRestore() {} }));
  if (scene === "restore") return sheet("is-restore", h(StreakRestoreSheet, { view: broken, peerName: name, peerId: "p1", freeLeft: Number(q.get("free") ?? 1), balance: 340, now }));
  if (scene === "cel") {
    const m = Number(q.get("m") || 100);
    return sheet("is-cel", h(StreakCelebration, { item: { id: "c", peerId: "p1", milestone: m, count: m, reward: Number(q.get("reward") ?? 150), badge: m >= 100 ? "seri100" : null }, peerName: name, onEquipBadge() {}, onClose() {} }));
  }
  return h("div", { style: { padding: 16, display: "grid", gap: 14, maxWidth: compact ? 390 : 900, boxSizing: "border-box" } },
    h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" } },
      h(StreakHeaderChip, { view: alive, peerName: name, compact, now }),
      h(StreakHeaderChip, { view: { ...alive, count: 97, nextMilestone: 100, toNext: 3 }, peerName: name, compact, now }),
      h(StreakHeaderChip, { view: risk, peerName: name, compact, now }),
      h(StreakHeaderChip, { view: broken, peerName: name, compact, now }),
      h(PokeButton, { socket: sock, peerId: "p9", peerName: name, variant: "header", prominent: true }),
      h(PokeButton, { socket: sock, peerId: "p8", peerName: name, variant: "header" }),
    ),
    h(TodayCard, { view: alive, peerName: name, meName: "Deniz", firsts: { me: null, peer: now - 3 * H }, now, timeLeft: "5 sa", compact, socket: sock, peerId: "p1" }),
    h(TodayCard, { view: risk, peerName: name, meName: "Deniz", firsts: { me: null, peer: null }, now, timeLeft: "2 sa 20 dk", compact, socket: sock, peerId: "p1" }),
    h(StreakRiskStrip, { view: risk, peerName: name, timeLeft: "2 sa 20 dk", socket: sock, peerId: "p1", minute: 1, compact }),
    h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
      h(StreakCapsuleView, { badge: { count: 12, tier: 2, risk: false, broken: false }, ring: true }),
      h(StreakCapsuleView, { badge: { count: 2, tier: 0, risk: false, broken: false }, size: "sm" }),
      h(StreakCapsuleView, { badge: { count: 312, tier: 8, risk: true, broken: false }, size: "lg" }),
      h(StreakCapsuleView, { badge: { count: 12, tier: 2, risk: false, broken: true }, restoreMs: 26 * H }),
    ),
    h("div", { style: { maxWidth: 360 } }, h(PokeBubble, { message: { id: "m1", mediaType: "poke", from: peer }, isOwn: false, peer, socket: sock })),
    h("div", { style: { maxWidth: 360 } }, h(PokeBubble, { message: { id: "m2", mediaType: "poke", from: me }, isOwn: true, peer, socket: sock })),
    h(StreakBestView, { best: 512 }),
    h(StreakBestView, { best: 512, compact: true }),
    h(DmStreakSettingsView, { settings: { showBest: true, notifyRisk: false, notifyBreak: true }, best: 120, active: 3 }),
  );
}

(async () => {
  await loadI18nCatalogs(lang);
  createRoot(document.getElementById("root")).render(h(LocaleProvider, { meLanguage: lang }, h(App)));
})();
