/**
 * Starting a chat game (draft A): the "/oyun" list above the composer and the
 * + menu › Oyun başlat picker (2x2 game tiles). In a DM the other person is the opponent;
 * in a group or channel a 2-player game is open to all (the first to accept plays) unless a
 * person is named ("/oyun xox @ayse").
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import OverlayPortal from "../../ui/OverlayPortal";
import { Globe, UserPlus } from "../../ui/Icon";
import { useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { framerSpring, REDUCED_MOTION_FADE, SPRINGS } from "../../../lib/fluid/springs";
import { startChatGame } from "../../../api/chatGames";
import { putGame } from "../../../lib/chatGames/store";
import { KINDS, META, commandsFor } from "../../../lib/chatGames/model";
import { GameTile } from "./ChatGameCard";
import { optionId } from "../SlashCommandMenu";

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

function useMenuMotion() {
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

function optSub(t, kind) {
  const m = META[kind];
  const people = m.min === m.max ? t("cgm.players", { n: m.min }) : t("cgm.playersRange", { min: m.min, max: m.max });
  return `${people} · ${t("cgm.minutes", { n: m.minutes })}`;
}

/**
 * + menu › Oyun başlat: the 2x2 game tiles next to the + button. In a group / channel a
 * 2-player game asks "open to all" or "pick a person" (the person is then typed as @name).
 */
export function GamePicker({ anchorRef, scope, onStart, onPickPerson, onClose, glass }) {
  const { t } = useLocale();
  const motionProps = useMenuMotion();
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const [sel, setSel] = useState(0);
  const [twoStep, setTwoStep] = useState(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchorRef?.current?.getBoundingClientRect?.();
      const w = ref.current?.offsetWidth || 420;
      if (!r) {
        setPos({ left: 12, bottom: 96 });
        return;
      }
      setPos({
        left: Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8))),
        bottom: Math.round(Math.max(8, window.innerHeight - r.top + 8)),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef]);

  useEffect(() => {
    const id = requestAnimationFrame(() => ref.current?.querySelector(".cgm-opt")?.focus({ preventScroll: true }));
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target) && !anchorRef?.current?.contains(e.target)) onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape" && !ref.current?.contains(e.target)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [anchorRef, onClose]);

  const pick = (kind) => {
    if (scope !== "dm" && META[kind].max === 2) {
      setTwoStep(kind);
      return;
    }
    onStart(kind);
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (twoStep) setTwoStep(null);
      else onClose();
      return;
    }
    if (twoStep) return;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    if (step) {
      e.preventDefault();
      const next = (sel + step + KINDS.length) % KINDS.length;
      setSel(next);
      ref.current?.querySelectorAll(".cgm-opt")[next]?.focus({ preventScroll: true });
    }
  };

  return (
    <OverlayPortal>
      <motion.div
        ref={ref}
        className={`cgm-pickpop${glass ? " is-glass" : ""}`}
        style={pos ? { left: pos.left, bottom: pos.bottom } : { visibility: "hidden" }}
        role="dialog"
        aria-label={t("cgm.pickAria")}
        onKeyDown={onKeyDown}
        data-testid="cgm-picker"
        {...motionProps}
      >
        {twoStep ? (
          <div className="cgm-two">
            <div className="cgm-two-hd">
              <GameTile kind={twoStep} size="s" />
              <b>{t(`cgm.kind.${twoStep}`)}</b>
            </div>
            <button type="button" className="cgm-two-it" onClick={() => onStart(twoStep)} data-testid="cgm-public">
              <Globe aria-hidden="true" />
              <span>
                <b>{t("cgm.public")}</b>
                <small>{t("cgm.openInvite")}</small>
              </span>
            </button>
            <button type="button" className="cgm-two-it" onClick={() => onPickPerson(twoStep)} data-testid="cgm-person">
              <UserPlus aria-hidden="true" />
              <span>
                <b>{t("cgm.pickPerson")}</b>
                <small>{t("cgm.slash.person")}</small>
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="cgm-gpick">
              {KINDS.map((kind, i) => (
                <button
                  key={kind}
                  type="button"
                  className={`cgm-opt${i === sel ? " is-on" : ""}`}
                  onClick={() => pick(kind)}
                  onFocus={() => setSel(i)}
                  onMouseEnter={() => setSel(i)}
                  tabIndex={i === sel ? 0 : -1}
                  data-kind={kind}
                >
                  <GameTile kind={kind} size="s" />
                  <span>
                    <b>{t(`cgm.kind.${kind}`)}</b>
                    <small>{optSub(t, kind)}</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="cgm-pick-cap">{scope === "dm" ? t("cgm.pickDm") : t("cgm.pickGroup")}</div>
          </>
        )}
      </motion.div>
    </OverlayPortal>
  );
}
