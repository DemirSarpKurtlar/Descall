/**
 * The chat game card is a lazy chunk (ChatGameCard.jsx + chat-games-card.css). While it
 * loads, the row shows the card's own loading shell (same box, chat-games.css), and the
 * game data is fetched at once (useChatGame), so the chunk and the data arrive together.
 * MessageList preloads the chunk at idle time when the feature is on.
 * A chunk that fails to load (offline, a replaced deploy) stays inside the card
 * (ChunkGuard): the shell says "Oyun yüklenemedi" with "Tekrar dene", and it tries again
 * by itself when the device is back online. Before, the failure took the chat pane down.
 */
import { Suspense, memo, useEffect } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { preloadableLazy } from "../../../lib/preloadableLazy";
import { GameTile } from "./GameTile";
import { ChunkGuard } from "./ChunkGuard";
import { useChatGame } from "./useChatGame";

const ChatGameCardChunk = preloadableLazy(() => import("./ChatGameCard"));

export function preloadChatGameCard() {
  return ChatGameCardChunk.preload().catch(() => {});
}

/** Same markup as ChatGameCard's loading state; `onRetry` = the chunk did not load. */
function GameCardShell({ message, compact = false, onRetry = null }) {
  const { t } = useLocale();
  const { kind } = useChatGame(message);
  const failed = typeof onRetry === "function";
  return (
    <div
      className={`cgm-card is-loading${failed ? " is-failed" : ""}${compact ? " is-compact" : ""}`}
      data-testid="cgm-card"
      aria-busy={failed ? undefined : "true"}
    >
      <div className="cgm-gh">
        <GameTile kind={kind} />
        <div className="cgm-tt">
          <b>{t(`cgm.kind.${kind || "xox"}`)}</b>
          <span role={failed ? "status" : undefined}>{failed ? t("cgm.loadFailed") : "\u00a0"}</span>
        </div>
      </div>
      <div className="cgm-gbody">
        {failed ? (
          <button type="button" className="cgm-retry" onClick={onRetry} data-testid="cgm-retry">
            {t("cgm.retry")}
          </button>
        ) : (
          <div className="cgm-skel" />
        )}
      </div>
    </div>
  );
}

function FailedCard({ message, compact, retry }) {
  const again = () => {
    ChatGameCardChunk.preload().then(retry, () => {});
  };
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <GameCardShell message={message} compact={compact} onRetry={again} />;
}

function LazyChatGameCard(props) {
  return (
    <ChunkGuard fallback={(retry) => <FailedCard message={props.message} compact={props.compact} retry={retry} />}>
      <Suspense fallback={<GameCardShell message={props.message} compact={props.compact} />}>
        <ChatGameCardChunk {...props} />
      </Suspense>
    </ChunkGuard>
  );
}

export default memo(LazyChatGameCard);
