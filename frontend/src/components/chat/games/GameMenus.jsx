/**
 * Starting a chat game (draft A): the "/oyun" list above the composer and the
 * + menu › Oyun başlat picker (2x2 game tiles). In a DM the other person is the opponent;
 * in a group or channel a 2-player game is open to all (the first to accept plays) unless a
 * person is named ("/oyun xox @ayse").
 *
 * The + menu picker (GamePicker.jsx) is a lazy chunk: <LazyGamePicker> renders it and
 * preloadGamePicker() fetches it when the + menu opens.
 */
import { Suspense, useCallback, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { preloadableLazy } from "../../../lib/preloadableLazy";
import { useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { framerSpring, REDUCED_MOTION_FADE, SPRINGS } from "../../../lib/fluid/springs";
import { startChatGame } from "../../../api/chatGames";
import { putGame } from "../../../lib/chatGames/store";
import { META, commandsFor } from "../../../lib/chatGames/model";
import { GameTile } from "./GameTile";
import { optionId } from "../SlashCommandMenu";
import { ChunkGuard } from "./ChunkGuard";

/** The chat a composer writes to, as the start route wants it (null = no game here). */
export function gameChatOf({ activeDmUser, activeGroup, activeChannel, activeServer }) {
  if (activeDmUser?.id) return { scope: "dm", peerId: String(activeDmUser.id) };
  if (activeGroup?.id) return { scope: "group", groupId: String(activeGroup.id) };
  if (activeChannel?.id && (activeServer?.id || activeChannel.serverId)) {
    return { scope: "server", serverId: String(activeServer?.id || activeChannel.serverId), channelId: String(activeChannel.id) };
  }
  return null;
}

/** start(kind, { username }) -> boolean; toasts the refusal. */
export function useGameStarter(chat) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const busy = useRef(false);
  return useCallback(
    async (kind, { username = null } = {}) => {
      if (!chat || busy.current) return false;
      busy.current = true;
      const res = await startChatGame(chat, kind, {
        opponentId: chat.scope === "dm" ? chat.peerId : null,
        opponentUsername: chat.scope === "dm" ? null : username,
        lang: locale,
      });
      busy.current = false;
      if (res.game) putGame(res.game);
      if (!res.ok) {
        const key = `cgm.err.${res.code}`;
        const text = t(key);
        toast(text && text !== key ? text : t("cgm.err.failed"), "error");
        return false;
      }
      return true;
    },
    [chat, locale, t, toast],
  );
}

export function useMenuMotion() {
  const reduce = useReducedMotion();
  return reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: REDUCED_MOTION_FADE }
    : {
        initial: { opacity: 0, y: 8, scale: 0.98 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: 6, scale: 0.98 },
        transition: framerSpring(SPRINGS.materialize || SPRINGS.default),
      };
}

/** "/oyun" list: one row per game, Enter starts the highlighted one. */
export function GameSlashMenu({ kinds, activeIndex, onHover, onPick, listId, menuRef, compact }) {
  const { t } = useLocale();
  const cmds = commandsFor(t);
  const motionProps = useMenuMotion();
  return (
    <motion.div
      ref={menuRef}
      className={`cgm-slash${compact ? " is-compact" : ""}`}
      role="listbox"
      id={listId}
      aria-label={t("cgm.slash.head")}
      data-testid="cgm-slash"
      {...motionProps}
    >
      <div className="cgm-slash-hd" aria-hidden="true">
        {t("cgm.slash.head")} · /{cmds.cmd}
      </div>
      {kinds.map((kind, i) => {
        const two = META[kind].max === 2;
        return (
          <div
            key={kind}
            id={optionId(listId, i)}
            role="option"
            aria-selected={i === activeIndex}
            className={`cgm-slash-it${i === activeIndex ? " is-hl" : ""}`}
            onMouseEnter={() => onHover(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(kind)}
            data-kind={kind}
          >
            <GameTile kind={kind} size="s" />
            <b>
              /{cmds.cmd} {cmds[kind]}
              {two ? <em> {t("cgm.slash.person")}</em> : null}
            </b>
            <span className="cgm-slash-d">{t(`cgm.slash.${kind}`)}</span>
            {i === activeIndex && !compact ? <span className="cgm-slash-r">{t("cgm.slash.enter")}</span> : null}
          </div>
        );
      })}
    </motion.div>
  );
}

const GamePickerChunk = preloadableLazy(() => import("./GamePicker.jsx"));

/** Fetch the picker chunk (the + menu is open, "Oyun başlat" is one click away). */
export function preloadGamePicker() {
  return GamePickerChunk.preload().catch(() => {});
}

/**
 * + menu › Oyun başlat (lazy). Nothing is drawn until its chunk is in; a chunk that cannot
 * load closes the picker with a toast instead of taking the chat pane down (ChunkGuard).
 */
export function LazyGamePicker(props) {
  const { t } = useLocale();
  const { toast } = useToast();
  const { onClose } = props;
  const onError = useCallback(() => {
    toast(t("cgm.loadFailed"), "error");
    onClose?.();
  }, [onClose, t, toast]);
  return (
    <ChunkGuard onError={onError}>
      <Suspense fallback={null}>
        <GamePickerChunk {...props} />
      </Suspense>
    </ChunkGuard>
  );
}
