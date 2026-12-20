/**
 * Composer formatting, the visible part (lazy chunk of ComposerFormat.jsx): the floating
 * format bar over a selection and the right-click menu of a selection. The state (selection
 * watch, keys, the iPhone menu bridge) stays in the useComposerFormat hook.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "../../../context/LocaleContext";
import ContextMenu from "../../ui/ContextMenu.jsx";
import { Code, Copy, EyeOff, Link2, Scissors, TextB, TextItalic, TextStrikethrough } from "../../ui/Icon.jsx";
import { isMacPlatform } from "../../../lib/shortcuts.js";

function shortcutLabel() {
  return isMacPlatform() ? "Cmd Shift S" : "Ctrl Shift S";
}

export default function ComposerFormatLayer({ bar, menu, run, clip, onCloseMenu }) {
  const { t } = useLocale();
  const barRef = useRef(null);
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

  return (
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
      {menu ? <ContextMenu anchor={{ x: menu.x, y: menu.y }} items={items} onClose={onCloseMenu} /> : null}
    </>
  );

}
