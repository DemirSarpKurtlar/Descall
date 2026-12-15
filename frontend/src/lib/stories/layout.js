/**
 * Pure layout rules of the story viewer and composer (draft B "Tam ekran") and the push link
 * parameter. No React; selftest layout.selftest.mjs.
 */
export function titlebarHeight() {
  if (typeof document === "undefined") return 0;
  const v = getComputedStyle(document.documentElement).getPropertyValue("--electron-titlebar-h");
  return Number.parseFloat(v) || 0;
}

export function isPhoneLayout() {
  if (typeof window === "undefined") return false;
  return document.documentElement.classList.contains("glass-ui") || window.innerWidth <= 640;
}

/** Card size and how many neighbours fit on each side. */
export function viewerLayout(w, h, tb = 0) {
  const avail = Math.max(240, h - tb);
  let ch = Math.max(320, avail - 60);
  let cw = (ch * 383) / 680;
  if (cw > w - 100) {
    cw = Math.max(220, w - 100);
    ch = (cw * 680) / 383;
  }
  const side = (w - cw) / 2;
  const inW = ch * 0.4176 * 0.5634;
  const outW = ch * 0.3456 * 0.5617;
  const nb = side >= 24 + inW + 22 + outW + 20 ? 2 : side >= 24 + inW + 20 ? 1 : 0;
  return { cw: Math.round(cw), ch: Math.round(ch), nb, arrows: side >= 52 };
}

/** Canvas size and place (desktop): centred, moved left / down when the panel would cover it. */
export function composerLayout(w, h) {
  const top = 18;
  let kh = Math.min(h - top - 122, 760);
  let kw = (kh * 9) / 16;
  const right = 17 + 58 + 24 + 340 + 22; // tools + gap + panel + margin
  let kx = Math.min(w / 2, w - right - kw / 2);
  let kt = top;
  if (kx - kw / 2 < 250) kt = 70; // clear the header
  if (kt !== top) {
    kh = Math.min(h - kt - 122, 760);
    kw = (kh * 9) / 16;
    kx = Math.min(w / 2, w - right - kw / 2);
  }
  if (kx - kw / 2 < 22) {
    kw = Math.max(200, w - right - 44);
    kh = (kw * 16) / 9;
    kx = 22 + kw / 2;
  }
  return { kw: Math.round(kw), kh: Math.round(kh), kx: Math.round(kx), kt };
}

/** `?story=<id>` of a push link: a safe id or null. */
export function storyIdFromSearch(search) {
  try {
    const v = new URLSearchParams(String(search || "")).get("story");
    return v && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}
