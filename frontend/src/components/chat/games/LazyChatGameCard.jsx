/**
 * The chat game card is a lazy chunk (ChatGameCard.jsx + chat-games-card.css). While it
 * loads, the row shows the card's own loading shell (same box, chat-games.css), and the
 * game data is fetched at once (useChatGame), so the chunk and the data arrive together.
 * MessageList preloads the chunk at idle time when the feature is on.
 */
import { Suspense, memo } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { preloadableLazy } from "../../../lib/preloadableLazy";
import { GameTile } from "./GameTile";
import { useChatGame } from "./useChatGame";

const ChatGameCardChunk = preloadableLazy(() => import("./ChatGameCard"));

export function preloadChatGameCard() {
  return ChatGameCardChunk.preload().catch(() => {});
}

/** Same markup as ChatGameCard's loading state. */
function GameCardShell({ message, compact = false }) {
  const { t } = useLocale();
  const { kind } = useChatGame(message);
  return (
    <div className={`cgm-card is-loading${compact ? " is-compact" : ""}`} data-testid="cgm-card" aria-busy="true">
      <div className="cgm-gh">
        <GameTile kind={kind} />
        <div className="cgm-tt">
          <b>{t(`cgm.kind.${kind || "xox"}`)}</b>
          <span>&nbsp;</span>
        </div>
      </div>
      <div className="cgm-gbody">
        <div className="cgm-skel" />
      </div>
    </div>
  );
}

function LazyChatGameCard(props) {
  return (
    <Suspense fallback={<GameCardShell message={props.message} compact={props.compact} />}>
      <ChatGameCardChunk {...props} />
    </Suspense>
  );
}

export default memo(LazyChatGameCard);
