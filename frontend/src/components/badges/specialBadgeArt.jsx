// Special badge art (approved mockup 2026-10-26, KK22 added 2026-11-06, İlk Selam 2026-11-27, Seri 100 / 500 / 1000 2026-12-04): 41 hand-drawn
// glyphs on a 24 grid inside a tier frame. #11 Bug Hunter keeps its art; its level (I / II / III confirmed-bug
// tiers, backend/lib/bugHunter/model.js) is a small pip overlay (LEVEL_PIPS). Pure presentation: names, descriptions and holder counts come from the server
// catalog (GET /api/special-badges/catalog) and the i18n tables in badges.{en,tr}.js.
import { useId } from "react";

export const TIERS = {
  tekil:    { rim: ["#ffd1f0", "#8ff3ff", "#ffe79a", "#c7b4ff"], core: ["#2a1840", "#0d0b1c"], glyph: ["#ffffff", "#ffe6fb"], glow: "rgba(255,170,240,.55)" },
  efsanevi: { rim: ["#ffe7a6", "#c98a1b"], core: ["#4a3410", "#1a1206"], glyph: ["#fff6da", "#ffd36b"], glow: "rgba(255,196,64,.45)" },
  epik:     { rim: ["#e6cfff", "#7a45c9"], core: ["#3a1f5e", "#140b24"], glyph: ["#f8f0ff", "#d5b4ff"], glow: "rgba(176,120,255,.4)" },
  nadir:    { rim: ["#cfe4ff", "#3d78d6"], core: ["#183966", "#0a1528"], glyph: ["#f2f8ff", "#a9cdff"], glow: "rgba(90,150,255,.38)" },
};
export const TIER_ORDER = ["tekil", "efsanevi", "epik", "nadir"];

const P = (d) => ({ d });
// The DM serisi flame, small, in the top half of the 24 grid (seri100 / seri500 / seri1000).
const SERI_FLAME = "M12 2.4c1.2 2.7 4.1 4.2 4.1 7.9 0 2.4-1.8 4-4.1 4s-4.1-1.6-4.1-4c0-2 1.1-3.2 2.1-4.3.2 1.4.8 2.2 1.5 2.5-.3-2-.2-4.1.5-6.1z"
const T = (text, size = 9.5, extra = {}) => ({ text, size, ...extra });

// glyph: array of {d} stroke paths, {text} (optional y baseline and ls letter spacing),
// {circle:[cx,cy,r]}, {dot:[cx,cy,r]}.
// Facebook (#36) keeps the Nadir frame with its own blue tint; an original "f" stroke, not Meta's logo.
export const BADGE_ART = [
  { id: "no001", tier: "tekil", g: [T("#001", 8.4)] },
  // KK22 (owner pick 2026-11-06: draft C shape, draft E colours): two mirrored K's back to
  // back over "22", in its own red-black frame. Tekil: one holder at a time.
  { id: "kk22", tier: "tekil", tint: { core: ["#5a0f1c", "#12060a"], rim: ["#ffd0d6", "#ff4d6a", "#ffb36b", "#ff7aa8"], glyph: ["#ffffff", "#ffe1e6"], glow: "rgba(255,80,110,.55)" },
    g: [P("M10.6 3.8v10.4 M13.4 3.8v10.4"), P("M10.6 9l-4.6-5.2 M10.6 9l-4.6 5.2 M13.4 9l4.6-5.2 M13.4 9l4.6 5.2"), T("22", 6.6, { y: 21.2, ls: 0.2 })] },
  { id: "kurucu", tier: "efsanevi", g: [P("M3.8 20h16.4"), P("M6.2 20v-7.2a5.8 5.8 0 0 1 4.1-5.55 M17.8 20v-7.2a5.8 5.8 0 0 0-4.1-5.55"), P("M10.2 4h3.6l-.7 4.6h-2.2z"), P("M9.6 20v-5.2a2.4 2.4 0 0 1 4.8 0V20")] },
  { id: "demironayli", tier: "efsanevi", g: [P("M12 3l2.1 1.6 2.6-.3 1 2.4 2.4 1-.3 2.6L21 12l-1.6 2.1.3 2.6-2.4 1-1 2.4-2.6-.3L12 21l-2.1-1.6-2.6.3-1-2.4-2.4-1 .3-2.6L3 12l1.6-2.1-.3-2.6 2.4-1 1-2.4 2.6.3z"), P("M8.7 12.2l2.3 2.3 4.3-4.5")] },
  { id: "og", tier: "efsanevi", g: [T("OG", 10.5)] },
  { id: "efsane", tier: "efsanevi", g: [P("M4.6 17.5 3.6 8.2l5 3.9L12 6l3.4 6.1 5-3.9-1 9.3z"), P("M5 20.5h14"), { dot: [12, 6, 1.1] }] },
  { id: "sonsuz", tier: "efsanevi", g: [P("M12 12c-1.8-2.4-3.3-3.7-5.2-3.7a3.7 3.7 0 0 0 0 7.4c1.9 0 3.4-1.3 5.2-3.7s3.3-3.7 5.2-3.7a3.7 3.7 0 0 1 0 7.4c-1.9 0-3.4-1.3-5.2-3.7z")] },
  { id: "kazanan", tier: "efsanevi", g: [P("M8 4.5h8v4.6a4 4 0 0 1-8 0z"), P("M8 6.2H5.6a2.6 2.6 0 0 0 2.6 3.4"), P("M16 6.2h2.4a2.6 2.6 0 0 1-2.6 3.4"), P("M12 13.1v3.2"), P("M9 16.3h6l.6 3.7H8.4z")] },
  { id: "ilk100", tier: "efsanevi", g: [T("100", 8.6), P("M6.5 17.6h11")] },
  { id: "alfa", tier: "epik", g: [P("M17.6 8.3c-.7 4.7-2.3 9.2-5.7 9.2-2.9 0-4.9-2.3-4.9-5.1S9 7 11.9 7c3.6 0 4.6 4.9 6.6 10.5")] },
  { id: "v1", tier: "epik", g: [T("v1", 10.5)] },
  { id: "bughunter", tier: "epik", leveled: true, g: [{ circle: [12, 12, 7.2] }, P("M12 2.8v3 M12 18.2v3 M2.8 12h3 M18.2 12h3"), P("M12 9.6c1.3 0 2.1 1 2.1 2.6s-.8 2.6-2.1 2.6-2.1-1-2.1-2.6.8-2.6 2.1-2.6z"), P("M9.9 11.4l-1.2-.6 M14.1 11.4l1.2-.6 M9.9 13.4l-1.2.5 M14.1 13.4l1.2.5")] },
  { id: "partner", tier: "epik", g: [{ circle: [9.3, 12, 5] }, { circle: [14.7, 12, 5] }] },
  { id: "yapimci", tier: "epik", g: [P("M12 3.5l5.6 7.2L12 20.5 6.4 10.7z"), P("M12 3.5v7.3"), { circle: [12, 12.3, 1.5] }] },
  { id: "finalist", tier: "epik", g: [P("M8.2 3.5l2.4 6.2 M15.8 3.5l-2.4 6.2"), { circle: [12, 15, 5.6] }, { circle: [12, 15, 2.4] }] },
  { id: "turnuva", tier: "epik", g: [P("M3.5 4H8v6H3.5 M8 7h4 M3.5 14H8v6H3.5 M8 17h4 M12 7v10 M12 12h7.3"), { dot: [20.2, 12, 1.4] }] },
  { id: "moderator", tier: "epik", g: [P("M12 3.5l7 2.6v5.4c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6.1z"), P("M8.8 12.2l2.2 2.2 4.2-4.4")] },
  { id: "ekip", tier: "epik", g: [P("M12 8.4 7.4 15.6 M12 8.4l4.6 7.2 M8.6 17.3h6.8"), { circle: [12, 6.2, 2.3] }, { circle: [6.3, 17.3, 2.3] }, { circle: [17.7, 17.3, 2.3] }] },
  { id: "kayipkod", tier: "epik", g: [P("M8.5 4.5c-2 0-2.5 1-2.5 2.5v2.3c0 1.2-.7 2.2-2 2.7 1.3.5 2 1.5 2 2.7V17c0 1.5.5 2.5 2.5 2.5"), P("M15.5 4.5c2 0 2.5 1 2.5 2.5v2.3c0 1.2.7 2.2 2 2.7-1.3.5-2 1.5-2 2.7V17c0 1.5-.5 2.5-2.5 2.5"), { dot: [10, 12, 1.1] }, { dot: [14, 12, 1.1] }] },
  { id: "saat1000", tier: "epik", g: [P("M7 3.5h10 M7 20.5h10"), P("M8 3.5c0 4 4 5.5 4 8.5s-4 4.5-4 8.5 M16 3.5c0 4-4 5.5-4 8.5s4 4.5 4 8.5"), P("M10 18.3h4")] },
  { id: "sezon1", tier: "epik", g: [T("S1", 10.5)] },
  { id: "beta", tier: "nadir", g: [P("M9 20.5V7.6a3.5 3.5 0 0 1 7 0c0 1.9-1.4 3.2-3.3 3.3 2.4 0 4.3 1.6 4.3 3.9s-1.9 3.8-4.2 3.8c-1.5 0-2.8-.6-3.8-1.6")] },
  { id: "tester", tier: "nadir", g: [P("M9.5 3.5h5 M10.5 3.5v5.2L5.8 17a2 2 0 0 0 1.7 3h9a2 2 0 0 0 1.7-3l-4.7-8.3V3.5"), P("M7.6 14.6h8.8")] },
  { id: "oneri", tier: "nadir", g: [P("M9.2 17.6h5.6 M10.2 20.5h3.6"), P("M8.6 14.2A6 6 0 1 1 15.4 14.2c-.7.6-1 1.4-1 2.3v1.1H9.6v-1.1c0-.9-.3-1.7-1-2.3z")] },
  { id: "destekci", tier: "nadir", g: [P("M12 19.5s-7-4.3-7-9.3A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.2c0 5-7 9.3-7 9.3z")] },
  { id: "katkici", tier: "nadir", g: [P("M5 8.5h3.4a2 2 0 1 1 3.6 0H15.5v3.4a2 2 0 1 1 0 3.6v3.5H5v-3.5a2 2 0 1 0 0-3.6z")] },
  { id: "dost", tier: "nadir", g: [{ circle: [9, 8.3, 2.5] }, { circle: [15.6, 9.2, 2.2] }, P("M4.4 18.5a4.6 4.6 0 0 1 9.2 0 M12.3 18.5a3.9 3.9 0 0 1 7.6-.6")] },
  { id: "yilbasi26", tier: "nadir", g: [P("M12 3.5v17 M4.6 7.75l14.8 8.5 M4.6 16.25l14.8-8.5"), P("M10 4.8 12 6.6l2-1.8 M10 19.2l2-1.8 2 1.8 M5.2 10.3l2.6-.6-.8-2.6 M18.8 13.7l-2.6.6.8 2.6 M5.2 13.7l2.6.6-.8 2.6 M18.8 10.3l-2.6-.6.8-2.6")] },
  { id: "ekim29", tier: "nadir", g: [T("29", 10.5), P("M17.6 4.2l.6 1.3 1.4.2-1 1 .2 1.4-1.2-.7-1.3.7.3-1.4-1-1 1.4-.2z")] },
  { id: "gece", tier: "nadir", g: [P("M15.8 4.2a7.6 7.6 0 1 0 4 13A6.2 6.2 0 0 1 15.8 4.2z"), { dot: [18.4, 7.4, 0.9] }, { dot: [20.4, 10.6, 0.7] }] },
  { id: "sessiz", tier: "nadir", g: [P("M4.5 15v-2.5a7.5 7.5 0 0 1 15 0V15"), P("M4.5 14.5H7v5H6a1.5 1.5 0 0 1-1.5-1.5z M19.5 14.5H17v5h1a1.5 1.5 0 0 0 1.5-1.5z")] },
  { id: "e404", tier: "nadir", g: [T("404", 8.6)] },
  { id: "glitch", tier: "nadir", g: [P("M6.5 5.5h10v4h-10z"), P("M8.8 9.5h10v4h-10z"), P("M5.2 13.5h10v4.5h-10z")] },
  { id: "yil1", tier: "nadir", g: [{ circle: [12, 12, 8] }, T("1", 11)] },
  { id: "hergun", tier: "nadir", g: [P("M5 6.5h14v13H5z M5 10.2h14 M9 4v4 M15 4v4"), P("M9.3 15l1.9 1.9 3.6-3.8")] },
  // İlk Selam (#38, growth onboarding): two chat bubbles, the front one "typing" its first hello.
  { id: "ilkselam", tier: "nadir", g: [P("M10.2 4.4h8.6a2.1 2.1 0 0 1 2.1 2.1v4.7a2.1 2.1 0 0 1-2.1 2.1h-.6v2.5l-2.9-2.5"), P("M4.6 8.6h9a2.1 2.1 0 0 1 2.1 2.1v5a2.1 2.1 0 0 1-2.1 2.1H9.4l-3.3 2.9v-2.9H4.6a2.1 2.1 0 0 1-2.1-2.1v-5a2.1 2.1 0 0 1 2.1-2.1z"), { dot: [6.4, 13.2, 1.05] }, { dot: [9.1, 13.2, 1.05] }, { dot: [11.8, 13.2, 1.05] }] },
  { id: "ilkarama", tier: "nadir", g: [P("M8.7 4.8l2 4.2-1.8 1.4a10 10 0 0 0 5 5l1.4-1.8 4.2 2-.5 2.7a2 2 0 0 1-2 1.6A14 14 0 0 1 4.4 7.3a2 2 0 0 1 1.6-2z"), P("M15.2 4.4l.7-1.6 M18.2 7.2l1.6-.7 M17.1 5.6l1.3-1.3")] },
  { id: "facebook", tier: "nadir", tint: { core: ["#2f6fe4", "#0e2a6b"], rim: ["#e3eeff", "#4f8cff"], glow: "rgba(96,160,255,.5)" }, g: [{ d: "M11.3 20.2V10.3a4.4 4.4 0 0 1 4.4-4.4h1.2 M7.9 12.1h7.6", w: 2.9 }] }, 
  // DM serisi milestones (#39-#41, Dec 2026): the streak flame over the day count, like the
  // StreakMedal in components/streaks/StreakIcons.jsx. 100 keeps the blue Nadir frame (the 100-day
  // flame is blue), 500 wears the emerald flame's tint, 1000 the legend flame's colours.
  { id: "seri100", tier: "nadir", g: [P(SERI_FLAME), T("100", 7.6, { y: 21.4 })] },
  { id: "seri500", tier: "epik", tint: { core: ["#0f4a3a", "#06140f"], rim: ["#d4fff0", "#1fbf8f"], glyph: ["#f0fff8", "#9ff5d4"], glow: "rgba(60,220,160,.42)" }, g: [P(SERI_FLAME), T("500", 7.6, { y: 21.4 })] },
  { id: "seri1000", tier: "efsanevi", tint: { core: ["#2a1d4a", "#0b0a1c"], rim: ["#8a6bff", "#4fd6ff", "#ffd75a", "#fff3c2"], glyph: ["#ffffff", "#fff1c2"], glow: "rgba(140,170,255,.5)" }, g: [P(SERI_FLAME), T("1000", 6.4, { y: 21.2, ls: "-.5" })] },
  // 60 more (owner pick 18 Dec 2026, "birebir", drafts /mnt/project-files/descall-report/rozetler/, data
  // html/newBadges.cjs = this list): #42-#71 earned automatically (auto: lib/autoBadges/rules.js; hidden =
  // "???" until earned: gecekusu, gizligecit), #72-#101 given only by hand (hand: grant_mode admin_only).
  { id: "cenedusuk", tier: "nadir", auto: true, g: [{ d: "M4.5 5h15a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H11l-4.5 3.3v-3.3h-2a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" }, { d: "M7 9.2h10 M7 12.3h6.5" }] },
  { id: "klavyecanavari", tier: "epik", auto: true, g: [{ d: "M3.5 8h17a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 16.5v-7A1.5 1.5 0 0 1 3.5 8z" }, { d: "M6.2 8 7.3 4.6 8.6 8 M15.4 8l1.3-3.4L17.8 8" }, { d: "M8.5 15.3h7" }, { dot: [6, 11.2, 0.8] }, { dot: [9, 11.2, 0.8] }, { dot: [12, 11.2, 0.8] }, { dot: [15, 11.2, 0.8] }, { dot: [18, 11.2, 0.8] }] },
  { id: "seslinotcu", tier: "nadir", auto: true, g: [{ d: "M12 3.5a2.6 2.6 0 0 1 2.6 2.6v5a2.6 2.6 0 0 1-5.2 0v-5A2.6 2.6 0 0 1 12 3.5z" }, { d: "M6.8 11a5.2 5.2 0 0 0 10.4 0" }, { d: "M12 16.2v3.3 M9.2 19.5h5.6" }, { d: "M3.6 9.2v3.6 M20.4 9.2v3.6" }] },
  { id: "durtmeustasi", tier: "nadir", auto: true, g: [{ d: "M9.4 20.5v-4.6l-2.3-2.3a1.35 1.35 0 0 1 1.9-1.9l.4.4V6.3a1.45 1.45 0 0 1 2.9 0v4.8 M12.3 11.1V9.9a1.45 1.45 0 0 1 2.9 0v1.4 M15.2 11.3a1.45 1.45 0 0 1 2.9 0v3c0 3-1.6 5.1-4.2 6.2" }, { d: "M7.3 4.2l1.4 1 M14.3 4.2l-1.4 1 M10.85 1.9v1.1" }] },
  { id: "emojiyagmuru", tier: "nadir", auto: true, g: [{ circle: [12, 13.5, 6.6] }, { dot: [9.8, 12.2, 0.95] }, { dot: [14.2, 12.2, 0.95] }, { d: "M9.3 15.1a3.2 3.2 0 0 0 5.4 0" }, { d: "M5.2 3.2v1.8 M12 2.6v1.8 M18.8 3.2v1.8" }] },
  { id: "kamuoyu", tier: "nadir", auto: true, g: [{ d: "M4.5 6.5h8 M4.5 11.5h12.5 M4.5 16.5h5.5" }, { dot: [4.5, 6.5, 1.3] }, { dot: [4.5, 11.5, 1.3] }, { dot: [4.5, 16.5, 1.3] }, { d: "M14.6 16.4l1.7 1.7 3.3-3.5" }] },
  { id: "mikrofonisindi", tier: "nadir", auto: true, g: [{ circle: [12, 8, 4.2] }, { d: "M8 8.6h8" }, { d: "M12 12.2v8.3 M8.6 20.5h6.8" }, { d: "M4.6 5.2c-.9 1 .9 2 0 3s.9 2 0 3 M19.4 5.2c-.9 1 .9 2 0 3s.9 2 0 3" }] },
  { id: "maratoncu", tier: "epik", auto: true, g: [{ circle: [12, 13.5, 7] }, { d: "M10.2 3.5h3.6 M12 3.5v3" }, { d: "M12 13.5V9.6 M12 13.5l2.9 1.9" }, { d: "M18 6.8l1.4-1.4" }] },
  { id: "ekranyildizi", tier: "nadir", auto: true, g: [{ d: "M3.5 4.5h17v11h-17z" }, { d: "M9 19.5h6 M12 15.5v4" }, { d: "M12 6.8L12.88 8.99L15.23 9.15L13.43 10.66L14 12.95L12 11.7L10 12.95L10.57 10.66L8.77 9.15L11.12 8.99z" }] },
  { id: "kalabalikmasa", tier: "nadir", auto: true, g: [{ circle: [12, 12.5, 3.6] }, { dot: [12, 4.9, 1.7] }, { dot: [19.23, 10.15, 1.7] }, { dot: [16.47, 18.65, 1.7] }, { dot: [7.53, 18.65, 1.7] }, { dot: [4.77, 10.15, 1.7] }] },
  { id: "sabahkusu", tier: "nadir", auto: true, g: [{ d: "M3 17h18 M7.5 20h9" }, { d: "M6 17a6 6 0 0 1 12 0" }, { d: "M12 9.3V7.3 M6.6 11.6 5.2 10.2 M17.4 11.6l1.4-1.4" }, { d: "M14.8 4.6c.8-.8 1.6-.8 2.3 0 .7-.8 1.5-.8 2.3 0" }] },
  { id: "sosyalkelebek", tier: "nadir", auto: true, g: [{ d: "M12 7.5v10 M12 7.5l-1.6-2.6 M12 7.5l1.6-2.6" }, { d: "M12 11.3C10.8 7 7.6 4.8 5.2 5.6 3.4 6.2 4 9.6 6.4 10.8c1.6.8 3.6.8 5.6.5z M12 11.3C13.2 7 16.4 4.8 18.8 5.6c1.8.6 1.2 4-1.2 5.2-1.6.8-3.6.8-5.6.5z" }, { d: "M12 12.2c-1.8.1-5.4.8-5.4 3.6 0 1.9 1.9 2.6 3.4 1.6 1.2-.8 1.8-3 2-5.2z M12 12.2c1.8.1 5.4.8 5.4 3.6 0 1.9-1.9 2.6-3.4 1.6-1.2-.8-1.8-3-2-5.2z" }] },
  { id: "mahallemuhtari", tier: "epik", auto: true, g: [{ d: "M3.5 19.5v-6.5l4-3.5 4 3.5v6.5 M12.5 19.5v-8.5l4-3.5 4 3.5v8.5 M2.5 19.5h19" }, { d: "M16.5 7.5V3.5l2.8 1.1-2.8 1.1" }, { d: "M6.5 19.5v-2.5h2v2.5" }] },
  { id: "cetelideri", tier: "nadir", auto: true, g: [{ circle: [12, 10.4, 2.4] }, { circle: [6, 12.4, 2] }, { circle: [18, 12.4, 2] }, { d: "M7.6 19.5a4.4 4.4 0 0 1 8.8 0 M2.6 19.5a3.4 3.4 0 0 1 5.4-2.7 M21.4 19.5a3.4 3.4 0 0 0-5.4-2.7" }, { d: "M9.6 6.6 10.2 4 12 5.4 13.8 4l.6 2.6z" }] },
  { id: "kalesahibi", tier: "epik", auto: true, g: [{ d: "M4.5 20.5V9h3v2H10V9h4v2h2.5V9h3v11.5z" }, { d: "M10.2 20.5v-3.3a1.8 1.8 0 0 1 3.6 0v3.3" }, { d: "M12 9V3.5 M12 3.5l3 1.1-3 1.1" }] },
  { id: "gezgin", tier: "nadir", auto: true, g: [{ circle: [12, 12, 8] }, { d: "M15 9l-1.8 4.2L9 15l1.8-4.2z" }, { d: "M12 2.8v1.6 M12 19.6v1.6 M2.8 12h1.6 M19.6 12h1.6" }] },
  { id: "kivilcim", tier: "nadir", auto: true, g: [{ d: "M11 3.5c.6 3.9 1.9 5.6 5.5 6.5-3.6.9-4.9 2.6-5.5 6.5-.6-3.9-1.9-5.6-5.5-6.5 3.6-.9 4.9-2.6 5.5-6.5z" }, { d: "M18 14.5c.25 1.5.8 2.2 2.1 2.5-1.3.3-1.85 1-2.1 2.5-.25-1.5-.8-2.2-2.1-2.5 1.3-.3 1.85-1 2.1-2.5z" }] },
  { id: "kapiacan", tier: "nadir", auto: true, g: [{ d: "M5 20.5v-16h8v16 M3 20.5h12" }, { d: "M5 4.5l5 1.6v15.6" }, { dot: [8.6, 13, 0.8] }, { d: "M15.8 12.5h5 M19 10.5l2 2-2 2" }] },
  { id: "stilikonu", tier: "nadir", auto: true, g: [{ d: "M3 10h18 M4.2 10c0 3.3 1 4.9 3.4 4.9s3.3-1.6 3.3-4.9 M13.1 10c0 3.3.9 4.9 3.3 4.9s3.4-1.6 3.4-4.9" }, { d: "M18.5 3.2v3.2 M16.9 4.8h3.2" }] },
  { id: "koleksiyoncu", tier: "epik", auto: true, g: [{ d: "M4.5 4.5H11V11H4.5z M13 4.5h6.5V11H13z M4.5 13H11v6.5H4.5z" }, { d: "M16.25 12.85L17.13 15.14L19.58 15.27L17.68 16.81L18.31 19.18L16.25 17.85L14.19 19.18L14.82 16.81L12.92 15.27L15.37 15.14z" }] },
  { id: "hediyepaketi", tier: "nadir", auto: true, g: [{ d: "M4.5 10h15v3h-15z M5.5 13h13v7.5h-13z M12 10v10.5" }, { d: "M12 10c-1.2-3.8-5.5-4.4-5.5-2 0 1.5 2.8 2 5.5 2z M12 10c1.2-3.8 5.5-4.4 5.5-2 0 1.5-2.8 2-5.5 2z" }] },
  { id: "kasadolu", tier: "epik", auto: true, g: [{ d: "M5.5 7.5c0-1.4 2.9-2.5 6.5-2.5s6.5 1.1 6.5 2.5-2.9 2.5-6.5 2.5-6.5-1.1-6.5-2.5z" }, { d: "M5.5 7.5v9c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-9 M5.5 12c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5" }, { d: "M20.6 2.8v2.6 M19.3 4.1h2.6" }] },
  { id: "populer", tier: "epik", auto: true, g: [{ d: "M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" }, { circle: [12, 12, 2.8] }, { dot: [12, 12, 1] }, { d: "M12 2.5v1.6 M5.4 4.4l1 1.2 M18.6 4.4l-1 1.2" }] },
  { id: "hikayeci", tier: "nadir", auto: true, g: [{ d: "M13.53 4.15A8 8 0 0 1 19 8.12 M19.94 11.03A8 8 0 0 1 17.85 17.46 M15.38 19.25A8 8 0 0 1 8.62 19.25 M6.15 17.46A8 8 0 0 1 4.06 11.03 M5 8.12A8 8 0 0 1 10.47 4.15" }, { d: "M12 8.8v6.4 M8.8 12h6.4" }] },
  { id: "gundem", tier: "epik", auto: true, g: [{ d: "M3.5 17.5l5.2-5.2 3.6 3.6 7.7-7.7 M15 8.2h5v5" }, { d: "M3.5 20.5h17" }] },
  { id: "mudavim", tier: "nadir", auto: true, g: [{ d: "M5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 11h1.4a2.2 2.2 0 0 1 0 4.4h-1.8 M4 20.8h13" }, { d: "M8.4 3.6c-.7.8.7 1.6 0 2.4 M12.4 3.6c-.7.8.7 1.6 0 2.4" }] },
  { id: "gorevavcisi", tier: "nadir", auto: true, g: [{ circle: [11, 13, 7.5] }, { circle: [11, 13, 3.8] }, { dot: [11, 13, 1.2] }, { d: "M11 13l8-8 M16.5 4.5h3v3" }] },
  { id: "kalkan", tier: "nadir", auto: true, g: [{ d: "M12 3.5l7 2.6v5.4c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6.1z" }, { circle: [12, 10.6, 1.9] }, { d: "M12 12.5v3.2" }] },
  { id: "gecekusu", tier: "epik", auto: true, hidden: true, tint: { core: ["#16264f", "#060a1a"], rim: ["#e8eeff", "#6f86ff", "#ffd86b", "#9fb2ff"], glyph: ["#fff7d6", "#ffd86b"], glow: "rgba(120, 140, 255, .5)" }, g: [{ d: "M6 8.5 5 4.5l3.5 2.2A8 8 0 0 1 12 6a8 8 0 0 1 3.5.7L19 4.5l-1 4c1 1.3 1.5 2.9 1.5 4.7 0 4.4-3.4 7.3-7.5 7.3s-7.5-2.9-7.5-7.3c0-1.8.5-3.4 1.5-4.7z" }, { circle: [9.2, 12, 2.1] }, { circle: [14.8, 12, 2.1] }, { dot: [9.2, 12, 0.85] }, { dot: [14.8, 12, 0.85] }, { d: "M11.2 14.9l.8 1.2.8-1.2" }] },
  { id: "gizligecit", tier: "efsanevi", auto: true, hidden: true, tint: { core: ["#0d3b26", "#04120b"], rim: ["#d8ffe9", "#2bd67b", "#7af0ff", "#b6ff6b"], glyph: ["#f0fff6", "#8dffc0"], glow: "rgba(60, 230, 140, .5)" }, g: [{ d: "M7 7.6l2.4-2.4 2.4 2.4 M12.2 7.6l2.4-2.4 2.4 2.4 M7 16.4l2.4 2.4 2.4-2.4 M12.2 16.4l2.4 2.4 2.4-2.4" }, { text: "BA", size: 6.2, y: 14.2, ls: "0" }] },
  { id: "altinkalp", tier: "efsanevi", hand: true, g: [{ d: "M12 19.5s-7-4.3-7-9.3A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.2c0 5-7 9.3-7 9.3z" }, { d: "M8.2 10.6a1.8 1.8 0 0 1 1.6-1.4" }, { d: "M19.6 2.6v2.8 M18.2 4h2.8" }] },
  { id: "yilinoyuncusu", tier: "tekil", hand: true, g: [{ d: "M12 5.6L13.29 8.82L16.76 9.05L14.09 11.28L14.94 14.65L12 12.8L9.06 14.65L9.91 11.28L7.24 9.05L10.71 8.82z" }, { d: "M5 9.5c-1 4 1 8 5 10 M19 9.5c1 4-1 8-5 10" }, { d: "M5.3 13.1l-1.6-.4 M6.9 16.3l-1.4.6 M18.7 13.1l1.6-.4 M17.1 16.3l1.4.6" }] },
  { id: "ayinyildizi", tier: "epik", hand: true, g: [{ d: "M13.6 4.2a7.8 7.8 0 1 0 6 12.8A6.3 6.3 0 0 1 13.6 4.2z" }, { d: "M16.9 6.1L17.58 7.87L19.47 7.97L17.99 9.16L18.49 10.98L16.9 9.95L15.31 10.98L15.81 9.16L14.33 7.97L16.22 7.87z" }] },
  { id: "bilgikupu", tier: "epik", hand: true, g: [{ d: "M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z M4.5 7.7 12 12l7.5-4.3 M12 12v8.5" }] },
  { id: "fanart", tier: "nadir", hand: true, g: [{ d: "M12 4a8 8 0 0 0 0 16c1.3 0 1.8-.9 1.4-1.9-.5-1.2.3-2.3 1.6-2.3H17a3 3 0 0 0 3-3C20 7.9 16.4 4 12 4z" }, { dot: [7.9, 11.4, 1.1] }, { dot: [10, 7.9, 1.1] }, { dot: [14, 7.7, 1.1] }, { dot: [16.6, 10.8, 1.1] }] },
  { id: "yayinci", tier: "epik", hand: true, g: [{ dot: [12, 12, 2] }, { d: "M8.2 8.2a5.4 5.4 0 0 0 0 7.6 M15.8 8.2a5.4 5.4 0 0 1 0 7.6 M5.4 5.4a9.3 9.3 0 0 0 0 13.2 M18.6 5.4a9.3 9.3 0 0 1 0 13.2" }] },
  { id: "kampuselcisi", tier: "epik", hand: true, g: [{ d: "M2.5 9 12 4.5 21.5 9 12 13.5z" }, { d: "M6.5 11v4.5c0 1.6 2.5 3 5.5 3s5.5-1.4 5.5-3V11" }, { d: "M21.5 9v5" }] },
  { id: "rehber", tier: "nadir", hand: true, g: [{ d: "M12 3.5v17 M9 20.5h6" }, { d: "M12 5.5h6.4l2 2-2 2H12 M12 11.5H5.6l-2 2 2 2H12" }] },
  { id: "bekci", tier: "nadir", hand: true, g: [{ d: "M10 5.5a2 2 0 0 1 4 0" }, { d: "M8.5 5.5h7l-1 2h-5z M9.5 7.5h5l1 9h-7z M8 16.5h8v2.5H8z" }, { d: "M12 10c.8 1 1.2 1.7 1.2 2.4a1.2 1.2 0 0 1-2.4 0c0-.7.4-1.4 1.2-2.4z" }] },
  { id: "testflightpilotu", tier: "nadir", hand: true, g: [{ d: "M20.5 3.5 3.5 10.6l6.4 2.6 2.6 6.3z M9.9 13.2 20.5 3.5" }, { d: "M3.8 17.2l2.4-2.4 M6.8 20.2l2.4-2.4" }] },
  { id: "devkanali", tier: "nadir", hand: true, g: [{ d: "M3.5 5h17v14h-17z M3.5 8.5h17" }, { d: "M7.3 11.8l2.2 2.2-2.2 2.2 M11.8 16.2h4.6" }] },
  { id: "memelordu", tier: "nadir", hand: true, g: [{ circle: [12, 12, 8] }, { d: "M8 10.4c.6-.9 1.8-.9 2.4 0 M13.6 10.4c.6-.9 1.8-.9 2.4 0" }, { d: "M8 13.5h8a4 4 0 0 1-8 0z" }, { dot: [4.9, 14.6, 1] }, { dot: [19.1, 14.6, 1] }] },
  { id: "sunucumimari", tier: "epik", hand: true, g: [{ circle: [12, 5.3, 1.6] }, { d: "M11.2 6.7 6.6 19.6 M12.8 6.7l4.6 12.9" }, { d: "M7.8 15.6a7.4 7.4 0 0 0 8.4 0" }, { d: "M12 2.2v1.5" }] },
  { id: "topluluklideri", tier: "epik", hand: true, g: [{ d: "M4 10h3l9-4.5v13L7 14H4z" }, { d: "M7 14l1.2 5h2.6l-1-5" }, { d: "M18.8 9.5a3.5 3.5 0 0 1 0 5" }] },
  { id: "espor", tier: "epik", hand: true, g: [{ d: "M7 7h10a4.6 4.6 0 0 1 4.5 5.8l-1.1 4.1a2.3 2.3 0 0 1-4 .8L14.5 16h-5l-1.9 1.7a2.3 2.3 0 0 1-4-.8l-1.1-4.1A4.6 4.6 0 0 1 7 7z" }, { d: "M7.6 9.6v4 M5.6 11.6h4" }, { dot: [15.8, 12.8, 1.05] }, { dot: [18, 10.6, 1.05] }] },
  { id: "kaptan", tier: "efsanevi", hand: true, g: [{ circle: [12, 12, 5.4] }, { circle: [12, 12, 1.6] }, { d: "M12 10.4L12 3.4 M13.13 10.87L18.08 5.92 M13.6 12L20.6 12 M13.13 13.13L18.08 18.08 M12 13.6L12 20.6 M10.87 13.13L5.92 18.08 M10.4 12L3.4 12 M10.87 10.87L5.92 5.92" }] },
  { id: "hackathon", tier: "epik", hand: true, g: [{ d: "M5.5 5.5h13v9h-13z M3 18.5h18l-1.6-4h-14.8z" }, { d: "M12.8 7.3 10.6 10.6h2.8l-2.2 3.3" }] },
  { id: "kahraman", tier: "efsanevi", hand: true, g: [{ d: "M3.5 9.5c2.5-1.5 5.8-1.6 8.5.6 2.7-2.2 6-2.1 8.5-.6-.3 3.4-2.1 5.5-4.8 5.5-1.6 0-2.8-.9-3.7-2.4-.9 1.5-2.1 2.4-3.7 2.4-2.7 0-4.5-2.1-4.8-5.5z" }, { d: "M6.8 11.4c.9-.6 2-.6 2.9.1 M14.3 11.5c.9-.7 2-.7 2.9-.1" }] },
  { id: "sponsor", tier: "epik", hand: true, g: [{ d: "M3.5 7h17v10h-17z" }, { circle: [12, 12, 2.6] }, { dot: [6.4, 12, 0.9] }, { dot: [17.6, 12, 0.9] }] },
  { id: "basin", tier: "epik", hand: true, g: [{ d: "M5 5h11v14.5H6.5A1.5 1.5 0 0 1 5 18z M16 8.5h3V18a1.5 1.5 0 0 1-3 0" }, { d: "M7.5 8h6 M7.5 11h6 M7.5 14h4" }] },
  { id: "sakaci", tier: "nadir", hand: true, g: [{ d: "M5 18.5h14 M5 18.5 3.6 7.4 12 13.2l8.4-5.8L19 18.5 M12 13.2V5.2" }, { dot: [3.6, 6.2, 1.3] }, { dot: [12, 4, 1.3] }, { dot: [20.4, 6.2, 1.3] }] },
  { id: "hazineavcisi", tier: "epik", hand: true, g: [{ d: "M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z M9 4.5v13 M15 6.5v13" }, { d: "M10.9 10.4l2.2 2.2 M13.1 10.4l-2.2 2.2" }] },
  { id: "dj", tier: "nadir", hand: true, g: [{ circle: [11, 13, 7.5] }, { circle: [11, 13, 2.3] }, { dot: [11, 13, 0.8] }, { d: "M6.8 10.2a5 5 0 0 1 2.6-2.4" }, { d: "M20.5 3.5l-3.6 8.2" }] },
  { id: "sahne", tier: "nadir", hand: true, g: [{ d: "M3.5 4h17 M4.6 4c0 6 1 11 3.4 15.5 M19.4 4c0 6-1 11-3.4 15.5 M3.5 20h17" }, { d: "M12 8.2L12.82 10.27L15.04 10.41L13.33 11.83L13.88 13.99L12 12.8L10.12 13.99L10.67 11.83L8.96 10.41L11.18 10.27z" }] },
  { id: "vip", tier: "efsanevi", hand: true, g: [{ text: "VIP", size: 8.6 }] },
  { id: "kanka", tier: "efsanevi", hand: true, g: [{ d: "M10.3 13.7l3.4-3.4" }, { d: "M9.2 11.4 6.9 13.7a3 3 0 0 0 4.2 4.2l2.3-2.3 M14.8 12.6l2.3-2.3a3 3 0 0 0-4.2-4.2L10.6 8.4" }, { d: "M18.4 18.6s-2.4-1.5-2.4-3.2a1.3 1.3 0 0 1 2.4-.7 1.3 1.3 0 0 1 2.4.7c0 1.7-2.4 3.2-2.4 3.2z" }] },
  { id: "arastirmaci", tier: "nadir", hand: true, g: [{ circle: [10.5, 10.5, 6] }, { d: "M15 15l5 5" }, { d: "M8 12.6v-1.4 M10.5 12.6V8.6 M13 12.6v-2.6" }] },
  { id: "rozettasarimcisi", tier: "efsanevi", hand: true, g: [{ d: "M9.2 4L14.05 6.8L14.05 12.4L9.2 15.2L4.35 12.4L4.35 6.8z" }, { d: "M12.5 20.5v-2.1l6.4-6.4 2.1 2.1-6.4 6.4z M17.3 13.6l2.1 2.1" }] },
  { id: "muzisyen", tier: "epik", hand: true, g: [{ d: "M9 17.5V6l10-2v11.5 M9 9.2l10-2" }, { circle: [7, 17.5, 2] }, { circle: [17, 15.5, 2] }] },
  { id: "ayinsunucusu", tier: "epik", hand: true, g: [{ d: "M5 6.5h14v5H5z M5 13.5h14v5H5z" }, { dot: [8, 9, 0.9] }, { dot: [8, 16, 0.9] }, { d: "M11 9h5 M11 16h5" }, { d: "M19 1.8L19.56 3.23L21.09 3.32L19.9 4.29L20.29 5.78L19 4.95L17.71 5.78L18.1 4.29L16.91 3.32L18.44 3.23z" }] },
];
export const ART_BY_ID = Object.fromEntries(BADGE_ART.map((b) => [b.id, b]));

/** The grey "?" shown for a hidden badge (#70 Gece Kuşu, #71 Gizli Geçit) until it is earned. Not a catalog badge. */
export const LOCKED_ID = "locked";
export const LOCKED_ART = { id: "locked", tier: "nadir", tint: { core: ["#2a2d36", "#121318"], rim: ["#8a8f9c", "#4a4e59"], glyph: ["#c9ccd4", "#8a8f9c"], glow: "rgba(150, 155, 170, .22)" }, g: [{ d: "M9.2 8.6a2.8 2.8 0 1 1 4.3 2.4c-.9.6-1.5 1.2-1.5 2.4v.6" }, { dot: [12, 17.2, 1.15] }] };
const artOf = (id) => (id === LOCKED_ID ? LOCKED_ART : ART_BY_ID[id]);
/** Ids that stay "???" until earned. */
export const HIDDEN_IDS = BADGE_ART.filter((b) => b.hidden).map((b) => b.id);
/** Ids earned automatically (new set, with progress) and ids only the team can give (new set). */
export const AUTO_IDS = BADGE_ART.filter((b) => b.auto).map((b) => b.id);
export const HAND_IDS = BADGE_ART.filter((b) => b.hand).map((b) => b.id);

/** Frame + glow colours for a badge, Facebook's own tint included. */
export function tierPalette(id) {
  const a = artOf(id);
  if (!a) return TIERS.nadir;
  return a.tint ? { ...TIERS[a.tier], ...a.tint } : TIERS[a.tier];
}

export function framePath(tier) {
  switch (tier) {
    case "nadir": return "M20 4h24c9 0 16 7 16 16v24c0 9-7 16-16 16H20C11 60 4 53 4 44V20C4 11 11 4 20 4z";
    case "epik": return "M32 3.5c1.3 0 2.5.3 3.6 1l19 11c2.2 1.3 3.6 3.7 3.6 6.2v20.6c0 2.6-1.4 4.9-3.6 6.2l-19 11c-2.2 1.3-5 1.3-7.2 0l-19-11c-2.2-1.3-3.6-3.6-3.6-6.2V21.7c0-2.5 1.4-4.9 3.6-6.2l19-11c1.1-.7 2.3-1 3.6-1z";
    case "efsanevi": return "M32 3.2c.8 0 1.5.1 2.3.4l19.4 6.6c2 .7 3.3 2.5 3.3 4.6V30c0 13.6-8.6 24.4-23 30.4-1.3.6-2.7.6-4 0C15.6 54.4 7 43.6 7 30V14.8c0-2.1 1.3-3.9 3.3-4.6l19.4-6.6c.8-.3 1.5-.4 2.3-.4z";
    default: { // 8-point rosette
      const pts = [];
      for (let i = 0; i < 16; i++) { const a = (Math.PI / 8) * i - Math.PI / 2; const r = i % 2 ? 26.5 : 31; pts.push([32 + r * Math.cos(a), 32 + r * Math.sin(a)]); }
      return "M" + pts.map((p) => p.map((v) => v.toFixed(2)).join(" ")).join("L") + "Z";
    }
  }
}

/**
 * Bug Hunter level overlay (owner course correction 27 Nov 2026: the existing art stays, the level
 * is a small overlay): I / II / III pips along the bottom edge of the frame, violet, silver, gold.
 */
export const LEVEL_PIPS = {
  1: { n: 1, fill: ["#f3e9ff", "#a77df0"] },
  2: { n: 2, fill: ["#ffffff", "#aeb8cc"] },
  3: { n: 3, fill: ["#fff1b8", "#e0a526"] },
};
export const ROMAN = { 1: "I", 2: "II", 3: "III" };
export const levelOf = (v) => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));

function LevelPips({ level, small, gradId }) {
  const spec = LEVEL_PIPS[level];
  if (!spec) return null;
  const r = small ? 3.4 : 2.5;
  const gap = small ? 8.4 : 6.6;
  const y = small ? 53.2 : 52.4;
  const x0 = 32 - ((spec.n - 1) * gap) / 2;
  return (
    <g className="sb-pips" data-level={level}>
      {Array.from({ length: spec.n }, (_, i) => (
        <circle key={i} cx={x0 + i * gap} cy={y} r={r} fill={`url(#${gradId})`} stroke="#140b24" strokeOpacity=".75" strokeWidth={small ? 1.4 : 1} />
      ))}
    </g>
  );
}

/**
 * The badge itself. `label` is the accessible name; pass "" when the badge sits next to visible text.
 * `level` (1..3) draws the Bug Hunter level pips on a leveled badge (#11); other badges ignore it.
 */
export function SpecialBadgeIcon({ id, size = 48, className = "", label, level = 0 }) {
  const b = artOf(id);
  const raw = useId().replace(/[:]/g, "");
  if (!b) return null;
  const t = tierPalette(id);
  const key = (k) => `${raw}-${k}`;
  const d = framePath(b.tier);
  const small = size < 22;
  const glyphScale = b.tier === "efsanevi" ? 1.38 : b.tier === "tekil" ? 1.32 : 1.45;
  const gx = 32 - 12 * glyphScale, gy = (b.tier === "efsanevi" ? 30.5 : 32) - 12 * glyphScale;
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true, focusable: "false" };
  const pips = b.leveled && size >= 14 ? levelOf(level) : 0;
  return (
    <svg className={`sb-icon sb-${b.tier}${pips ? ` sb-lv${pips}` : ""}${className ? ` ${className}` : ""}`} data-level={pips || undefined} width={size} height={size} viewBox="0 0 64 64" {...a11y}>
      {label ? <title>{label}</title> : null}
      <defs>
        <radialGradient id={key("core")} cx="50%" cy="28%" r="78%">
          <stop offset="0" stopColor={t.core[0]} />
          <stop offset="1" stopColor={t.core[1]} />
        </radialGradient>
        <linearGradient id={key("rim")} x1="0" y1="0" x2="0.35" y2="1">
          {t.rim.map((c, i) => <stop key={i} offset={i / (t.rim.length - 1)} stopColor={c} />)}
        </linearGradient>
        <linearGradient id={key("sheen")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".26" />
          <stop offset=".46" stopColor="#fff" stopOpacity=".05" />
          <stop offset=".47" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={key("glyph")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={t.glyph[0]} />
          <stop offset="1" stopColor={t.glyph[1]} />
        </linearGradient>
        <clipPath id={key("clip")}><path d={d} /></clipPath>
        {pips ? (
          <linearGradient id={key("pip")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={LEVEL_PIPS[pips].fill[0]} />
            <stop offset="1" stopColor={LEVEL_PIPS[pips].fill[1]} />
          </linearGradient>
        ) : null}
      </defs>
      <path d={d} fill={`url(#${key("core")})`} />
      <g clipPath={`url(#${key("clip")})`}>
        <ellipse cx="32" cy="64" rx="30" ry="14" fill={t.glow} opacity=".55" />
        <rect x="0" y="0" width="64" height="64" fill={`url(#${key("sheen")})`} />
      </g>
      <path d={d} fill="none" stroke={`url(#${key("rim")})`} strokeWidth={small ? 4 : 2.4} strokeLinejoin="round" />
      {!small && <path d={d} fill="none" stroke="#000" strokeOpacity=".35" strokeWidth="1" transform="translate(32 32) scale(.9) translate(-32 -32)" />}
      <g transform={`translate(${gx} ${gy}) scale(${glyphScale})`}>
        <g transform="translate(0 .55)" opacity=".45">{renderGlyph(b.g, "#000", small)}</g>
        {renderGlyph(b.g, `url(#${key("glyph")})`, small)}
      </g>
      {pips ? <LevelPips level={pips} small={small} gradId={key("pip")} /> : null}
    </svg>
  );
}

function renderGlyph(g, paint, small) {
  const sw = small ? 2.4 : 1.75;
  return g.map((p, i) => {
    if (p.d) return <path key={i} d={p.d} fill="none" stroke={paint} strokeWidth={p.w ? (small ? p.w + 0.6 : p.w) : sw} strokeLinecap="round" strokeLinejoin="round" />;
    if (p.circle) return <circle key={i} cx={p.circle[0]} cy={p.circle[1]} r={p.circle[2]} fill="none" stroke={paint} strokeWidth={sw} />;
    if (p.dot) return <circle key={i} cx={p.dot[0]} cy={p.dot[1]} r={p.dot[2]} fill={paint} />;
    if (p.text) return <text key={i} x="12" y={p.y ?? 13 + p.size * 0.36} textAnchor="middle" fontSize={p.size} fontWeight="800" letterSpacing={p.ls ?? "-.4"} fontFamily='"SF Pro Rounded", "SF Pro Display", Inter, system-ui, sans-serif' fill={paint}>{p.text}</text>;
    return null;
  });
}
