import { useCallback } from "react";
import { useLocale } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { PokeHandIcon } from "./StreakIcons.jsx";
import { POKE_SRC } from "../../lib/descallStickers.js";
import { isPokePending, sendPoke, usePokeCooldown } from "./pokeState";
import { mmss, nameVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

/**
 * "Dürt" button. Variants: "header" (icon button, B/C pill when `prominent`), "strip" (the big
 * shaking button of the risk strip), "card" (streak card, full width), "reply" ("Sen de dürt"
 * on an incoming poke). While the 5 minute gap runs it shows the time left and is disabled.
 * `shake` = the minute parity (restarts B's nudge once a minute, a few runs, never infinite).
 * `short` = the bare "Dürt" (phone today card / risk strip, drafts B + C): the name lives in the
 * card already and a long one squeezed the text next to it; the accessible name keeps it.
 */
export default function PokeButton({ socket, peerId, peerName = "", variant = "header", prominent = false, seenAt = 0, shake = null, short = false, onSent }) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const left = usePokeCooldown(peerId, seenAt);
  const names = nameVars(peerName, locale);
  // Pending = sent, the server has not answered yet: disabled, no countdown.
  const pending = !left && isPokePending(peerId);
  const waiting = left > 0 || pending;

  const poke = useCallback(
    (e) => {
      e?.stopPropagation?.();
      const out = sendPoke(socket, peerId, { seenAt });
      if (out.ok) {
        toast?.(t("dms.poke.sent", names), "success");
        onSent?.();
      } else if (out.reason === "pending") {
        /* the first tap is still on its way */
      } else if (out.reason === "cooldown") {
        toast?.(t("dms.poke.wait", { time: mmss(out.leftMs) }), "info");
      } else {
        toast?.(t("dms.poke.errOffline"), "error");
      }
    },
    [socket, peerId, seenAt, toast, t, names, onSent]
  );

  const label =
    variant === "reply"
      ? t("dms.poke.again")
      : short || (variant === "header" && !prominent)
        ? t("dms.poke.label")
        : t("dms.poke.labelName", names);
  const title = left > 0 ? t("dms.poke.wait", { time: mmss(left) }) : short && peerName ? t("dms.poke.labelName", names) : label;
  const cls = [
    "dms-poke-btn",
    `is-${variant}`,
    prominent ? "is-prominent" : "",
    waiting ? "is-wait" : "",
    shake != null && !waiting ? `shake-${shake % 2 ? "a" : "b"}` : "",
  ].filter(Boolean).join(" ");

  // Emoji panel quick button (draft B): the poke picture, "Dürt" and "seriye sayılır".
  if (variant === "picker") {
    return (
      <button type="button" className={`ds-quick-btn is-poke${waiting ? " is-wait" : ""}`} onClick={poke} disabled={waiting} title={title} aria-label={title} data-testid="ds-quick-poke">
        <img src={POKE_SRC} alt="" draggable={false} />
        <span className="ds-quick-t">
          <span className="ds-quick-l">{left > 0 ? mmss(left) : t("dms.poke.label")}</span>
          <small className="ds-quick-s">{t("dms.poke.counts")}</small>
        </span>
      </button>
    );
  }
  if (variant === "header" && !prominent) {
    return (
      <button type="button" className={`icon-btn dms-poke-icon${waiting ? " is-wait" : ""}`} onClick={poke} disabled={waiting} title={title} aria-label={title}>
        <PokeHandIcon size={20} />
        {waiting ? <span className="dms-poke-wait-dot" aria-hidden="true" /> : null}
      </button>
    );
  }
  return (
    <button type="button" className={cls} onClick={poke} disabled={waiting} title={title} aria-label={title}>
      <PokeHandIcon size={variant === "reply" ? 15 : variant === "strip" ? 20 : 18} animate={!waiting && variant !== "reply"} />
      <span className="dms-poke-btn-l">{left > 0 ? mmss(left) : label}</span>
    </button>
  );
}
