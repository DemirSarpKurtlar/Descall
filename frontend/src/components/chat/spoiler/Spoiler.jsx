/**
 * Spoiler parts, owner pick draft A "Buzlu cam" (docs/design/spoiler/draft-a.html).
 *
 *   SpoilerScope   message id the parts below belong to (opened state is per device and
 *                  session: lib/spoiler.js reveal store; a reply quote / translation of the
 *                  same message shares it)
 *   SpoilerSpan    `||words||` inside a bubble: frosted glass, words unreadable but their
 *                  length shows; tap / click / Enter opens it. Hidden words are not read by
 *                  screen readers ("Spoiler, göstermek için dokun") and cannot be tabbed into.
 *   SpoilerPlain   plain text with frosted parts that never open (reply quotes, search
 *                  results): opened only when the message itself was opened here.
 *   SpoilerMediaCover  the SPOILER chip over a blurred picture / video.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../../../context/LocaleContext";
import { EyeOff } from "../../ui/Icon.jsx";
import {
  isRevealed,
  revealSpoiler,
  spoilerKey,
  spoilersVersion,
  subscribeSpoilers,
} from "../../../lib/spoiler";
import { SPOILER_MARK_CLOSE, SPOILER_MARK_OPEN } from "../../../lib/messageMarkdown";
import "../../../styles/spoiler.css";

export const SpoilerScope = createContext("");

export function useSpoilerOpen(key) {
  useSyncExternalStore(subscribeSpoilers, spoilersVersion, spoilersVersion);
  return isRevealed(key);
}

/** Interactive frosted part inside a message bubble. */
export function SpoilerSpan({ index, children }) {
  const t = useT();
  const scope = useContext(SpoilerScope);
  const key = spoilerKey(scope, index);
  const shared = useSpoilerOpen(key);
  // No message id (a preview outside a chat): the element keeps its own state.
  const [localOpen, setLocalOpen] = useState(false);
  const open = key ? shared : localOpen;
  const innerRef = useRef(null);
  // Hidden links / mentions inside must not take focus or clicks (`inert`, React 18 safe).
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    if (open) el.removeAttribute("inert");
    else el.setAttribute("inert", "");
  }, [open]);
  const reveal = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    if (key) revealSpoiler(key);
    else setLocalOpen(true);
  }, [key]);
  if (open) {
    return (
      <span className="msg-spoiler is-open" data-spoiler={index}>
        <span ref={innerRef} className="msg-spoiler-text">{children}</span>
      </span>
    );
  }
  return (
    <span
      className="msg-spoiler"
      data-spoiler={index}
      role="button"
      tabIndex={0}
      aria-label={t("spo.aria")}
      aria-expanded="false"
      onClick={reveal}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") reveal(e);
      }}
    >
      <span ref={innerRef} className="msg-spoiler-text" aria-hidden="true">{children}</span>
      <span className="msg-spoiler-tip" aria-hidden="true">
        {t("spo.tip")}
        <small>{t("spo.tipSub")}</small>
      </span>
    </span>
  );
}

/**
 * Plain text (already without markdown) whose spoiler words are wrapped in the plainText
 * "marks" (U+E012 / U+E013). `parts` may be several strings (search snippet before / hit /
 * after); `wrap(i, node)` wraps part i (the <mark> of a hit). A part opened in its message
 * reads open here too; otherwise it stays frosted.
 */
export function SpoilerPlain({ parts, wrap = (i, node) => node, scope: scopeProp }) {
  const t = useT();
  const ctxScope = useContext(SpoilerScope);
  const scope = scopeProp ?? ctxScope;
  useSyncExternalStore(subscribeSpoilers, spoilersVersion, spoilersVersion);
  const list = Array.isArray(parts) ? parts : [parts];
  let inside = false;
  let index = -1;
  const out = [];
  list.forEach((part, pi) => {
    const str = String(part ?? "");
    const pieces = [];
    let buf = "";
    const flush = (k) => {
      if (!buf) return;
      if (inside) {
        const open = isRevealed(spoilerKey(scope, index));
        pieces.push(
          <span key={k} className={`msg-spoiler is-static${open ? " is-open" : ""}`} {...(open ? {} : { role: "img", "aria-label": t("spo.label") })}>
            <span className="msg-spoiler-text" aria-hidden={open ? undefined : "true"}>{buf}</span>
          </span>
        );
      } else pieces.push(buf);
      buf = "";
    };
    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      if (ch === SPOILER_MARK_OPEN) {
        flush(`${pi}-${i}`);
        inside = true;
        index += 1;
      } else if (ch === SPOILER_MARK_CLOSE) {
        flush(`${pi}-${i}`);
        inside = false;
      } else buf += ch;
    }
    flush(`${pi}-end`);
    out.push(<span key={`p${pi}`}>{wrap(pi, pieces)}</span>);
  });
  return <>{out}</>;
}

/** "SPOILER · Göstermek için tıkla" over a blurred picture / video. */
export function SpoilerMediaCover({ compact = false }) {
  const t = useT();
  return (
    <span className={`msg-spoiler-cover${compact ? " is-compact" : ""}`} aria-hidden="true">
      <span className="msg-spoiler-chip">
        <EyeOff size={15} weight="regular" />
        <b>{t("spo.chip")}</b>
        {compact ? null : <small>{t("spo.chipHint")}</small>}
      </span>
    </span>
  );
}
