/**
 * Story DM cards, owner pick draft A "Mini hikâye" (/mnt/project-files/descall-report/toplu-surum/
 * 04-hikaye-sistemi/taslaklar/mesajlar/dm-a-*.png). A DM with `reply_to.story` shows one line
 * ("Ayşe'nin hikâyesine tepki verdin") over a real mini copy of the story, drawn by the viewer's
 * own StoryContent from the message's snapshot (`snap`, server lib/stories/dmCards.js): the text
 * story on its colour with its text, the streak / badge / "Şu an" card, the photo (live
 * thumbnail) with its caption and stickers. Five cards, rules in lib/stories/dmCard.js:
 * - reaction: the reaction glyph in a knock-out disc on the tile's corner, "×3" when several
 *   reactions were folded into this DM;
 * - reply: small tile + the story's text as a quote; the message text follows (MessageList);
 * - mention: "Hikâyeyi gör" + "Teşekkür et" (a heart reaction) for the mentioned friend;
 * - answer: the question card; the answer is the message text;
 * - voice: the invite (title · time, live "N kişi katılıyor" for the owner while it runs).
 * The small chip on the tile is the story's own time (the message time stays in the row
 * header). After 24 h (or a 404 from /thumb) the tile is the blurred colour + "Süresi doldu" and
 * the quote still says what it was. GET /api/stories/:id/thumb answers { url, kind, expiresAt }
 * (one request per story per session, cached).
 */
import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatTime } from "../../i18n/format";
import { getStoryThumb, getStickerResults, reactStory } from "../../api/stories";
import { STORY_REACTION_COLORS, kindLabelKey } from "../../lib/stories/model";
import { cardRole, dayOffset, expiresAtMs, goneBackdrop, hidesText, isExpired, mentionedName, miniStory, MINI_W, reactionStack, titleKey } from "../../lib/stories/dmCard";
import { textBg } from "../../lib/stories/viewerModel.js";
import { openStoryViewer } from "../../lib/stories/store";
import { trAblative, trGenitive } from "../../lib/trSuffix";
import "../../styles/story-dm.css";
import { IcAt, IcCheck, IcHourglass, IcMic, IcPlay, IcQuestion, IcReply, REACTION_ICON } from "./dmCardIcons.jsx";

export { REACTION_ICON };
const StoryMini = lazy(() => import("./StoryMini.jsx"));

const thumbs = new Map(); // storyId -> { url, kind, expiresAt } | { gone: true } | Promise

function loadThumb(id) {
  const hit = thumbs.get(id);
  if (hit && !(hit instanceof Promise)) return Promise.resolve(hit);
  if (hit) return hit;
  const p = getStoryThumb(id)
    .then((r) => {
      const v = r && r.ok !== false ? { url: r.url ? String(r.url) : null, kind: r.kind || null, expiresAt: r.expiresAt || null } : { gone: true };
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

/** Test hook: forget cached thumbnails, voice totals and thanks. */
export function resetStoryThumbs() {
  thumbs.clear();
  voiceTotals.clear();
  thanked.clear();
}

/* Voice invite totals (owner / viewer of a live story): one request per story per session. */
const voiceTotals = new Map(); // storyId -> { total, people } | Promise
function loadVoice(storyId, stickerId) {
  const hit = voiceTotals.get(storyId);
  if (hit && !(hit instanceof Promise)) return Promise.resolve(hit[stickerId] || null);
  const p = hit || getStickerResults(storyId)
    .then((r) => {
      const v = r && r.ready !== false && r.results ? r.results : {};
      voiceTotals.set(storyId, v);
      return v;
    })
    .catch(() => {
      voiceTotals.delete(storyId);
      return {};
    });
  if (!hit) voiceTotals.set(storyId, p);
  return p.then((v) => (v && v[stickerId]) || null);
}

const thanked = new Set(); // story ids thanked in this session (Teşekkür et)

/** Re-render once when the story runs out (a single timer, never an interval). */
function useExpiry(mark, thumb) {
  const [, bump] = useState(0);
  const end = Number.isFinite(expiresAtMs(mark)) ? expiresAtMs(mark) : Date.parse(thumb?.expiresAt || "");
  useEffect(() => {
    if (!Number.isFinite(end)) return undefined;
    const left = end - Date.now();
    if (left <= 0 || left > 26 * 3600 * 1000) return undefined;
    const id = window.setTimeout(() => bump((n) => n + 1), left + 250);
    return () => window.clearTimeout(id);
  }, [end]);
  return end;
}

/** The tile of a story that is gone: its blurred colours + hourglass (+ "Süresi doldu" when wide). */
function GoneTile({ mark, width, t }) {
  const back = goneBackdrop(mark);
  const textCss = !mark.blur && mark.kind === "text" && mark.snap?.bg ? textBg(mark.snap.bg).css : null;
  return (
    <span className="sdm-gone">
      <span
        className={`sdm-gone-bg${back.image ? " is-img" : ""}`}
        style={back.image ? { backgroundImage: `url("${back.image}")` } : { background: textCss || back.css }}
      />
      <span className="sdm-gone-in">
        <IcHourglass size={Math.max(14, Math.round(width / 5))} weight="regular" />
        {width >= 60 ? <span>{t("stodm.gone")}</span> : null}
      </span>
    </span>
  );
}

/** Placeholder while the mini renderer loads (same size and colour family, no jump). */
function MiniFallback({ mark }) {
  const back = goneBackdrop(mark);
  return <span className="sdm-fallback" style={back.image ? { backgroundImage: `url("${back.image}")` } : { background: back.css }} />;
}

function StoryReplyCard({ story: mark, ownerName = "", owner = null, mine = false, senderIsMe = false, sentAt = null, peerId = "", peerName = "" }) {
  const { t, locale } = useLocale();
  const role = cardRole(mark);
  const cached = thumbs.get(mark.id);
  const [thumb, setThumb] = useState(cached && !(cached instanceof Promise) ? cached : null);
  const end = useExpiry(mark, thumb);
  const expired = isExpired(mark, { thumb }) || (Number.isFinite(end) && Date.now() >= end);
  const goneByTime = isExpired(mark);
  useEffect(() => {
    if (goneByTime) return undefined; // nothing to load for a story that is surely gone
    let alive = true;
    loadThumb(mark.id).then((v) => {
      if (alive) setThumb(v);
    });
    return () => {
      alive = false;
    };
  }, [mark.id, goneByTime]);

  // Voice card: live joiners while the story runs.
  const [voice, setVoice] = useState(null);
  useEffect(() => {
    if (role !== "voice" || expired || !mark.sticker?.id) return undefined;
    let alive = true;
    loadVoice(mark.id, mark.sticker.id).then((v) => {
      if (alive) setVoice(v);
    });
    return () => {
      alive = false;
    };
  }, [role, expired, mark.id, mark.sticker?.id]);

  // Motion: only a card that just arrived (or just grew) animates; a loaded history is drawn in place.
  const freshRef = useRef(null);
  if (freshRef.current == null) {
    const at = Date.parse(mark.lastAt || sentAt || "");
    freshRef.current = Number.isFinite(at) && Date.now() - at < 15000;
  }
  const prevCount = useRef(mark.count);
  const grew = mark.count > (prevCount.current || 1);
  useEffect(() => {
    prevCount.current = mark.count;
  }, [mark.count]);

  const [thanks, setThanks] = useState(thanked.has(mark.id) ? "done" : "idle");
  const thank = useCallback(async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (thanks !== "idle") return;
    setThanks("busy");
    try {
      await reactStory(mark.id, "heart");
      thanked.add(mark.id);
      setThanks("done");
    } catch {
      setThanks("idle");
    }
  }, [mark.id, thanks]);

  const name = ownerName || mark.ownerName || "";
  const tr = String(locale || "").startsWith("tr");
  const nameGen = tr && name ? trGenitive(name) : name;
  // The owner's mention card names the person it went to ("Hikâyende Can'dan bahsettin").
  const mentioned = role === "mention" && (mine || senderIsMe) ? mentionedName(mark, { peerId, peerName }) : "";
  const title = mentioned
    ? t(titleKey(mark, { ownerIsMe: mine, senderIsMe, named: true }), { name: mentioned, nameAbl: tr ? trAblative(mentioned) : mentioned })
    : t(titleKey(mark, { ownerIsMe: mine, senderIsMe }), { name, nameGen });
  const kindLabel = t(kindLabelKey(mark.kind));
  const width = MINI_W[role] || MINI_W.reply;
  const created = mark.createdAt || null;
  const day = dayOffset(created);
  const when = created ? `${day === 1 ? `${t("stodm.yesterday")} ` : ""}${formatTime(created, locale)}` : "";
  const reaction = role === "reaction" ? mark.reaction : null;
  const ReactIcon = reaction ? REACTION_ICON[reaction] : null;
  const stack = role === "reaction" ? reactionStack(mark) : [];
  const count = role === "reaction" ? mark.count || 1 : 1;
  const canOpen = !expired && Boolean(mark.ownerId);
  const open = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!canOpen) return;
    openStoryViewer({ userId: mark.ownerId, storyId: mark.id });
  };
  const onKey = (e) => {
    if (e.key === "Enter" || e.key === " ") open(e);
  };
  const LabIcon = role === "reaction" && ReactIcon ? ReactIcon : role === "mention" ? IcAt : role === "answer" ? IcQuestion : role === "voice" ? IcMic : IcReply;
  const tileAria = [
    title,
    count > 1 ? t("stodm.count", { n: count }) : "",
    expired ? t("stodm.goneLine") : `${kindLabel}${when ? `, ${t("stodm.sharedAt", { when })}` : ""}`,
    canOpen ? t("sto.reply.aria") : "",
  ].filter(Boolean).join(". ");
  const mini = miniStory(mark, { thumbUrl: thumb?.url || null });
  const label = String(mark.label || "").trim();

  const inertRef = useCallback((el) => {
    if (el) el.setAttribute("inert", "");
  }, []);

  let side = null;
  if (role === "reply" || (expired && role !== "mention" && role !== "reaction")) {
    side = (
      <span className="sdm-quote">
        {expired ? <span className="sdm-quote-gone">{t("stodm.goneLine")}</span> : null}
        {label ? <q className="sdm-q">{label}</q> : null}
        <span className="sdm-meta">{expired ? kindLabel : [kindLabel, when].filter(Boolean).join(" · ")}</span>
      </span>
    );
  }
  if (role === "answer" && !expired) {
    side = (
      <span className="sdm-qcard">
        <b>{mark.sticker?.prompt || label || t("stodm.question")}</b>
      </span>
    );
  }
  if (role === "voice" && !expired) {
    const total = Number(voice?.total) || 0;
    const people = Array.isArray(voice?.people) ? voice.people.slice(0, 3) : [];
    const head = [mark.sticker?.title || t("stodm.voiceTitle"), mark.sticker?.at || ""].filter(Boolean).join(" · ");
    side = (
      <span className="sdm-vcard">
        <span className="sdm-vi"><IcMic size={17} weight="fill" /></span>
        <span className="sdm-vt">
          <b>{head}</b>
          <small>{total > 1 ? t("stodm.voiceCount", { n: total }) : t(mine ? "stodm.voiceIn" : "stodm.voiceOut")}</small>
        </span>
        {people.length ? (
          <span className="sdm-faces" aria-hidden="true">
            {people.map((p, i) => (
              <span key={p.user?.id || i} className="sdm-face" style={p.user?.avatarUrl ? { backgroundImage: `url("${p.user.avatarUrl}")` } : undefined}>
                {p.user?.avatarUrl ? null : String(p.user?.displayName || p.user?.username || "?").slice(0, 1).toUpperCase()}
              </span>
            ))}
          </span>
        ) : null}
      </span>
    );
  }
  if (role === "mention" && !expired && !mine && !senderIsMe) {
    side = (
      <span className="sdm-acts">
        <button type="button" className="sdm-btn is-pri" onClick={open} data-testid="sdm-open">
          <IcPlay size={13} weight="fill" />
          <span>{t("stodm.open")}</span>
        </button>
        <button type="button" className={`sdm-btn${thanks === "done" ? " is-done" : ""}`} onClick={thank} disabled={thanks !== "idle"} aria-pressed={thanks === "done"} data-testid="sdm-thank">
          {thanks === "done" ? <IcCheck size={13} weight="bold" /> : <REACTION_ICON.heart size={13} />}
          <span>{t(thanks === "done" ? "stodm.thanked" : "stodm.thank")}</span>
        </button>
      </span>
    );
  }

  return (
    <div
      className={`sdm is-${role}${expired ? " is-gone" : ""}${freshRef.current ? " is-fresh" : ""}${side ? " has-side" : ""}`}
      data-testid="sto-reply-card"
      data-role={role}
      data-reaction={reaction || undefined}
      data-count={count > 1 ? count : undefined}
      data-hides-text={hidesText(mark) ? "1" : undefined}
    >
      <div className="sdm-lab">
        <LabIcon size={13} weight={role === "reaction" ? "fill" : "bold"} className="sdm-lab-ic" style={reaction ? { color: STORY_REACTION_COLORS[reaction] } : undefined} />
        <span>{title}</span>
      </div>
      <div className="sdm-row">
        <div
          className={`sdm-tile${canOpen ? " can-open" : ""}`}
          role={canOpen ? "button" : "img"}
          tabIndex={canOpen ? 0 : undefined}
          onClick={open}
          onKeyDown={canOpen ? onKey : undefined}
          aria-label={tileAria}
          title={!expired && when ? t("stodm.sharedAt", { when }) : undefined}
          style={{ "--w": `${width}px` }}
        >
          <span className="sdm-mst" ref={inertRef} aria-hidden="true">
            {expired ? (
              <GoneTile mark={mark} width={width} t={t} />
            ) : (
              <>
                <Suspense fallback={<MiniFallback mark={mark} />}>
                  <StoryMini story={mini} owner={owner} />
                </Suspense>
                <span className="sdm-top" />
                <span className="sdm-bar"><i /></span>
                {when ? <span className="sdm-when">{when}</span> : null}
              </>
            )}
          </span>
          {ReactIcon ? (
            <span className="sdm-rx" style={{ "--rc": STORY_REACTION_COLORS[reaction] }} aria-hidden="true">
              <span><ReactIcon size={role === "reaction" && width < 80 ? 16 : 21} weight="fill" /></span>
            </span>
          ) : null}
          {count > 1 ? (
            <span className={`sdm-cnt${grew ? " is-grew" : ""}`} aria-hidden="true" data-testid="sdm-count">
              <span key={count}>{`×${count}`}</span>
            </span>
          ) : null}
          {stack.length > 1 ? (
            <span className="sdm-stack" aria-hidden="true">
              {stack.slice(1).map((r) => {
                const I = REACTION_ICON[r];
                return I ? <span key={r} style={{ "--rc": STORY_REACTION_COLORS[r] }}><I size={11} weight="fill" /></span> : null;
              })}
            </span>
          ) : null}
        </div>
        {side}
      </div>
    </div>
  );
}

export default memo(StoryReplyCard);
