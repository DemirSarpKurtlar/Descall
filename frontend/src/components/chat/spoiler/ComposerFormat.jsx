/**
 * Spoiler in the composer (owner pick draft A "Buzlu cam", docs/design/spoiler/):
 *
 * - Format bar over a text selection (desktop, tablets, Android, mobile web): Kalın, İtalik,
 *   Üstü çizili, Kod, Bağlantı, then the Spoiler button with its "Ctrl Shift S" chip. It is
 *   drawn in document.body (overlay rule) at the selection, above the field.
 * - Keys while typing: Ctrl / Cmd + Shift + S spoiler, Ctrl / Cmd + B bold, Ctrl / Cmd + I italic.
 * - Right click on a selection: Kes, Kopyala, Kalın, İtalik, Kod, Spoiler olarak işaretle
 *   (the shared ContextMenu, so it wears the themed menu material).
 * - iPhone app: the system text menu gets a "Spoiler" item (DescallBridgeViewController,
 *   script message "descallSpoiler"); it calls window.__descallSpoilerSelection().
 *
 * Every change goes through document.execCommand("insertText") when it can, so Ctrl Z
 * undoes it like typing; else the value is set directly. Pure text rules: lib/spoiler.js.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "../../../context/LocaleContext";
import ContextMenu from "../../ui/ContextMenu.jsx";
import { Code, Copy, EyeOff, Link2, Scissors, TextB, TextItalic, TextStrikethrough } from "../../ui/Icon.jsx";
import { wrapMark, wrapSpoiler } from "../../../lib/spoiler.js";
import { isMacPlatform } from "../../../lib/shortcuts.js";
import { isNativeIosShell } from "../../../lib/glassUi.js";
import { copyText } from "../../../lib/copyText";
import "../../../styles/spoiler.css";

const MARKS = { bold: "**", italic: "*", strike: "~~", code: "`" };

/** Selection turned into a link: a bare "descall.com" gets https://, a URL stays. */
export function linkEdit(value, start, end) {
  const v = String(value ?? "");
  const sel = v.slice(start, end).trim();
  if (!sel || /\s/.test(sel) || /^https?:\/\//i.test(sel)) return null;
  const a = start + v.slice(start, end).indexOf(sel);
  const next = `${v.slice(0, a)}https://${sel}${v.slice(a + sel.length)}`;
  return { value: next, start: a, end: a + 8 + sel.length };
}

/** The new value + selection for one format kind, or null when nothing changes. */
export function formatEdit(kind, value, start, end) {
  if (kind === "spoiler") return wrapSpoiler(value, start, end);
  if (kind === "link") return linkEdit(value, start, end);
  const mark = MARKS[kind];
  return mark ? wrapMark(value, start, end, mark) : null;
}

/** The format kind a keydown means in the composer, or null. */
export function formatKeyOf(e) {
  const mod = isMacPlatform() ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return null;
  const code = String(e.code || "");
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : String(e.key || "").toLowerCase();
  if (e.shiftKey) return key === "s" ? "spoiler" : null;
  if (key === "b") return "bold";
  if (key === "i") return "italic";
  return null;
}

/** Applies `next` to the textarea: insertText over the changed part (undo keeps it), else set. */
function applyEdit(el, next, setMessage) {
  const old = el.value;
  const nv = next.value;
  let p = 0;
  while (p < old.length && p < nv.length && old[p] === nv[p]) p += 1;
  let s = 0;
  while (s < old.length - p && s < nv.length - p && old[old.length - 1 - s] === nv[nv.length - 1 - s]) s += 1;
  let done = false;
  try {
    el.focus();
    el.setSelectionRange(p, old.length - s);
    done = document.execCommand?.("insertText", false, nv.slice(p, nv.length - s)) === true && el.value === nv;
  } catch {
    done = false;
  }
  if (!done) setMessage(nv);
  const place = () => {
    try {
      el.setSelectionRange(next.start, next.end);
    } catch {
      /* detached */
    }
  };
  place();
  requestAnimationFrame(place);
}

/** Caret point of `index` inside a textarea (mirror element), in viewport px. */
function caretPoint(el, index) {
  const rect = el.getBoundingClientRect();
  try {
    const cs = getComputedStyle(el);
    const m = document.createElement("div");
    const props = ["boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderLeftWidth",
      "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform", "wordSpacing", "tabSize"];
    for (const k of props) m.style[k] = cs[k];
    m.style.position = "fixed";
    m.style.visibility = "hidden";
    m.style.whiteSpace = "pre-wrap";
    m.style.overflowWrap = "break-word";
    m.style.left = "-9999px";
    m.style.top = "0";
    m.textContent = el.value.slice(0, index);
    const mark = document.createElement("span");
    mark.textContent = "\u200b";
    m.appendChild(mark);
    document.body.appendChild(m);
    const x = rect.left + mark.offsetLeft - el.scrollLeft;
    const y = rect.top + mark.offsetTop - el.scrollTop;
    m.remove();
    return { x, y, rect };
  } catch {
    return { x: rect.left, y: rect.top, rect };
  }
}

function shortcutLabel() {
  return isMacPlatform() ? "Cmd Shift S" : "Ctrl Shift S";
}

/**
 * Composer formatting: returns { onKeyDown, onContextMenu, layer }. `onKeyDown(e)` is true
 * when the key was a format key (the composer then stops). `layer` = the bar + the menu.
 */
export default function useComposerFormat({ inputEl, setMessage, disabled = false }) {
  const { t } = useLocale();
  const [bar, setBar] = useState(null);
  const [menu, setMenu] = useState(null);
  const native = isNativeIosShell();
  const barRef = useRef(null);

  const run = useCallback((kind) => {
    const el = inputEl;
    if (!el || disabled) return false;
    const next = formatEdit(kind, el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0);
    if (!next) return false;
    applyEdit(el, next, setMessage);
    return true;
  }, [inputEl, setMessage, disabled]);

  // Selection watch: the bar shows while the focused field has a selection.
  const refresh = useCallback(() => {
    const el = inputEl;
    if (!el || native || disabled || document.activeElement !== el) {
      setBar(null);
      return;
    }
    const a = el.selectionStart ?? 0;
    const b = el.selectionEnd ?? 0;
    if (a === b) {
      setBar(null);
      return;
    }
    const { x, rect } = caretPoint(el, a);
    setBar({ x, top: rect.top, left: rect.left, right: rect.right });
  }, [inputEl, native, disabled]);

  useEffect(() => {
    const el = inputEl;
    if (!el) return undefined;
    const onSel = () => refresh();
    const onBlur = () => setBar(null);
    document.addEventListener("selectionchange", onSel);
    el.addEventListener("select", onSel);
    el.addEventListener("keyup", onSel);
    el.addEventListener("mouseup", onSel);
    el.addEventListener("blur", onBlur);
    window.addEventListener("resize", onSel);
    return () => {
      document.removeEventListener("selectionchange", onSel);
      el.removeEventListener("select", onSel);
      el.removeEventListener("keyup", onSel);
      el.removeEventListener("mouseup", onSel);
      el.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onSel);
    };
  }, [inputEl, refresh]);

  // iPhone app: the native text menu item. The page tells the bridge when the composer has a
  // selection (title in the app language), the item calls back here.
  useEffect(() => {
    const el = inputEl;
    if (!el || !native) return undefined;
    const handler = window.webkit?.messageHandlers?.descallSpoiler;
    let on = false;
    const report = () => {
      const now = document.activeElement === el && (el.selectionStart ?? 0) !== (el.selectionEnd ?? 0);
      if (now === on) return;
      on = now;
      try {
        handler?.postMessage({ on, title: t("spo.label") });
      } catch {
        /* no bridge */
      }
    };
    const hook = () => (document.activeElement === el ? run("spoiler") : false);
    document.addEventListener("selectionchange", report);
    el.addEventListener("blur", report);
    window.__descallSpoilerSelection = hook;
    return () => {
      document.removeEventListener("selectionchange", report);
      el.removeEventListener("blur", report);
      if (window.__descallSpoilerSelection === hook) delete window.__descallSpoilerSelection;
      if (on) {
        try {
          handler?.postMessage({ on: false });
        } catch {
          /* no bridge */
        }
      }
    };
  }, [inputEl, native, run, t]);

  const onKeyDown = useCallback((e) => {
    const kind = formatKeyOf(e);
    if (!kind) return false;
    const el = inputEl;
    // Bold / italic only act on a selection (Ctrl B with nothing selected stays a no-op);
    // the spoiler key also drops an empty pair at the caret (draft A).
    if (kind !== "spoiler" && el && el.selectionStart === el.selectionEnd) return false;
    e.preventDefault();
    run(kind);
    return true;
  }, [inputEl, run]);

  const onContextMenu = useCallback((e) => {
    const el = inputEl;
    if (!el || native || disabled) return;
    if ((el.selectionStart ?? 0) === (el.selectionEnd ?? 0)) return; // native menu (paste, spelling)
    e.preventDefault();
    setBar(null);
    setMenu({ x: e.clientX, y: e.clientY });
  }, [inputEl, native, disabled]);

  const clip = useCallback(async (cut) => {
    const el = inputEl;
    if (!el) return;
    el.focus();
    const a = el.selectionStart ?? 0;
    const b = el.selectionEnd ?? 0;
    let done = false;
    try {
      done = document.execCommand?.(cut ? "cut" : "copy") === true;
    } catch {
      done = false;
    }
    if (done) return;
    // Shared copy path (web clipboard, desktop bridge, then execCommand); never rejects.
    if (!(await copyText(el.value.slice(a, b)))) return;
    if (document.activeElement !== el) {
      el.focus();
      if (!cut) el.setSelectionRange?.(a, b);
    }
    if (cut) applyEdit(el, { value: el.value.slice(0, a) + el.value.slice(b), start: a, end: a }, setMessage);
  }, [inputEl, setMessage]);

  const keys = shortcutLabel();
  const mac = isMacPlatform();
  const mod = mac ? "Cmd" : "Ctrl";
  const items = [
    { id: "cut", label: t("spo.cut"), icon: Scissors, hint: `${mod} X`, onSelect: () => clip(true) },
    { id: "copy", label: t("spo.copy"), icon: Copy, hint: `${mod} C`, onSelect: () => clip(false) },
    "-",
    { id: "bold", label: t("spo.bold"), icon: TextB, hint: `${mod} B`, onSelect: () => run("bold") },
    { id: "italic", label: t("spo.italic"), icon: TextItalic, hint: `${mod} I`, onSelect: () => run("italic") },
    { id: "code", label: t("spo.code"), icon: Code, onSelect: () => run("code") },
    { id: "spoiler", label: t("spo.mark"), icon: EyeOff, hint: keys, onSelect: () => run("spoiler") },
  ];

  // Bar placement: above the field, starting at the selection, inside the window.
  const [place, setPlace] = useState(null);
  useLayoutEffect(() => {
    if (!bar || !barRef.current) {
      setPlace(null);
      return;
    }
    const w = barRef.current.offsetWidth || 260;
    const h = barRef.current.offsetHeight || 40;
    const vw = window.innerWidth;
    const left = Math.max(8, Math.min(bar.x - 18, vw - w - 8));
    const top = Math.max(8, bar.top - h - 12);
    setPlace({ left, top });
  }, [bar]);

  const keep = (e) => e.preventDefault(); // never take focus (the selection stays)
  const btn = (kind, Icon, label) => (
    <button
      type="button"
      className="spo-fmt-btn"
      onMouseDown={keep}
      onPointerDown={keep}
      onClick={() => run(kind)}
      aria-label={label}
      title={label}
      data-format={kind}
    >
      <Icon size={17} weight="bold" />
    </button>
  );

  const layer = (
    <>
      {bar && typeof document !== "undefined"
        ? createPortal(
          <div
            ref={barRef}
            className="spo-fmt"
            role="toolbar"
            aria-label={t("spo.formatBar")}
            data-testid="spoiler-format-bar"
            style={place ? { left: place.left, top: place.top } : { left: -9999, top: -9999 }}
          >
            {btn("bold", TextB, t("spo.bold"))}
            {btn("italic", TextItalic, t("spo.italic"))}
            {btn("strike", TextStrikethrough, t("spo.strike"))}
            {btn("code", Code, t("spo.code"))}
            {btn("link", Link2, t("spo.link"))}
            <i className="spo-fmt-sep" aria-hidden="true" />
            <button
              type="button"
              className="spo-fmt-spoiler"
              onMouseDown={keep}
              onPointerDown={keep}
              onClick={() => run("spoiler")}
              aria-label={`${t("spo.mark")} (${keys})`}
              data-format="spoiler"
            >
              <EyeOff size={16} weight="bold" />
              <span>{t("spo.label")}</span>
              <kbd className="spo-kbd">{keys}</kbd>
            </button>
          </div>,
          document.body,
        )
        : null}
      {menu ? (
        <ContextMenu
          anchor={{ x: menu.x, y: menu.y }}
          items={items}
          onClose={() => {
            setMenu(null);
            inputEl?.focus();
          }}
        />
      ) : null}
    </>
  );

  return { onKeyDown, onContextMenu, layer, run };
}
