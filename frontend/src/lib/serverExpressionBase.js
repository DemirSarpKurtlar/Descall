/**
 * Points remote server emoji / sticker images (lib/serverEmojis.js remoteExpressionUrl) at the
 * primary API once, so a Descall+ token of another server (DMs, groups, other servers) draws
 * from GET /api/servers/expressions/:kind/:id/image.
 */
import { primaryApiBase } from "./nodeRouting";
import { setServerExpressionImageBase } from "./serverEmojis";

let done = false;

export function ensureServerExpressionBase() {
  if (done) return;
  try {
    setServerExpressionImageBase(primaryApiBase());
    done = true;
  } catch {
    done = false;
  }
}
