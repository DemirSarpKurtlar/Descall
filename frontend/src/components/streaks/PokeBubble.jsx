import { useLocale } from "../../context/LocaleContext";
import { resolveDisplayName } from "../../lib/userProfile";
import { PokeHandIcon } from "./StreakIcons.jsx";
import PokeButton from "./PokeButton.jsx";
import { nameVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

/**
 * Draft B poke message: an impact card with the jabbing hand and a tilted "DÜRT" stamp. An
 * incoming poke carries C's "Sen de dürt" reply button. The row itself is a DM with media_type
 * "poke" and no text (MessageList renders this instead of an empty bubble).
 */
export default function PokeBubble({ message, isOwn = false, peer = null, socket = null, fresh = false }) {
  const { t, locale } = useLocale();
  const from = message?.from || message?.sender || null;
  const other = isOwn ? peer : from;
  const name = other ? resolveDisplayName(other) : "";
  const names = nameVars(name, locale);
  const peerId = isOwn ? peer?.id || message?.to?.id : from?.id;
  const title = isOwn
    ? name ? t("dms.poke.outTitle", names) : t("dms.poke.outTitleAnon")
    : t("dms.poke.inTitle", names);
  return (
    <div className={`dms-pokecard${isOwn ? " is-own" : ""}`} data-testid="poke-bubble">
      <span className="dms-pokecard-hand" aria-hidden="true">
        <PokeHandIcon size={28} animate={fresh} />
        <span className={`dms-pokecard-burst${fresh ? " is-anim" : ""}`}>
          <i style={{ "--r": "-60deg" }} />
          <i style={{ "--r": "-20deg" }} />
          <i style={{ "--r": "20deg" }} />
        </span>
      </span>
      <span className="dms-pokecard-tx">
        <b>{title}</b>
        <small>{t("dms.poke.sub")}</small>
      </span>
      <span className="dms-stamp" aria-hidden="true">{t("dms.poke.stamp")}</span>
      {!isOwn && peerId && socket ? (
        <span className="dms-pokecard-act">
          <PokeButton socket={socket} peerId={peerId} peerName={name} variant="reply" />
        </span>
      ) : null}
    </div>
  );
}
