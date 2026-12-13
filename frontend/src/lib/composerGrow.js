/**
 * 3.0.0 (A2 §4.4): the composer grows with its text up to N lines, then
 * scrolls inside. iPhone (glass-ui) 5 lines, iPad 8, desktop keeps its
 * previous 120 px cap.
 */
export const IPHONE_MAX_LINES = 5;
export const IPAD_MAX_LINES = 8;
export const DESKTOP_MAX_PX = 120;

/** "iphone" | "ipad" | "desktop" */
export function composerDeviceClass({ glass = false, coarse = false } = {}) {
  if (glass) return "iphone";
  if (coarse) return "ipad";
  return "desktop";
}

export function maxComposerHeight({ device = "desktop", lineHeight = 24, paddingY = 0, borderY = 0 } = {}) {
  const lh = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 24;
  const chrome = (Number(paddingY) || 0) + (Number(borderY) || 0);
  if (device === "iphone") return Math.round(lh * IPHONE_MAX_LINES + chrome);
  if (device === "ipad") return Math.round(lh * IPAD_MAX_LINES + chrome);
  return Math.max(DESKTOP_MAX_PX, Math.round(lh + chrome));
}

/**
 * Height for the textarea given its natural scrollHeight.
 * Returns { height, scroll } where scroll=true means the cap was hit and the
 * field should scroll internally.
 */
export function composerHeight({ scrollHeight = 0, minHeight = 0, maxHeight = Infinity, borderY = 0 } = {}) {
  const natural = Math.max(Number(minHeight) || 0, (Number(scrollHeight) || 0) + (Number(borderY) || 0));
  const cap = Number.isFinite(maxHeight) ? maxHeight : natural;
  return { height: Math.min(natural, cap), scroll: natural > cap + 0.5 };
}

/**
 * Does this change need the full auto-grow measure (collapse to one line, read
 * scrollHeight, set the height)? That measure costs two forced style + layout
 * passes per keystroke, the biggest part of a keystroke on the phone
 * (e2e/perf/renderCount.perf.cjs, Dec 2026). Not needed when the text only
 * got longer at the end (typing), the field was not at its cap and the device
 * class is the same: the height can then only grow, and it grows only when the
 * content overflows, which the caller checks with one read
 * (scrollHeight > clientHeight). Deleting, replacing, a draft restore, a
 * send (text cleared) or a capped / scrolling field always measure.
 * `prev` = { text, scroll, device } of the last full measure (or null).
 */
export function growMeasureNeeded({ prev = null, text = "", device = "desktop" } = {}) {
  if (!prev || typeof prev.text !== "string") return true;
  if (prev.scroll || prev.device !== device) return true;
  const next = typeof text === "string" ? text : String(text ?? "");
  return !(next.length > prev.text.length && next.startsWith(prev.text));
}

/** Enter that belongs to an IME composition (Japanese, Chinese, Korean, Turkish-Q dead keys). */
export function isImeEnter(e) {
  if (!e) return false;
  return Boolean(e.isComposing || e.nativeEvent?.isComposing || e.keyCode === 229 || e.nativeEvent?.keyCode === 229);
}

/** Whether a keydown should send: plain Enter, not Shift+Enter, not mid-IME. */
export function shouldSendOnEnter(e, { composing = false } = {}) {
  if (!e || e.key !== "Enter") return false;
  if (e.shiftKey) return false;
  if (composing || isImeEnter(e)) return false;
  return true;
}

/**
 * Soft keyboards that commit "\n" as text instead of an Enter key (Samsung
 * Keyboard, Gboard while a word is still composing) only show up as a
 * beforeinput insertLineBreak / insertParagraph after a keydown that was
 * "Unidentified" (keyCode 229) or a composing Enter. On a touch keyboard that
 * newline sends like Enter does. A Shift+Enter keydown just before it is a
 * real newline; an Enter the composer already handled never reaches
 * beforeinput (its keydown was prevented).
 * `lastEnter` is { shift, at } from the latest Enter keydown, or null.
 */
export const LINE_BREAK_ENTER_MS = 120;

export function shouldSendOnLineBreakInput(inputType, { lastEnter = null, now = Date.now(), coarse = false } = {}) {
  if (!coarse) return false;
  if (inputType !== "insertLineBreak" && inputType !== "insertParagraph") return false;
  if (lastEnter && lastEnter.shift && now - lastEnter.at <= LINE_BREAK_ENTER_MS) return false;
  return true;
}

/**
 * min-height that holds a box at its current border-box height while the
 * field inside it is collapsed for measuring (min-height follows box-sizing).
 */
export function heldBoxHeight(borderBoxHeight, cs) {
  const h = Number(borderBoxHeight) || 0;
  if (!cs || cs.boxSizing === "border-box") return h;
  const n = (v) => parseFloat(v) || 0;
  return Math.max(0, h - n(cs.paddingTop) - n(cs.paddingBottom) - n(cs.borderTopWidth) - n(cs.borderBottomWidth));
}
