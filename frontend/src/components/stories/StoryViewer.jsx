/**
 * Story viewer, draft B "Tam ekran" (docs/design/in-app-stories/draft-b-viewer.png, -types,
 * -viewers). Desktop: the whole window under the title bar, a giant blur of the story's own
 * colours behind, the story card in the middle, neighbour cards (avatar, name, time) and
 * arrows at the sides. Phone: the story fills the screen with a black band for the reply.
 *
 * Timing comes from lib/stories/viewerModel.js durationOf (video = its real length). The story
 * pauses while it is held, while the reply field / quick reactions / a menu / the viewers sheet
 * / a dialog is open, while it loads and while the window is hidden. One rAF loop runs only
 * while a story plays and stops when it ends or pauses.
 */
import { titlebarHeight, isPhoneLayout, viewerLayout } from "../../lib/stories/layout.js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import useModalFocus from "../../hooks/useModalFocus";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import Avatar from "../ui/Avatar.jsx";
import ReportUserModal from "../social/ReportUserModal.jsx";
import { confirmAction } from "../../lib/glassConfirm.js";
import { hapticImpactLight, hapticSelection } from "../../lib/fluid/haptics.js";
import { showToast } from "../../lib/toastBus.js";
import { directPath } from "../../lib/appRoutes.js";
import { downloadBlob } from "../../lib/storyShareOut.js";
import { trDative, trGenitive } from "../../lib/trSuffix.js";
import { useStoryFeed, markStorySeen } from "../../lib/stories/store.js";
import { fetchUserStories, removeStory, sendReaction, sendReply, fetchViewers, muteFriend, unmuteFriend, forgetStory, reloadFeed, feedOf } from "../../lib/stories/client.js";
import {
  REACTIONS, ageOf, barFills, buildSequence, durationOf, faceRow, gestureOf, HOLD_MS, jumpPerson, nearby, startIndex, step, tapZone, upcoming,
} from "../../lib/stories/viewerModel.js";
import { StoryBackdrop, StoryContent } from "./StoryCards.jsx";
import { isCloseStory } from "../../lib/stories/model.js";
import { ClosePill } from "../closeFriends/CloseFriendBits.jsx";
import StoryViewersSheet from "./StoryViewersSheet.jsx";
import StoryLayers from "./layers/StoryLayers.jsx";
import useStickerAnswers, { prefetchStickers } from "./layers/useStickerAnswers.js";
import YearYou from "../yearRecap/YearYou.jsx";
import {
  IcX, IcPause, IcPlay, IcSpeaker, IcSpeakerOff, IcDots, IcDotsV, IcLeft, IcRight, IcHeart, IcSend, IcTrash, IcDownload,
  IcGear, IcUser, IcEyeOff, IcFlag, IcCheck, IcPlus, REACTION_ICONS, StoryMark,
} from "./storyIcons.jsx";

const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();
const idOf = (v) => (v == null ? "" : String(v));

// "Sound on" stays on for the rest of the session once chosen (draft: videos start muted).
let sessionSound = false;

function useLayout() {
  const calc = () => (typeof window === "undefined"
    ? { phone: false, cw: 383, ch: 680, nb: 2, arrows: true }
    : { phone: isPhoneLayout(), ...viewerLayout(window.innerWidth, window.innerHeight, titlebarHeight()) });
  const [lay, setLay] = useState(calc);
  useEffect(() => {
    const on = () => setLay(calc());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return lay;
}

function ageText(t, iso) {
  const a = ageOf(iso);
  return a.unit === "now" ? t("stov.age.now") : t(`stov.age.${a.unit}`, { n: a.n });
}

function Ring({ user, size, seen }) {
  return (
    <span className={`stv-ring${seen ? " seen" : ""}`}>
      <Avatar user={user} name={nameOf(user)} size={size} frame={false} animate="never" />
    </span>
  );
}

function Neighbour({ group, side, depth, onOpen, t }) {
  const st = group.stories[startIndex(group.stories)] || group.stories[0];
  const latest = group.stories[group.stories.length - 1];
  const seen = group.stories.every((s) => s.seen);
  const name = group.own ? t("stov.you") : nameOf(group.user);
  return (
    <button type="button" className={`stv-nb ${depth === 1 ? "in" : "out"} ${side}`} onClick={onOpen} aria-label={name}>
      <div className="stv-nb-st" aria-hidden="true">
        {st?.kind === "photo" || st?.kind === "video" ? (
          st.thumbUrl || st.kind === "photo" ? <img src={st.thumbUrl || st.mediaUrl} alt="" draggable={false} /> : null
        ) : (
          <StoryContent story={st} owner={group.user} still showChip={false} />
        )}
      </div>
      <div className="stv-nb-sh" />
      <div className="stv-nb-c">
        <Ring user={group.user} size={depth === 1 ? 46 : 38} seen={seen} />
        <b>{name}</b>
        <span>{ageText(t, latest?.createdAt)}</span>
      </div>
    </button>
  );
}

export default function StoryViewer({ detail, me, onClose, onNavigate, onCompose }) {
  const { t, locale } = useLocale();
  const snap = useStoryFeed();
  const feed = useMemo(() => feedOf(snap), [snap]);
  const lay = useLayout();
  const meId = idOf(me?.id);
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const videoRef = useRef(null);
  const fieldRef = useRef(null);
  const fillRefs = useRef([]);
  const elapsed = useRef(0);

  // ---- sequence -------------------------------------------------------------------------
  // The people (and their order) are fixed when the viewer opens; their stories follow the feed.
  const [seed, setSeed] = useState(null); // { ids, own, extra: { [uid]: { user, stories } } }
  const [missing, setMissing] = useState(false);
  const [gone, setGone] = useState(() => new Set()); // deleted / muted away
  const tried = useRef(false);

  useEffect(() => {
    if (seed || missing) return;
    const wantUser = idOf(detail?.userId);
    const wantStory = idOf(detail?.storyId);
    let uid = wantUser;
    if (!uid && wantStory) {
      if ((feed.me?.stories || []).some((s) => idOf(s.id) === wantStory)) uid = meId;
      else uid = idOf((feed.people || []).find((p) => (p.stories || []).some((s) => idOf(s.id) === wantStory))?.user?.id);
    }
    const extra = detail?.stories ? { user: detail.user || { id: uid }, stories: detail.stories } : null;
    const seq = uid || !wantStory ? buildSequence({ ...feed, me: { ...(feed.me || {}), user: me } }, meId, uid, { extra }) : null;
    if (seq) {
      const own = Boolean(seq.groups[0]?.own);
      const ex = {};
      for (const g of seq.groups) ex[idOf(g.user.id)] = { user: g.user, stories: g.stories };
      setSeed({ ids: seq.groups.map((g) => idOf(g.user.id)), own, extra: ex, start: { uid: idOf(seq.groups[seq.g].user.id), sid: wantStory } });
      return;
    }
    if (!feed.ready && feed.loading) return; // wait for the feed
    if (!feed.ready && !tried.current && !wantUser) {
      tried.current = true;
      reloadFeed();
      return;
    }
    if (wantUser && wantUser !== meId && !tried.current) {
      tried.current = true;
      fetchUserStories(wantUser)
        .then((out) => {
          const stories = Array.isArray(out?.stories) ? out.stories : [];
          if (!stories.length) return setMissing(true);
          const user = out?.user || detail?.user || { id: wantUser };
          setSeed({ ids: [wantUser], own: false, extra: { [wantUser]: { user, stories } }, start: { uid: wantUser, sid: wantStory } });
          return undefined;
        })
        .catch(() => setMissing(true));
      return;
    }
    setMissing(true);
  }, [feed, seed, missing, detail, me, meId]);

  const groups = useMemo(() => {
    if (!seed) return [];
    const now = Date.now();
    const live = (list) => (Array.isArray(list) ? list : []).filter((s) => s && s.id && !gone.has(idOf(s.id)) && (!s.expiresAt || Date.parse(s.expiresAt) > now));
    return seed.ids
      .filter((uid) => !gone.has(`u:${uid}`))
      .map((uid) => {
        if (seed.own) return { user: { ...(me || {}), ...(feed.me?.user || {}) }, own: true, stories: live(feed.me?.stories?.length ? feed.me.stories : seed.extra[uid]?.stories) };
        const p = (feed.people || []).find((x) => idOf(x.user?.id) === uid);
        return p ? { user: p.user, own: false, stories: live(p.stories) } : { ...seed.extra[uid], own: false, stories: live(seed.extra[uid]?.stories) };
      })
      .filter((g) => g.stories.length);
  }, [seed, feed, gone, me]);

  // Cursor by ids, so feed updates never jump to another story.
  const [cur, setCur] = useState(null); // { uid, sid }
  const [ended, setEnded] = useState(false);
  const last = useRef({ g: 0, s: 0 });
  useEffect(() => {
    if (!seed || cur) return;
    const g = groups.find((x) => idOf(x.user.id) === seed.start.uid) || groups[0];
    if (!g) return;
    const s = startIndex(g.stories, seed.start.sid);
    setCur({ uid: idOf(g.user.id), sid: idOf(g.stories[s].id) });
  }, [seed, groups, cur]);

  let g = groups.findIndex((x) => idOf(x.user.id) === cur?.uid);
  let s = g >= 0 ? groups[g].stories.findIndex((x) => idOf(x.id) === cur?.sid) : -1;
  const lost = Boolean(cur) && (g < 0 || s < 0);
  useEffect(() => {
    if (!lost) return;
    if (!groups.length) {
      if (seed?.own) onClose();
      else setEnded(true);
      return;
    }
    const lg = Math.min(last.current.g, groups.length - 1);
    const same = groups.findIndex((x) => idOf(x.user.id) === cur.uid);
    const grp = groups[same >= 0 ? same : lg];
    const si = same >= 0 ? Math.min(last.current.s, grp.stories.length - 1) : startIndex(grp.stories);
    setCur({ uid: idOf(grp.user.id), sid: idOf(grp.stories[si].id) });
  }, [lost, groups, cur, seed, onClose]);
  if (g >= 0 && s >= 0) last.current = { g, s };
  const group = g >= 0 ? groups[g] : null;
  const story = group && s >= 0 ? group.stories[s] : null;
  const own = Boolean(group?.own);

  // ---- pause state ------------------------------------------------------------------------
  const [hold, setHold] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [stickerTyping, setStickerTyping] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [report, setReport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.visibilityState === "hidden");
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sound, setSound] = useState(sessionSound);
  const [reply, setReply] = useState("");
  const [sent, setSent] = useState(null);
  const [reacted, setReacted] = useState({}); // storyId -> reaction key (optimistic)
  const [viewers, setViewers] = useState({}); // storyId -> data | "error"
  const [enter, setEnter] = useState(true);
  const openResults = useCallback(() => setSheet("stickers"), []);
  // Stickers polish (18 Dec 2026): a mention opens that profile; "Sese gir" on a live voice
  // invite closes the viewer and lets the app take you to the owner (useStoryVoiceEnter).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openMention = useCallback((user) => {
    if (!user?.id) return;
    onCloseRef.current?.();
    window.setTimeout(() => window.dispatchEvent(new CustomEvent("descall:open-profile", { detail: { user } })), 0);
  }, []);
  const enterVoice = useCallback((owner) => {
    if (!owner?.id) return;
    onCloseRef.current?.();
    window.setTimeout(() => window.dispatchEvent(new CustomEvent("descall:story-voice-enter", { detail: { user: owner } })), 0);
  }, []);
  const interact = useStickerAnswers(story, { own, t, onTyping: setStickerTyping, onOpenResults: openResults, onMention: openMention, onEnterVoice: enterVoice });
  const playing = Boolean(story) && ready && !failed && !ended && !hold && !userPaused && !typing && !stickerTyping && !menu && !sheet && !report && !busy && !hidden;

  useEffect(() => {
    const on = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  // A new story: from zero, loading again. Every bar of the person is painted again (before =
  // full, this one and after = empty): the clock writes inline transforms, so a bar left half
  // full by a skip or a step back would otherwise stay half full next to the one playing.
  const sid = idOf(story?.id);
  const [nonce, setNonce] = useState(0);
  const barCount = group ? group.stories.length : 0;
  useLayoutEffect(() => {
    elapsed.current = 0;
    setReady(false);
    setFailed(false);
    setSent(null);
    setStickerTyping(false);
  }, [sid, s, nonce]);
  useLayoutEffect(() => {
    barFills(barCount, s).forEach((v, i) => {
      const fill = fillRefs.current[i];
      if (fill) fill.style.transform = `scaleX(${v})`;
    });
  }, [sid, s, nonce, barCount]);

  useEffect(() => {
    if (!enter) return undefined;
    const id = setTimeout(() => setEnter(false), 260);
    return () => clearTimeout(id);
  }, [enter]);

  // Loading watchdog.
  useEffect(() => {
    if (!sid || ready || failed) return undefined;
    const id = setTimeout(() => setFailed(true), 15000);
    return () => clearTimeout(id);
  }, [sid, ready, failed]);

  // Seen once it is really on screen (never for own stories).
  const marked = useRef(new Set());
  useEffect(() => {
    if (!story || own || !ready || marked.current.has(sid)) return;
    marked.current.add(sid);
    if (!story.seen) markStorySeen(sid);
  }, [story, own, ready, sid]);

  // Sticker totals of the stories around this one load ahead, so they open with their numbers.
  useEffect(() => {
    if (!group) return;
    for (const st of nearby(groups, { g, s })) prefetchStickers(st);
  }, [groups, g, s, group]);

  // Warm up the next picture.
  useEffect(() => {
    if (!group) return;
    const nx = upcoming(groups, { g, s });
    const src = nx?.kind === "photo" ? nx.mediaUrl : nx?.thumbUrl;
    if (src && typeof Image !== "undefined") {
      const img = new Image();
      img.decoding = "async";
      img.src = src;
    }
  }, [groups, g, s, group]);

  // Own story: who saw it (faces + count), refreshed when the sheet opens.
  const loadViewers = useCallback((id) => {
    fetchViewers(id)
      .then((data) => setViewers((m) => ({ ...m, [id]: data || { viewers: [] } })))
      .catch(() => setViewers((m) => ({ ...m, [id]: "error" })));
  }, []);
  useEffect(() => {
    if (own && sid && viewers[sid] === undefined) loadViewers(sid);
  }, [own, sid, viewers, loadViewers]);

  // ---- navigation ---------------------------------------------------------------------------
  const goTo = useCallback((pos) => {
    const grp = groups[pos.g];
    const st = grp?.stories[pos.s];
    if (!st) return;
    setCur({ uid: idOf(grp.user.id), sid: idOf(st.id) });
  }, [groups]);

  const finish = useCallback(() => {
    if (seed?.own || (groups.length <= 1 && own)) {
      onClose();
      return;
    }
    setEnded(true);
  }, [seed, groups, own, onClose]);

  const next = useCallback(() => {
    if (g < 0) return;
    const r = step(groups, { g, s }, 1);
    if (r.end) finish();
    else goTo(r);
  }, [groups, g, s, goTo, finish]);

  const restartCurrent = useCallback(() => {
    elapsed.current = 0;
    const v = videoRef.current;
    if (v) {
      try {
        v.currentTime = 0;
      } catch {
        /* not seekable yet */
      }
    }
    const fill = fillRefs.current[s];
    if (fill) fill.style.transform = "scaleX(0)";
  }, [s]);

  const prev = useCallback(() => {
    if (g < 0) return;
    const r = step(groups, { g, s }, -1);
    if (r.restart) restartCurrent();
    else goTo(r);
  }, [groups, g, s, goTo, restartCurrent]);

  const person = useCallback((dir) => {
    if (g < 0) return;
    const r = jumpPerson(groups, { g, s }, dir);
    if (r.end) finish();
    else if (r.restart) restartCurrent();
    else goTo(r);
  }, [groups, g, s, goTo, finish, restartCurrent]);

  // ---- the clock --------------------------------------------------------------------------
  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    if (!playing || !story) return undefined;
    const isVideo = story.kind === "video";
    const total = durationOf(story);
    let raf = 0;
    let lastT = performance.now();
    const tick = (now) => {
      const dt = Math.min(100, now - lastT);
      lastT = now;
      let p;
      if (isVideo) {
        const v = videoRef.current;
        const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? Math.min(v.duration, 60) : total / 1000;
        p = v ? v.currentTime / dur : 0;
      } else {
        elapsed.current += dt;
        p = elapsed.current / total;
      }
      const fill = fillRefs.current[s];
      if (fill) fill.style.transform = `scaleX(${Math.min(1, Math.max(0, p))})`;
      if (p >= 1) {
        nextRef.current();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, story, s]);

  // Video follows the pause state and the sound choice.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || story?.kind !== "video") return;
    v.muted = !sound;
    if (playing) {
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          if (!v.muted) {
            v.muted = true;
            setSound(false);
            v.play().catch(() => {});
          }
        });
      }
    } else {
      v.pause();
    }
  }, [playing, sound, story, ready]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return undefined;
    const onEnd = () => nextRef.current();
    v.addEventListener("ended", onEnd);
    return () => v.removeEventListener("ended", onEnd);
  }, [sid, ready]);

  // ---- actions ------------------------------------------------------------------------------
  const ownerName = nameOf(group?.user);
  const nameVars = useMemo(() => ({ name: ownerName, nameDat: locale === "tr" ? trDative(ownerName) : ownerName, nameGen: locale === "tr" ? trGenitive(ownerName) : ownerName }), [ownerName, locale]);

  const errText = useCallback((err) => {
    const code = String(err?.code || "").toLowerCase();
    if (code === "replies_off") return t("stov.repliesOff", nameVars);
    if (code === "not_found" || err?.status === 404) return t("stov.gone");
    if (code === "rate_limited" || err?.status === 429) return t("stov.err.rateLimited");
    return t("stov.sendFailed");
  }, [t, nameVars]);

  const sentTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(sentTimer.current), []);
  const flashSent = useCallback((kind) => {
    setSent(kind);
    window.clearTimeout(sentTimer.current);
    sentTimer.current = window.setTimeout(() => setSent(null), 2600);
  }, []);

  const react = useCallback(async (key) => {
    if (!story || own) return;
    const id = sid;
    const before = reacted[id] ?? story.reaction ?? null;
    setReacted((m) => ({ ...m, [id]: key }));
    fieldRef.current?.blur();
    hapticImpactLight();
    try {
      await sendReaction(id, key);
      flashSent("react");
    } catch (err) {
      setReacted((m) => ({ ...m, [id]: before }));
      showToast(errText(err), "error");
    }
  }, [story, own, sid, reacted, flashSent, errText]);

  const submitReply = useCallback(async () => {
    const text = reply.trim();
    if (!text || !story || own) return;
    setBusy(true);
    try {
      await sendReply(sid, text.slice(0, 1000));
      setReply("");
      fieldRef.current?.blur();
      setTyping(false);
      flashSent("reply");
    } catch (err) {
      showToast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }, [reply, story, own, sid, flashSent, errText]);

  const doDelete = useCallback(async () => {
    if (!story) return;
    setMenu(false);
    setBusy(true);
    const ok = await confirmAction({
      title: t("stov.confirmDelete.title"),
      message: t("stov.confirmDelete.body"),
      confirmLabel: t("stov.confirmDelete.ok"),
      cancelLabel: t("stov.confirmDelete.cancel"),
      danger: true,
    });
    if (!ok) {
      setBusy(false);
      return;
    }
    try {
      await removeStory(sid);
      setGone((set) => new Set(set).add(sid));
      showToast(t("stov.deleted"), "success");
      forgetStory(sid, meId);
    } catch {
      showToast(t("stov.deleteFailed"), "error");
    } finally {
      setBusy(false);
    }
  }, [story, sid, t, meId]);

  const doSave = useCallback(async () => {
    setMenu(false);
    if (!story?.mediaUrl) return;
    try {
      const res = await fetch(story.mediaUrl);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const ext = story.kind === "video" ? (blob.type.includes("webm") ? "webm" : "mp4") : blob.type.includes("png") ? "png" : blob.type.includes("jpeg") ? "jpg" : "webp";
      downloadBlob(blob, `descall-story-${sid.slice(0, 8)}.${ext}`);
      showToast(t("stov.saved"), "success");
    } catch {
      showToast(t("stov.saveFailed"), "error");
    }
  }, [story, sid, t]);

  const doMute = useCallback(async () => {
    setMenu(false);
    const uid = idOf(group?.user?.id);
    if (!uid) return;
    let out;
    try {
      out = await muteFriend(group.user);
    } catch {
      showToast(t("stov.muteFailed"), "error");
      return;
    }
    const r = jumpPerson(groups, { g, s }, 1);
    setGone((set) => new Set(set).add(`u:${uid}`));
    if (r.end) finish();
    else goTo(r);
    if (out?.toast) {
      showToast(t("stov.muted", nameVars), "success", {
        subtitle: t("stov.mutedSub"),
        actionLabel: t("stov.undo"),
        action: "undo",
        onOpen: () => {
          unmuteFriend(uid).catch(() => showToast(t("stov.muteFailed"), "error"));
        },
      });
    }
  }, [group, groups, g, s, finish, goTo, t, nameVars]);

  const openProfile = useCallback(() => {
    setMenu(false);
    const user = group?.user;
    onClose();
    if (user) window.setTimeout(() => window.dispatchEvent(new CustomEvent("descall:open-profile", { detail: { user } })), 0);
  }, [group, onClose]);

  const openDm = useCallback((user) => {
    if (!user) return;
    onClose();
    onNavigate?.(directPath(user));
  }, [onClose, onNavigate]);

  const askAbout = useCallback((text) => {
    setReply(text);
    window.setTimeout(() => fieldRef.current?.focus(), 0);
  }, []);

  // ---- keyboard -------------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e) => {
      if (report || e.defaultPrevented) return;
      const inField = e.target === fieldRef.current;
      // A sticker's own field (question answer) keeps its keys; Escape only leaves the field.
      if (e.target?.closest?.(".ste-ov") && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.target.blur();
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (inField) fieldRef.current.blur();
        else if (menu) setMenu(false);
        else if (sheet) setSheet(false);
        else onClose();
        return;
      }
      if (inField || e.target?.closest?.(".stv-vs") || e.altKey || e.ctrlKey || e.metaKey) return;
      if (ended) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (e.shiftKey) person(1);
        else next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (e.shiftKey) person(-1);
        else prev();
      } else if (e.key === " " || e.key === "Spacebar") {
        if (e.target?.tagName === "BUTTON") return;
        e.preventDefault();
        setUserPaused((v) => !v);
      } else if ((e.key === "m" || e.key === "M") && story?.kind === "video") {
        e.preventDefault();
        sessionSound = !sound;
        setSound(!sound);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [report, menu, sheet, ended, onClose, next, prev, person, story, sound]);

  // ---- pointer on the story ---------------------------------------------------------------------
  const press = useRef(null);
  const holdTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);
  const onDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (typing) {
      fieldRef.current?.blur();
      return;
    }
    press.current = { x: e.clientX, y: e.clientY, t: performance.now(), touch: e.pointerType !== "mouse", w: e.currentTarget.getBoundingClientRect() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      // Hold pauses the story: a light tap says it is held.
      hapticImpactLight();
      setHold(true);
    }, HOLD_MS);
  };
  const onMove = (e) => {
    const p = press.current;
    if (!p || !p.touch) return;
    const dy = e.clientY - p.y;
    const dx = e.clientX - p.x;
    if (dy > 12 && Math.abs(dy) > Math.abs(dx)) {
      window.clearTimeout(holdTimer.current);
      const target = lay.phone ? rootRef.current?.querySelector(".stv-base") : cardRef.current;
      if (target) {
        target.style.transition = "none";
        target.style.transform = `translateY(${dy}px) scale(${Math.max(0.85, 1 - dy / 1600)})`;
        target.style.opacity = String(Math.max(0.4, 1 - dy / 600));
      }
    }
  };
  const resetDrag = () => {
    const target = lay.phone ? rootRef.current?.querySelector(".stv-base") : cardRef.current;
    if (target && target.style.transform) {
      target.style.transition = "transform 200ms ease, opacity 200ms ease";
      target.style.transform = "";
      target.style.opacity = "";
    }
  };
  const onUp = (e) => {
    window.clearTimeout(holdTimer.current);
    const p = press.current;
    press.current = null;
    setHold(false);
    if (!p) return;
    const gest = gestureOf({ dx: e.clientX - p.x, dy: e.clientY - p.y, ms: performance.now() - p.t, touch: p.touch });
    if (gest === "close") {
      hapticImpactLight();
      onClose();
      return;
    }
    resetDrag();
    if (gest === "sheet") {
      if (own) setSheet(true);
      else fieldRef.current?.focus();
    } else if (gest === "person-next") {
      hapticSelection();
      person(1);
    } else if (gest === "person-prev") {
      hapticSelection();
      person(-1);
    } else if (gest === "tap") {
      if (menu) {
        setMenu(false);
        return;
      }
      if (sheet) {
        setSheet(false);
        return;
      }
      hapticSelection();
      if (tapZone(e.clientX - p.w.left, p.w.width) === "prev") prev();
      else next();
    }
  };
  const onCancel = () => {
    window.clearTimeout(holdTimer.current);
    press.current = null;
    setHold(false);
    resetDrag();
  };

  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current, allowTextFocus: false, textFallback: false });

  // ---- render -------------------------------------------------------------------------------
  const phone = lay.phone;
  const stageVars = { "--cw": `${lay.cw}px`, "--ch": `${lay.ch}px` };
  const myReaction = story ? (reacted[sid] !== undefined ? reacted[sid] : story.reaction) : null;
  const vdata = viewers[sid];
  const vcount = Number(story?.viewCount ?? (vdata && vdata !== "error" ? vdata.count : 0)) || 0;
  const faces = vdata && vdata !== "error" ? faceRow(vdata.viewers || [], 3) : [];

  const closeBtn = (
    <button type="button" className="stv-x" onClick={onClose} aria-label={t("stov.close")}>
      <IcX size={26} weight="bold" />
    </button>
  );

  if (missing) {
    return (
      <OverlayPortal>
        <div ref={rootRef} tabIndex={-1} className="stv-root stv-scrim stv-view" role="dialog" aria-modal="true" aria-label={t("stov.title")}>
          <div className="stv-base">
            {closeBtn}
            <div className="stv-end">
              <p>{t("stov.gone")}</p>
              <div className="stv-end-btns"><button type="button" className="stv-btn ghost" onClick={onClose}>{t("stov.close")}</button></div>
            </div>
          </div>
        </div>
      </OverlayPortal>
    );
  }

  const header = story ? (
    <div className="stv-top">
      <div className={`stv-prog${isCloseStory(story) ? " clf-prog" : ""}`} aria-hidden="true">
        {group.stories.map((x, i) => (
          <span key={x.id} className={i < s ? "done" : ""}>
            <i ref={(el) => { fillRefs.current[i] = el; }} />
          </span>
        ))}
      </div>
      <div className="stv-who">
        <span className="stv-who-av"><Avatar user={group.user} name={ownerName} size={30} frame={false} animate="never" /></span>
        <span className="stv-who-n">{own ? t("stov.you") : ownerName}</span>
        <span className="stv-who-t">{ageText(t, story.createdAt)}</span>
        {isCloseStory(story) ? <ClosePill size={11} className="clf-pill-viewer" /> : null}
        <span className="stv-tools">
          <button type="button" className="stv-tool" onClick={() => setUserPaused((v) => !v)} aria-label={userPaused ? t("stov.play") : t("stov.pause")} aria-pressed={userPaused}>
            {userPaused ? <IcPlay size={22} weight="fill" /> : <IcPause size={22} weight="fill" />}
          </button>
          {story.kind === "video" ? (
            <button
              type="button"
              className="stv-tool"
              onClick={() => {
                sessionSound = !sound;
                setSound(!sound);
              }}
              aria-label={sound ? t("stov.mute") : t("stov.unmute")}
              aria-pressed={!sound}
            >
              {sound ? <IcSpeaker size={22} weight="fill" /> : <IcSpeakerOff size={22} weight="fill" />}
            </button>
          ) : null}
          <button type="button" className="stv-tool" onClick={() => setMenu((v) => !v)} aria-label={t("stov.more")} aria-haspopup="menu" aria-expanded={menu}>
            <IcDots size={24} weight="bold" />
          </button>
          {phone ? (
            <button type="button" className="stv-tool" onClick={onClose} aria-label={t("stov.close")}>
              <IcX size={24} weight="bold" />
            </button>
          ) : null}
        </span>
      </div>
    </div>
  ) : null;

  // Another story while watching your own: the composer opens over a closed viewer.
  const addStory = () => {
    setMenu(false);
    onClose();
    onCompose?.();
  };

  const bottom = story ? (
    own ? (
      <div className="stv-bot">
        <button type="button" className="stv-own" onClick={() => setSheet(true)} aria-label={`${t("stov.viewers")}, ${t("stov.viewersCount", { n: vcount })}`}>
          {faces.length ? (
            <span className="stv-faces">
              {faces.map((u) => <Avatar key={u.id} user={u} name={nameOf(u)} size={26} frame={false} animate="never" />)}
            </span>
          ) : null}
          <span className="stv-own-t">
            <b>{t("stov.viewers")}</b>
            <span>{vcount ? t("stov.viewersCount", { n: vcount }) : t("stov.noViewers")}</span>
          </span>
        </button>
        <button type="button" className="stv-ibtn" onClick={addStory} aria-label={t("stov.menu.add")} title={t("stov.menu.add")} data-testid="stv-own-add">
          <IcPlus size={25} weight="bold" />
        </button>
        <button type="button" className="stv-ibtn" onClick={doDelete} aria-label={t("stov.delete")}>
          <IcTrash size={24} />
        </button>
        <button type="button" className="stv-ibtn" onClick={() => setMenu((v) => !v)} aria-label={t("stov.more")}>
          <IcDotsV size={24} weight="bold" />
        </button>
      </div>
    ) : (
      <form
        className="stv-bot"
        onSubmit={(e) => {
          e.preventDefault();
          submitReply();
        }}
      >
        <input
          ref={fieldRef}
          className="stv-field"
          value={reply}
          maxLength={1000}
          onChange={(e) => setReply(e.target.value)}
          onFocus={() => setTyping(true)}
          onBlur={() => window.setTimeout(() => setTyping(document.activeElement === fieldRef.current), 120)}
          placeholder={t("stov.reply")}
          aria-label={t("stov.replyLabel", nameVars)}
          enterKeyHint="send"
          autoComplete="off"
        />
        {reply.trim() ? null : (
          <button
            type="button"
            className={`stv-ibtn${myReaction === "heart" ? " is-on" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => react("heart")}
            aria-label={t("stov.like")}
            aria-pressed={myReaction === "heart"}
          >
            <IcHeart size={27} weight={myReaction === "heart" ? "fill" : "regular"} />
          </button>
        )}
        <button type="submit" className="stv-ibtn" disabled={!reply.trim() || busy} aria-label={t("stov.send")} onMouseDown={(e) => e.preventDefault()}>
          <IcSend size={26} />
        </button>
      </form>
    )
  ) : null;

  const menuItems = own
    ? [
        { k: "add", Ic: IcPlus, on: addStory },
        ...(story?.kind === "photo" || story?.kind === "video" ? [{ k: "save", Ic: IcDownload, on: doSave }] : []),
        { k: "settings", Ic: IcGear, on: () => { setMenu(false); onClose(); onNavigate?.("/settings/privacy"); } },
        { k: "delete", Ic: IcTrash, on: doDelete, red: true },
      ]
    : [
        { k: "profile", Ic: IcUser, on: openProfile },
        { k: "mute", Ic: IcEyeOff, on: doMute },
        { k: "report", Ic: IcFlag, on: () => { setMenu(false); setReport(true); }, red: true },
      ];

  const menuEl = menu ? (
    phone ? (
      <>
        <div className="stv-pdim" onClick={() => setMenu(false)} aria-hidden="true" />
        <div className="stv-psheet-acts stv-glass" role="menu">
          {menuItems.map(({ k, Ic, on, red }) => (
            <button key={k} type="button" role="menuitem" className={`stv-act${red ? " red" : ""}`} onClick={on}>
              <span>{t(`stov.menu.${k}`)}</span>
              <Ic size={20} />
            </button>
          ))}
        </div>
        <button type="button" className="stv-pcancel stv-glass" onClick={() => setMenu(false)}>{t("stov.menu.cancel")}</button>
      </>
    ) : (
      <div className="stv-acts stv-glass" role="menu" style={{ top: 58, right: 10 }} onPointerDown={(e) => e.stopPropagation()}>
        {menuItems.map(({ k, Ic, on, red }) => (
          <button key={k} type="button" role="menuitem" className={`stv-act${red ? " red" : ""}`} onClick={on}>
            <span>{t(`stov.menu.${k}`)}</span>
            <Ic size={20} />
          </button>
        ))}
      </div>
    )
  ) : null;

  const quick = typing && !own && story ? (
    <div
      className="stv-qr"
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => {
        if (e.target === e.currentTarget) fieldRef.current?.blur();
      }}
    >
      <div className="stv-qr-t">{t("stov.quick")}</div>
      <div className="stv-qr-g">
        {REACTIONS.map((r) => {
          const Ic = REACTION_ICONS[r.key];
          return (
            <button key={r.key} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => react(r.key)} aria-label={t(`stov.reaction.${r.key}`)} aria-pressed={myReaction === r.key}>
              <Ic size={44} weight="fill" color={r.color} />
            </button>
          );
        })}
      </div>
    </div>
  ) : null;

  const sentEl = sent ? (
    <div className="stv-sent stv-glass" role="status">
      <IcSend size={16} weight="fill" />
      <div>
        <b>{sent === "react" ? t("stov.reacted", nameVars) : t("stov.sent", nameVars)}</b>
        {sent === "reply" ? <span>{t("stov.sentSub")}</span> : null}
      </div>
    </div>
  ) : null;

  const sheetEl = sheet && own && story ? (
    <StoryViewersSheet
      key={sid}
      phone={phone}
      initialTab={sheet === "stickers" ? "stickers" : "all"}
      data={vdata && vdata !== "error" ? vdata : null}
      error={vdata === "error"}
      onRetry={() => {
        setViewers((m) => ({ ...m, [sid]: undefined }));
        loadViewers(sid);
      }}
      onClose={() => setSheet(false)}
      onMessage={(u) => openDm(u)}
      stickers={interact ? { layers: story.body?.layers || [], results: interact.results, ready: interact.ready } : null}
    />
  ) : null;

  const content = story ? (
    <>
      <div className="stv-sc">
        <StoryContent
          key={`${sid}:${nonce}`}
          story={story}
          owner={group.user}
          own={own}
          mediaRef={videoRef}
          muted={!sound}
          onReady={() => setReady(true)}
          onError={() => setFailed(true)}
          onAsk={askAbout}
          noLayers
        />
      </div>
      <div
        className="stv-hit"
        role="presentation"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onContextMenu={(e) => e.preventDefault()}
      />
      {Array.isArray(story.body?.layers) && story.body.layers.length ? (
        <div className="ste-ov" data-testid="ste-viewer-layers">
          <StoryLayers layers={story.body.layers} story={story} owner={group.user} interact={interact ? { ...interact } : null} live={playing} enter />
        </div>
      ) : null}
      {story.body?.year && !own ? <YearYou ownerId={group.user.id} me={me} onOpenOwn={onClose} /> : null}
      {!ready && !failed ? <div className="stv-load"><span className="stv-spin" /></div> : null}
      {failed ? (
        <div className="stv-err">
          <span>{t("stov.loadFailed")}</span>
          <button type="button" className="stv-btn sm ghost" onClick={() => setNonce((n) => n + 1)}>{t("stov.retry")}</button>
        </div>
      ) : null}
      {userPaused && !typing && !menu && !sheet ? (
        <div className="stv-paused-mark" aria-hidden="true"><IcPlay size={30} weight="fill" /></div>
      ) : null}
      {header}
      {phone && own ? (
        <button type="button" className="stv-newbtn" onClick={addStory} onPointerDown={(e) => e.stopPropagation()} data-testid="stv-own-new">
          <IcPlus size={16} weight="bold" />
          {t("stoe.newStory")}
        </button>
      ) : null}
      {quick}
      {sentEl}
      {menuEl}
    </>
  ) : null;

  const endEl = ended ? (
    <div className="stv-end" role="status">
      <div className="stv-end-ic"><IcCheck size={34} weight="bold" /></div>
      <h2>{t("stov.end.title")}</h2>
      <p>{t("stov.end.sub")}</p>
      <div className="stv-end-faces">
        {groups.filter((x) => !x.own).slice(0, 3).map((x) => <Ring key={x.user.id} user={x.user} size={46} seen />)}
      </div>
      <div className="stv-end-btns">
        <button type="button" className="stv-btn" onClick={() => { onClose(); onCompose?.(); }}>
          <IcPlus size={18} weight="bold" />
          {t("stov.end.add")}
        </button>
        <button type="button" className="stv-btn ghost" onClick={onClose}>{t("stov.end.back")}</button>
      </div>
    </div>
  ) : null;

  const left = [];
  const right = [];
  if (!phone && !ended && g >= 0) {
    for (let d = 1; d <= lay.nb; d += 1) {
      if (groups[g - d]) left.push(<Neighbour key={`l${d}`} group={groups[g - d]} side="l" depth={d} t={t} onOpen={() => goTo({ g: g - d, s: startIndex(groups[g - d].stories) })} />);
      if (groups[g + d]) right.push(<Neighbour key={`r${d}`} group={groups[g + d]} side="r" depth={d} t={t} onOpen={() => goTo({ g: g + d, s: startIndex(groups[g + d].stories) })} />);
    }
  }

  return (
    <OverlayPortal>
      <div
        ref={rootRef}
        tabIndex={-1}
        className={`stv-root stv-scrim stv-view${phone ? " is-phone" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={story ? t("stov.story", { name: own ? t("stov.you") : ownerName, n: s + 1, total: group.stories.length }) : t("stov.title")}
        data-story-id={sid || undefined}
        data-playing={playing ? "1" : "0"}
      >
        <div className="stv-base">
          {!phone ? (
            <>
              <div className="stv-bg" aria-hidden="true"><StoryBackdrop story={story} /></div>
              <div className="stv-dim" aria-hidden="true" />
              <div className="stv-brand"><StoryMark size={22} /><span>{t("stov.title")}</span></div>
              {closeBtn}
            </>
          ) : null}
          {phone ? (
            <>
              {ended ? endEl : (
                <>
                  <div ref={cardRef} className={`stv-card${enter ? " is-enter" : ""}`}>{content}</div>
                  <div className="stv-band">{bottom}</div>
                  {sheetEl}
                </>
              )}
              {ended ? closeBtn : null}
            </>
          ) : (
            <div className="stv-stage" style={stageVars}>
              {ended ? endEl : (
                <>
                  {left}
                  {right}
                  {lay.arrows && g >= 0 ? (
                    <>
                      <button type="button" className="stv-arrow l" onClick={prev} aria-label={t("stov.prev")}><IcLeft size={18} weight="bold" /></button>
                      <button type="button" className="stv-arrow r" onClick={next} aria-label={t("stov.next")}><IcRight size={18} weight="bold" /></button>
                    </>
                  ) : null}
                  <div ref={cardRef} className={`stv-card${enter ? " is-enter" : ""}`}>
                    {content}
                    {bottom}
                  </div>
                  {sheetEl}
                </>
              )}
            </div>
          )}
        </div>
        {report && group ? (
          <ReportUserModal
            open
            onClose={() => setReport(false)}
            targetId={group.user.id}
            targetUsername={group.user.username}
            targetDisplayName={ownerName}
            targetUser={group.user}
            contextType="other"
            contextId={sid}
          />
        ) : null}
      </div>
    </OverlayPortal>
  );
}

export { isPhoneLayout, viewerLayout };
