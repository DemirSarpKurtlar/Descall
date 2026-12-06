/**
 * One reaction glyph: a standard emoji as text, a server emoji token (`<:name:id>`, draft C)
 * as its image (this server's, a loaded one, or the public image route), `:name:` when the
 * image is gone.
 */
import { useState, useSyncExternalStore } from "react";
import { parseEmojiTokens, resolveEmojiAnywhere, serverExpressionsVersion, subscribeServerExpressions } from "../../../lib/serverEmojis";
import { ensureServerExpressionBase } from "../../../lib/serverExpressionBase";

export function reactionToken(value) {
  const s = String(value || "");
  if (!s.startsWith("<")) return null;
  const [tok] = parseEmojiTokens(s);
  return tok && tok.token === s ? tok : null;
}

export default function ReactionEmoji({ value, serverId = null, className = "" }) {
  useSyncExternalStore(subscribeServerExpressions, serverExpressionsVersion, serverExpressionsVersion);
  // The URL that failed, not a flag: a restored emoji (remote route -> its own image again) retries.
  const [failedUrl, setFailedUrl] = useState(null);
  const tok = reactionToken(value);
  if (!tok) return <>{value}</>;
  ensureServerExpressionBase();
  const emoji = resolveEmojiAnywhere(tok.id, serverId, tok);
  if (!emoji || failedUrl === emoji.url) return <>{`:${tok.name}:`}</>;
  return (
    <img
      className={`reaction-server-emoji${className ? ` ${className}` : ""}`}
      src={emoji.url}
      alt={`:${tok.name}:`}
      title={`:${tok.name}:`}
      draggable={false}
      loading="lazy"
      decoding="async"
      onError={() => setFailedUrl(emoji.url)}
    />
  );
}
