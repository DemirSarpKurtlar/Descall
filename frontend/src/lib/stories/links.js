/**
 * In-app stories: where a push, an in-app notification or a link takes you (pure, no DOM).
 *
 *   storyIdFromSearch("?story=<id>")  -> id | null      deep link `/?story=<id>` (push / web push)
 *   storyNotificationTarget(data)     -> { kind: "viewer", userId, storyId }
 *                                       | { kind: "dm", peerId, storyId } | null
 *
 * Types: in-app `story_reply` | `story_reaction` | `story_new` (meta { storyId, ownerId, fromId,
 * reaction? }), push `story-reaction` | `story-new` (same fields on the payload). A new story
 * opens the viewer on it; a reply / reaction opens the DM with the person (the card is there).
 * Story editor draft A: `story_mention` / `story-mention` (Bahset) opens the viewer like a new story.
 * Stickers polish (18 Dec 2026): `story_voice` / `story-voice` (someone joined your voice invite,
 * the invite is live now, a countdown you asked about ended) opens the viewer on that story too.
 */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const STORY_NOTIFICATION_TYPES = Object.freeze(["story_reply", "story_reaction", "story_new", "story_mention", "story-reaction", "story-new", "story-reply", "story-mention", "story_voice", "story-voice"]);

export function storyIdFromSearch(search) {
  let params;
  try {
    params = new URLSearchParams(String(search || ""));
  } catch {
    return null;
  }
  const id = params.get("story");
  return id && ID_RE.test(id) ? id : null;
}

const clean = (v) => {
  const s = v == null ? "" : String(v);
  return ID_RE.test(s) ? s : null;
};

export function storyNotificationTarget(data) {
  if (!data || typeof data !== "object") return null;
  const type = String(data.type || "");
  if (!STORY_NOTIFICATION_TYPES.includes(type)) return null;
  const meta = data.meta && typeof data.meta === "object" ? data.meta : {};
  const storyId = clean(meta.storyId ?? data.storyId);
  const ownerId = clean(meta.ownerId ?? data.ownerId);
  const fromId = clean(meta.fromId ?? data.fromId);
  if (type === "story_new" || type === "story-new" || type === "story_mention" || type === "story-mention" || type === "story_voice" || type === "story-voice") {
    if (!storyId && !ownerId) return null;
    return { kind: "viewer", userId: ownerId, storyId };
  }
  if (!fromId) return storyId ? { kind: "viewer", userId: ownerId, storyId } : null;
  return { kind: "dm", peerId: fromId, storyId };
}
