import { useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useLocale } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import { formatNumber } from "../../i18n/format.js";
import { typingLabelParts, typingStack } from "../../lib/typingPeople.js";

/*
 * Typing strip, draft A "Yığın ve balon" (docs/design/typing-avatars/draft-a.*):
 * overlapping photos (max 3, then a "+N" chip), a small bubble with three dots,
 * then the names ("Ayşe ve Mert yazıyor"). ChatPanel mounts it in its own strip
 * above the composer (styles/typing-strip.css), so it never covers a message.
 * Motion is CSS, transform / opacity only: photo at 90 ms, bubble + names at
 * 180 ms, a newcomer slides into the stack, the exit fade is the strip's.
 */

// Typing flares (shop typing_flare) animate background / shadow / filter on the
// dots with their own CSS and leave the bounce to these framer values, as before.
const FLARE_DOT = {
  animate: (i) => ({
    y: [0, -3, 0],
    opacity: [0.45, 1, 0.45],
    transition: { duration: 1.05, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" },
  }),
};
const FLARE_DOT_STYLE = { display: "inline-block", width: 5, height: 5, borderRadius: "50%" };

function TypingDots({ flareKey }) {
  const reduce = useReducedMotion();
  if (!flareKey) {
    return (
      <span className="tya-dots" aria-hidden>
        <i className="typing-dot tya-dot" />
        <i className="typing-dot tya-dot" />
        <i className="typing-dot tya-dot" />
      </span>
    );
  }
  return (
    <span className={`tya-dots cosmetic-typing-flare typing-${flareKey}`} aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          custom={i}
          variants={FLARE_DOT}
          animate={reduce ? undefined : "animate"}
          className="typing-dot"
          style={FLARE_DOT_STYLE}
        />
      ))}
    </span>
  );
}

/**
 * @param {{ people?: { id: string, name: string, avatarUrl: string|null }[], flareKey?: string|null }} props
 *   people in the order they started typing (lib/typingPeople.js).
 */
export default function TypingIndicator({ people = [], flareKey = null }) {
  const { t, locale } = useLocale();
  // Photos on screen when the strip opened enter with the 90 ms delay; anyone
  // who joins later slides in at once.
  const openedWith = useRef(null);
  if (openedWith.current === null) openedWith.current = new Set(people.map((p) => p.id));
  if (!people.length) return null;

  const { shown, extra } = typingStack(people);
  const { text, parts } = typingLabelParts(t, people);
  const bubbleClass = flareKey
    ? `tya-bubble typing-indicator-shell typing-shell-${flareKey}`
    : "tya-bubble";

  return (
    <div className="tya" role="status" aria-live="polite" aria-label={text} data-count={people.length}>
      <span className="tya-stack" aria-hidden>
        {shown.map((p, i) => (
          <span
            key={p.id}
            className={`tya-av${openedWith.current.has(p.id) ? " is-first" : ""}`}
            style={{ zIndex: shown.length - i + 1 }}
          >
            <Avatar
              user={{ id: p.id, username: p.name, displayName: p.name, avatarUrl: p.avatarUrl || undefined }}
              name={p.name}
              size={22}
              animate="never"
              frame={false}
              loading="eager"
            />
          </span>
        ))}
        {extra > 0 ? (
          <span key="more" className="tya-more">
            +{formatNumber(extra, locale)}
          </span>
        ) : null}
      </span>
      <span className={bubbleClass} aria-hidden>
        <TypingDots flareKey={flareKey} />
      </span>
      <span className="tya-label" aria-hidden>
        {parts.map((part, i) => (part.name ? <b key={i}>{part.text}</b> : <span key={i}>{part.text}</span>))}
      </span>
    </div>
  );
}
