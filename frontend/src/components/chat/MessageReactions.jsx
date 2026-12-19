import { useState, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import ReactionBurstPop, { BURST_LIFETIME_MS, burstChipClass } from "./ReactionBurstPop.jsx";
import { SPRINGS, framerSpring } from "../../lib/fluid/springs";
import { hapticImpactLight, hapticSelection } from "../../lib/fluid/haptics";
import { Smile, X } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import ReactionEmoji from "./expressions/ReactionEmoji.jsx";
import { ServerEmojiSections } from "./expressions/ExpressionPicker.jsx";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { placeReactionPicker } from "../../lib/reactionPickerPlacement.js";

// A chip pops in / out (motion phase 3): spring scale from the chip's centre,
// reduced motion leaves only the fade (ReducedMotionConfig). The count ticks.
const CHIP_IN = { opacity: 0, scale: 0.4 };
const CHIP_SHOWN = { opacity: 1, scale: 1 };
const CHIP_OUT = { opacity: 0, scale: 0.4, transition: { duration: 0.14, ease: "easeIn" } };
const CHIP_SPRING = framerSpring({ dampingRatio: 0.62, response: 0.32 });
const COUNT_IN = { opacity: 0, y: 5 };
const COUNT_SHOWN = { opacity: 1, y: 0 };
const COUNT_TRANSITION = framerSpring(SPRINGS.press);
const ROW_OUT = { opacity: 0, scale: 0.4, transition: { duration: 0.14, ease: "easeIn" } };
const ROW_STYLE = { transformOrigin: "12px 50%" };

const COMMON_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🎉", "🔥", "👏", "🤔", "👎"];

/** Visible area of the message list around `el` (its scroll container), or the window. */
function visibleColumn(el) {
  const win = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let n = el?.parentElement; n && n !== document.body; n = n.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight) {
      const r = n.getBoundingClientRect();
      return {
        left: Math.max(r.left, 0),
        top: Math.max(r.top, 0),
        right: Math.min(r.right, win.right),
        bottom: Math.min(r.bottom, win.bottom),
      };
    }
  }
  return win;
}

/** What covers the top of the chat: the floating header pills and the desktop title bar. */
function headerObstacles() {
  return [...document.querySelectorAll(".chat-top-chrome .header-left, .chat-top-chrome .header-right, .titlebar")]
    .map((n) => n.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}


export default function MessageReactions({
  messageId,
  conversationType,
  conversationId,
  reactions = [],
  currentUserId,
  socket,
  onReact,
  /** Optimistic toggle from the bubble (PR-6). When set, `reactions` already
   *  carries my pending taps and the parent owns ack / rollback / toast. */
  onToggle = null,
  burstKey = null,
  /** Server of the conversation: its custom emoji draw as images and can be picked (draft C). */
  emojiServerId = null,
  /** The bubble was already on screen when this row appeared: its first chip pops in. */
  animateMount = false,
}) {
  const t = useT();
  const [showPicker, setShowPicker] = useState(false);
  const [localReactions, setLocalReactions] = useState(reactions);
  const [burst, setBurst] = useState(null);
  const addBtnRef = useRef(null);
  const pickerRef = useRef(null);
  const [pickerPos, setPickerPos] = useState(null);

  useEffect(() => {
    setLocalReactions(reactions);
  }, [reactions]);

  // The picker is a portal on <body> (never under the conversation header): placed next to
  // the smiley, re-placed while the window resizes or the list scrolls.
  useLayoutEffect(() => {
    if (!showPicker) {
      setPickerPos(null);
      return undefined;
    }
    const place = () => {
      const btn = addBtnRef.current;
      const picker = pickerRef.current;
      if (!btn || !picker) return;
      const a = btn.getBoundingClientRect();
      setPickerPos(placeReactionPicker({
        anchor: a,
        size: { width: picker.offsetWidth, height: picker.offsetHeight },
        clip: visibleColumn(btn),
        obstacles: headerObstacles(),
      }));
    };
    place();
    // Server emoji sections load after the picker opens and make it taller.
    const ro = typeof ResizeObserver === "function" && pickerRef.current ? new ResizeObserver(place) : null;
    if (ro) ro.observe(pickerRef.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [showPicker]);

  const source = typeof onToggle === "function" ? reactions : localReactions;
  const groupedReactions = (Array.isArray(source) ? source : []).reduce((acc, reaction) => {
    const emoji = reaction?.emoji;
    const userId = reaction?.userId;
    if (!emoji || !userId) return acc;
    if (!acc[emoji]) {
      acc[emoji] = { count: 0, users: [], hasMine: false };
    }
    acc[emoji].count++;
    acc[emoji].users.push(userId);
    if (userId === currentUserId) {
      acc[emoji].hasMine = true;
    }
    return acc;
  }, {});

  const triggerBurst = useCallback((emoji) => {
    const id = `${Date.now()}-${emoji}`;
    setBurst({ id, emoji });
    window.setTimeout(() => {
      setBurst((prev) => (prev?.id === id ? null : prev));
    }, BURST_LIFETIME_MS);
  }, []);

  const handleAddReaction = useCallback(
    (emoji) => {
      if (typeof onToggle === "function") {
        setShowPicker(false);
        const mine = (Array.isArray(reactions) ? reactions : []).some((r) => r?.emoji === emoji && r?.userId === currentUserId);
        if (!mine && onToggle(emoji) === "add") triggerBurst(emoji);
        return;
      }
      const reactionData = {
        messageId,
        conversationType,
        conversationId,
        emoji,
      };
      setLocalReactions((prev) => {
        const exists = prev.find((r) => r.emoji === emoji && r.userId === currentUserId);
        if (exists) return prev;
        return [...prev, { emoji, userId: currentUserId, messageId }];
      });
      triggerBurst(emoji);

      if (socket) {
        socket.emit("reaction:add", reactionData);
      }
      onReact?.(reactionData);
      setShowPicker(false);
    },
    [messageId, conversationType, conversationId, currentUserId, socket, onReact, triggerBurst, onToggle, reactions]
  );

  const handleRemoveReaction = useCallback(
    (emoji) => {
      const reactionData = {
        messageId,
        conversationType,
        conversationId,
        emoji,
      };

      setLocalReactions((prev) => prev.filter((r) => !(r.emoji === emoji && r.userId === currentUserId)));

      socket?.emit("reaction:remove", reactionData);
      onReact?.(reactionData);
    },
    [messageId, conversationType, conversationId, currentUserId, socket, onReact]
  );

  // An equipped reaction burst plays once when one of my reactions lands
  // (double tap, menu pick or chip tap); the chip glow is not permanent.
  const mineKey = Object.keys(groupedReactions).filter((e) => groupedReactions[e].hasMine).sort().join("|");
  const prevMine = useRef(null);
  useEffect(() => {
    const prev = prevMine.current;
    prevMine.current = mineKey;
    if (prev === null) return;
    const before = new Set(prev ? prev.split("|") : []);
    const added = (mineKey ? mineKey.split("|") : []).find((e) => !before.has(e));
    if (!added) return;
    // My reaction landed (double tap, menu pick, chip tap): a light tap on the
    // iPhone / Android app, whatever path added it.
    hapticImpactLight();
    if (burstKey) triggerBurst(added);
  }, [mineKey, burstKey, triggerBurst]);

  const handleReactionClick = (emoji) => {
    // Taking my reaction back ticks here; adding one ticks in the effect above.
    if (groupedReactions[emoji]?.hasMine) hapticSelection();
    if (typeof onToggle === "function") {
      const op = onToggle(emoji);
      if (op === "add" && !burstKey) triggerBurst(emoji);
      return;
    }
    const hasReacted = groupedReactions[emoji]?.hasMine;
    if (hasReacted) {
      handleRemoveReaction(emoji);
    } else {
      handleAddReaction(emoji);
    }
  };

  return (
    <motion.div
      className={`message-reactions${burstKey ? ` cosmetic-reaction-burst burst-${burstKey}` : ""}`}
      initial={false}
      exit={ROW_OUT}
      style={ROW_STYLE}
    >
      <ReactionBurstPop burst={burst} />

      <div className="reactions-list">
        <AnimatePresence initial={animateMount} mode="popLayout">
          {Object.entries(groupedReactions).map(([emoji, data]) => (
            <motion.button
              key={emoji}
              className={`reaction-chip ${data.hasMine ? "reaction-mine" : ""}${
                data.hasMine && burstKey && burst?.emoji === emoji ? ` ${burstChipClass(burstKey)}` : ""
              }`}
              onClick={() => handleReactionClick(emoji)}
              data-haptic="off"
              initial={CHIP_IN}
              animate={CHIP_SHOWN}
              exit={CHIP_OUT}
              transition={CHIP_SPRING}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              title={t("chatx.reactions", { count: data.count })}
            >
              <span className="reaction-emoji"><ReactionEmoji value={emoji} serverId={emojiServerId} /></span>
              <motion.span
                key={data.count}
                className="reaction-count"
                initial={COUNT_IN}
                animate={COUNT_SHOWN}
                transition={COUNT_TRANSITION}
              >
                {data.count}
              </motion.span>
            </motion.button>
          ))}
        </AnimatePresence>
      </div>

      <div className={`reaction-add-wrapper${showPicker ? " is-picker-open" : ""}`}>
        <motion.button
          ref={addBtnRef}
          className="reaction-add-btn"
          onClick={() => setShowPicker(!showPicker)}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          title={t("Add reaction")} aria-label={t("Add reaction")}
        >
          <Smile size={16} />
        </motion.button>

        <OverlayPortal>
        <AnimatePresence>
          {showPicker && (
            <>
              <motion.div
                className="reaction-picker-backdrop is-portaled"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowPicker(false)}
              />
              <motion.div
                ref={pickerRef}
                className="reaction-picker is-portaled"
                data-side={pickerPos?.side || "above"}
                style={pickerPos
                  ? { left: pickerPos.left, top: pickerPos.top, transformOrigin: pickerPos.side === "below" ? "top left" : "bottom left" }
                  : { left: 0, top: 0, visibility: "hidden" }}
                initial={{ opacity: 0, scale: 0.8, y: pickerPos?.side === "below" ? -10 : 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.8, y: pickerPos?.side === "below" ? -10 : 10 }}
              >
                <div className="reaction-picker-header">
                  <span>{t("Add Reaction")}</span>
                  <button className="reaction-picker-close" onClick={() => setShowPicker(false)} aria-label={t("Close")}>
                    <X size={14} />
                  </button>
                </div>
                <ServerEmojiSections serverId={emojiServerId} onPick={(it) => handleAddReaction(it.token)} />
                <div className="reaction-picker-grid">
                  {COMMON_EMOJIS.map((emoji) => (
                    <motion.button
                      key={emoji}
                      className="reaction-picker-emoji"
                      onClick={() => handleAddReaction(emoji)}
                      whileHover={{ scale: 1.2 }}
                      whileTap={{ scale: 0.9 }}
                    >
                      {emoji}
                    </motion.button>
                  ))}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        </OverlayPortal>
      </div>
    </motion.div>
  );
}
