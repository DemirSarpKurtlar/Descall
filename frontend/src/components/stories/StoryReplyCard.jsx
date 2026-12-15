/**
 * The quote a story reply carries in a DM (`reply_to.story`, draft B: "Ayşe'nin hikâyesine yanıt
 * · Fotoğraf · 3 sa" with a small thumbnail). GET /api/stories/:id/thumb answers
 * `{ url, kind, expiresAt }` (one request per story per session, cached here): `url` is the
 * photo / video thumbnail, null for text / streak / badge / now stories (a small kind tile is
 * drawn instead); 404 = "Hikâye artık yok". A click opens the story while it still exists.
 *
 * A reaction DM (`reply_to.story.reaction`, empty text) is the same card with the reaction icon:
 * "Hikâyene tepki verdi" on the owner's side, "Ayşe'nin hikâyesine tepki verdin" on the sender's.
 */
import { memo, useEffect, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { Award, Flame, HandsClapping, Heart, Image, Music, SmileyWink, Sparkle, ThumbsUp, Type, Video } from "../ui/Icon.jsx";
import { getStoryThumb } from "../../api/stories";
import { STORY_REACTION_COLORS, kindLabelKey, storyAgeKey } from "../../lib/stories/model";
import { openStoryViewer } from "../../lib/stories/store";
import { trGenitive } from "../../lib/trSuffix";

const KIND_ICON = { photo: Image, video: Video, text: Type, streak: Flame, badge: Award, now: Music };
export const REACTION_ICON = { heart: Heart, fire: Flame, handsclapping: HandsClapping, smileywink: SmileyWink, sparkle: Sparkle, thumbsup: ThumbsUp };

const thumbs = new Map(); // storyId -> { url, kind } | { gone: true } | Promise

function loadThumb(id) {
  const hit = thumbs.get(id);
  if (hit && !(hit instanceof Promise)) return Promise.resolve(hit);
  if (hit) return hit;
  const p = getStoryThumb(id)
    .then((r) => {
      const v = r && r.ok !== false ? { url: r.url ? String(r.url) : null, kind: r.kind || null } : { gone: true };
      thumbs.set(id, v);
      return v;
    })
    .catch((e) => {
      const gone = e?.status === 404 || e?.status === 410;
      if (gone) thumbs.set(id, { gone: true });
      else thumbs.delete(id);
      return gone ? { gone: true } : { url: null };
    });
  thumbs.set(id, p);
  return p;
}

/** Test hook: forget cached thumbnails. */
export function resetStoryThumbs() {
  thumbs.clear();
}

function StoryReplyCard({ story, ownerName = "", mine = false, sentAt = null }) {
  const { t, locale } = useLocale();
  const cached = thumbs.get(story.id);
  const [thumb, setThumb] = useState(cached && !(cached instanceof Promise) ? cached : null);
  useEffect(() => {
    let alive = true;
    loadThumb(story.id).then((v) => {
      if (alive) setThumb(v);
    });
    return () => {
      alive = false;
    };
  }, [story.id]);
  const gone = Boolean(thumb?.gone);
  const kind = thumb?.kind || story.kind;
  const name = ownerName || story.ownerName || "";
  const nameGen = String(locale || "").startsWith("tr") && name ? trGenitive(name) : name;
  const reaction = story.reaction;
  const title = reaction
    ? mine ? t("sto.reply.reactedMine") : t("sto.reply.reacted", { name, nameGen })
    : mine ? t("sto.reply.titleMine") : t("sto.reply.title", { name, nameGen });
  const age = storyAgeKey(story.createdAt || sentAt);
  const meta = gone ? t("sto.reply.gone") : `${t(kindLabelKey(kind))} · ${t(age.key, age.vars)}`;
  const KindIcon = KIND_ICON[kind] || Image;
  const ReactIcon = reaction ? REACTION_ICON[reaction] : null;
  const open = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (gone || !story.ownerId) return;
    openStoryViewer({ userId: story.ownerId, storyId: story.id });
  };
  return (
    <button
      type="button"
      className={`sto-rq${gone ? " is-gone" : ""}${reaction ? " is-react" : ""}`}
      onClick={open}
      disabled={gone}
      aria-label={gone ? `${title}. ${meta}` : `${title}. ${t("sto.reply.aria")}`}
      data-testid="sto-reply-card"
      data-reaction={reaction || undefined}
    >
      <span className={`sto-rq-th is-${kind}${thumb?.url ? " has-img" : ""}`} aria-hidden="true">
        {thumb?.url ? <img src={thumb.url} alt="" loading="lazy" decoding="async" /> : <KindIcon size={16} />}
      </span>
      <span className="sto-rq-tx">
        <b>{title}</b>
        <span>{meta}</span>
      </span>
      {ReactIcon ? (
        <span className="sto-rq-re" style={{ "--rc": STORY_REACTION_COLORS[reaction] }} aria-hidden="true">
          <ReactIcon size={22} weight="fill" />
        </span>
      ) : null}
    </button>
  );
}

export default memo(StoryReplyCard);
