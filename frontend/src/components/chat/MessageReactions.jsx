import { useState, useCallback, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import ReactionBurstPop, { BURST_LIFETIME_MS, burstChipClass } from "./ReactionBurstPop.jsx";
import { Smile, X } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import ReactionEmoji from "./expressions/ReactionEmoji.jsx";
import { ServerEmojiSections } from "./expressions/ExpressionPicker.jsx";

const COMMON_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🎉", "🔥", "👏", "🤔", "👎"];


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
}) {
  const t = useT();
  const [showPicker, setShowPicker] = useState(false);
  const [localReactions, setLocalReactions] = useState(reactions);
  const [burst, setBurst] = useState(null);

  useEffect(() => {
    setLocalReactions(reactions);
  }, [reactions]);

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
    if (prev === null || !burstKey) return;
    const before = new Set(prev ? prev.split("|") : []);
    const added = (mineKey ? mineKey.split("|") : []).find((e) => !before.has(e));
    if (added) triggerBurst(added);
  }, [mineKey, burstKey, triggerBurst]);

  const handleReactionClick = (emoji) => {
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
    <div className={`message-reactions${burstKey ? ` cosmetic-reaction-burst burst-${burstKey}` : ""}`}>
      <ReactionBurstPop burst={burst} />

      <div className="reactions-list">
        {Object.entries(groupedReactions).map(([emoji, data]) => (
          <motion.button
            key={emoji}
            className={`reaction-chip ${data.hasMine ? "reaction-mine" : ""}${
              data.hasMine && burstKey && burst?.emoji === emoji ? ` ${burstChipClass(burstKey)}` : ""
            }`}
            onClick={() => handleReactionClick(emoji)}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            title={t("chatx.reactions", { count: data.count })}
          >
            <span className="reaction-emoji"><ReactionEmoji value={emoji} serverId={emojiServerId} /></span>
            <span className="reaction-count">{data.count}</span>
          </motion.button>
        ))}
      </div>

      <div className="reaction-add-wrapper">
        <motion.button
          className="reaction-add-btn"
          onClick={() => setShowPicker(!showPicker)}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          title={t("Add reaction")} aria-label={t("Add reaction")}
        >
          <Smile size={16} />
        </motion.button>

        <AnimatePresence>
          {showPicker && (
            <>
              <motion.div
                className="reaction-picker-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowPicker(false)}
              />
              <motion.div
                className="reaction-picker"
                initial={{ opacity: 0, scale: 0.8, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.8, y: 10 }}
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
      </div>
    </div>
  );
}
