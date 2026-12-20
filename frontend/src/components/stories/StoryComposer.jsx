/**
 * Story composer, owner pick draft A "Sağ ray" (docs/design/story-editor/, BUILD_SPEC_A.md).
 *
 * Desktop: "Yeni hikâye" + undo / redo top left, the 9:16 canvas, the right rail (Yazı, Çıkartma,
 * Çizim, Filtre, Kırp, Önizle, Kaydet; Filtre / Kırp / Kaydet need a photo or video), the
 * selected tool's card on the right (Hızlı başla on an empty start), the size slider left of the
 * canvas for a selected text, the mode strip (FOTOĞRAF / VİDEO · YAZI · KART) and
 * "Sadece arkadaşların görür · 24 saat" + Paylaş. Drop a file anywhere, or paste one (Ctrl V).
 * Keys: Ctrl Z / Ctrl Shift Z, Del, Ctrl D, arrows (Shift = 5 %), [ ] turn 15°, + - size.
 *
 * Phone: the camera first (opened by a tap, never by itself) with Yazı / Kart / Zamanlayıcı /
 * Flaş, gallery, shutter (hold = video) and flip; then the story with the overlay rail and the
 * Instagram modes: full-screen text (dimmed, size slider left, fonts above the keyboard, align /
 * colour wheel / A on top, Bitti), the sticker sheet, drawing, filter and crop.
 *
 * Layers (text, stickers, one drawing; at most 20) and the photo / video edits live in one undo
 * history (editor/useEditorDoc.js) and go to the server as body.layers / body.media
 * (lib/stories/composerModel.js buildMeta). Paylaş hands the story to lib/stories/upload.js and
 * closes at once; a failed upload can be retried. Closing with an unsent draft asks first.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import useModalFocus from "../../hooks/useModalFocus";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { showToast } from "../../lib/toastBus.js";
import { downloadBlob } from "../../lib/storyShareOut.js";
import { useDmStreaks, refreshDmStreaks } from "../../lib/dmStreakStore.js";
import { tierFor as streakTierIndex } from "../../lib/dmStreakModel.js";
import { loadUserBadges, holdersOf } from "../../lib/specialBadges.js";
import { useBadgeCopy } from "../badges/SpecialBadge.jsx";
import { buildMeta, checkVideoDuration, classifyFile, isDirty } from "../../lib/stories/composerModel.js";
import { useNowActivity } from "../../lib/stories/nowActivity.js";
import { startStoryUpload, getUpload } from "../../lib/stories/upload.js";
import { TEXT_BGS } from "../../lib/stories/viewerModel.js";
import {
  ALIGNS, MAX_LAYERS, MEDIA_DEFAULT, SIZE_MAX, SIZE_MIN, TEXT_BACKS, bringForward, canAdd, clamp, duplicate as dupLayer,
  newSticker, newText, normHex, nudge, removeLayer, updateLayer,
} from "../../lib/stories/layers.js";
import { StreakStory, BadgeStory, NowStory, TextStory } from "./StoryCards.jsx";
import { CloseAudienceSheet, CloseAudienceStep, CloseShareBar } from "../closeFriends/CloseAudience.jsx";
import { openCloseFriends, readAudienceRaw, useCloseFriends, writeAudience } from "../../lib/closeFriends/store";
import { rememberedAudience, withAudience } from "../../lib/closeFriends/model";
import { StreakList, BadgeGrid, NowList } from "./StoryComposerParts.jsx";
import MediaFrame from "./layers/MediaFrame.jsx";
import { TextArt } from "./layers/StoryLayers.jsx";
import EditorCanvas from "./editor/EditorCanvas.jsx";
import useEditorDoc from "./editor/useEditorDoc.js";
import {
  BRUSH_ICON, CropPanel, DrawPanel, FilterPanel, FilterThumbs, FontChips, Palette, QuickStart, Seg, ShareCheck, Slider,
  StickerEdit, StickerShelf, TextPanel, VSlider,
} from "./editor/EditorPanels.jsx";
import { EdIcon } from "./editor/editorIcons.jsx";
import { useStoryCamera } from "./useStoryCamera.js";
import { composerLayout, isPhoneLayout, titlebarHeight } from "../../lib/stories/layout.js";
import { keyCaps } from "../../lib/shortcuts.js";
import { IcX, IcUsers, IcRight, IcImages, IcCamera, IcFlip, IcGear } from "./storyIcons.jsx";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif,video/mp4,video/quicktime,video/webm,video/x-m4v,.heic,.heif,.mov,.m4v";
const CARD_KINDS = ["streak", "badge", "now"];
const EDITED_ON_SHEET = ["mention", "question", "poll", "slider", "countdown", "voice", "word", "streak", "badge"];
const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();
const isField = (el) => Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
const freshMedia = () => ({ ...MEDIA_DEFAULT, adjust: { ...MEDIA_DEFAULT.adjust }, crop: { ...MEDIA_DEFAULT.crop } });

function videoDurationOf(url) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    let done = false;
    const end = (val) => {
      if (done) return;
      done = true;
      v.removeAttribute("src");
      try {
        v.load();
      } catch {
        /* ignore */
      }
      resolve(val);
    };
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => end(v.duration);
    v.onerror = () => end(NaN);
    setTimeout(() => end(NaN), 8000);
    v.src = url;
  });
}

/** A still of a picked video (filter thumbnails, the blurred background of a fitted video). */
function posterOf(url) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    let done = false;
    const end = (val) => {
      if (done) return;
      done = true;
      resolve(val);
    };
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onloadeddata = () => {
      try {
        v.currentTime = Math.min(0.2, (v.duration || 1) / 2);
      } catch {
        end(null);
      }
    };
    v.onseeked = () => {
      try {
        const c = document.createElement("canvas");
        const s = Math.min(1, 480 / Math.max(v.videoWidth || 1, v.videoHeight || 1));
        c.width = Math.max(1, Math.round((v.videoWidth || 1) * s));
        c.height = Math.max(1, Math.round((v.videoHeight || 1) * s));
        c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
        end(c.toDataURL("image/jpeg", 0.8));
      } catch {
        end(null);
      }
    };
    v.onerror = () => end(null);
    setTimeout(() => end(null), 6000);
    v.src = url;
  });
}

/** Poll / question / slider / countdown / voice words left empty become the sample the person saw. */
function finalizeLayers(layers, t) {
  return (layers || []).map((l) => {
    if (l.type !== "sticker") return l;
    switch (l.kind) {
      case "poll":
        return { ...l, question: l.question || t("stoe.stk.sample.poll"), options: [l.options?.[0] || t("stoe.stk.sample.yes"), l.options?.[1] || t("stoe.stk.sample.no")] };
      case "question":
        return { ...l, prompt: l.prompt || t("stoe.stk.sample.question") };
      case "slider":
        return { ...l, question: l.question || t("stoe.stk.sample.slider") };
      case "countdown":
        return { ...l, title: l.title || t("stoe.stk.sample.countdown") };
      case "voice":
        return { ...l, title: l.title || t("stoe.stk.sample.voiceTitle") };
      default:
        return l;
    }
  });
}

const RAIL = [
  ["text", "TextAa"],
  ["stk", "Sticker"],
  ["draw", "Scribble"],
  ["filter", "MagicWand"],
  ["crop", "Crop"],
  ["preview", "Eye"],
  ["save", "DownloadSimple"],
];
const MEDIA_ONLY = ["filter", "crop", "save"];

export default function StoryComposer({ detail, me, friends = [], onClose, onNavigate }) {
  const { t, locale } = useLocale();
  const copy = useBadgeCopy();
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const textRef = useRef(null);
  const camVideoRef = useRef(null);
  const now = useNowActivity();
  const streaks = useDmStreaks();

  const [phone, setPhone] = useState(isPhoneLayout);
  const [lay, setLay] = useState(() => composerLayout(window.innerWidth, window.innerHeight - titlebarHeight()));
  useEffect(() => {
    const on = () => {
      setPhone(isPhoneLayout());
      setLay(composerLayout(window.innerWidth, window.innerHeight - titlebarHeight()));
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  const startKind = String(detail?.kind || "");
  const initialMode = ["text", "voice"].includes(startKind) ? "text" : CARD_KINDS.includes(startKind) ? startKind : "media";
  const [mode, setMode] = useState(initialMode);
  const [camMode, setCamMode] = useState(startKind === "video" ? "video" : "photo"); // phone
  const [media, setMedia] = useState(null); // { file, kind, url, durationMs, heic, poster }
  const { doc, set, live, commit, undo, redo, canUndo, canRedo } = useEditorDoc({ layers: [], media: freshMedia(), bg: TEXT_BGS[0].key });
  const ed = useMemo(() => ({ live, commit, set }), [live, commit, set]);
  const docRef = useRef(doc);
  docRef.current = doc;
  const [sel, setSel] = useState(null);
  const [tool, setTool] = useState(initialMode === "text" ? "text" : null);
  const [pmode, setPmode] = useState(null); // phone: text | stk | edit | draw | crop | filter | more
  const [brush, setBrush] = useState({ brush: "pen", color: "#FFFFFF", size: 12 });
  const [picking, setPicking] = useState(null); // { apply(hex) } while the eyedropper waits for a tap
  const [palOpen, setPalOpen] = useState(false); // phone text mode: colours instead of fonts
  const [saveCopy, setSaveCopy] = useState(false);
  const [timer, setTimer] = useState(0); // phone camera: 0 | 3 | 10 s
  const [count, setCount] = useState(0);
  const [streakPeer, setStreakPeer] = useState(detail?.peerId ? String(detail.peerId) : null);
  const [badgeId, setBadgeId] = useState(detail?.badgeId ? String(detail.badgeId) : null);
  const [badges, setBadges] = useState(null);
  const [error, setError] = useState(null);
  const [drop, setDrop] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cropStart = useRef(null);
  // Yakın arkadaşlar (close-friends draft A): "Kimler görsün?" before sharing, once the list is usable.
  const closeFriends = useCloseFriends();
  const audienceOn = closeFriends.ready;
  const [audienceRaw, setAudienceRaw] = useState(readAudienceRaw);
  const shareAudience = rememberedAudience(audienceRaw, closeFriends);
  const [audStep, setAudStep] = useState(false);

  const cam = useStoryCamera({
    onRecorded: (file) => {
      if (file) acceptFile(file);
      else setError("record");
    },
  });

  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current, allowTextFocus: false, textFallback: false });

  // ---- data for the cards and the live stickers ------------------------------------------------
  useEffect(() => {
    refreshDmStreaks().catch?.(() => {});
  }, []);
  useEffect(() => {
    if (!me?.id) return;
    loadUserBadges(me.id, { fresh: true }).then((d) => setBadges(d?.badges || [])).catch(() => setBadges([]));
  }, [me?.id]);

  const friendList = useMemo(() => {
    const out = [];
    const seen = new Set();
    for (const f of friends || []) {
      const u = f?.user || f;
      if (u?.id == null || seen.has(String(u.id))) continue;
      seen.add(String(u.id));
      out.push(u);
    }
    return out;
  }, [friends]);
  const friendById = useMemo(() => new Map(friendList.map((u) => [String(u.id), u])), [friendList]);

  const streakItems = useMemo(() => {
    const out = [];
    for (const [peerId, v] of Object.entries(streaks?.byPeer || {})) {
      const n = Number(v?.count) || 0;
      if (n <= 0 || v?.status === "broken") continue;
      const peer = friendById.get(String(peerId));
      if (!peer) continue;
      out.push({ peerId: String(peerId), count: n, tier: Number.isFinite(Number(v?.tier)) ? Number(v.tier) : streakTierIndex(n), startedOn: v?.startedOn || null, peer });
    }
    return out.sort((a, b) => b.count - a.count);
  }, [streaks, friendById]);

  useEffect(() => {
    if (!streakPeer && streakItems[0]) setStreakPeer(streakItems[0].peerId);
  }, [streakItems, streakPeer]);
  useEffect(() => {
    if (!badgeId && badges?.[0]) setBadgeId(badges[0].id);
  }, [badges, badgeId]);

  // ---- layers ---------------------------------------------------------------------------------------
  const layers = doc.layers;
  const selLayer = layers.find((l) => l.id === sel) || null;
  const selIndex = selLayer ? layers.indexOf(selLayer) : -1;
  const roomFor = (n = 1) => canAdd(layers, n);

  /** Drop the text layers left empty (keep = the one being edited). */
  const pruneEmpty = useCallback((keep = null) => {
    const d = docRef.current;
    const left = d.layers.filter((l) => l.type !== "text" || l.id === keep || String(l.text || "").trim());
    if (left.length === d.layers.length) return;
    live({ ...d, layers: left });
    commit();
  }, [live, commit]);

  const select = useCallback((id) => {
    if (id !== sel) pruneEmpty(id);
    setSel(id);
  }, [sel, pruneEmpty]);

  const patchSel = (patch, key = null) => {
    if (!sel) return;
    set((d) => ({ ...d, layers: updateLayer(d.layers, sel, patch) }), key ? { key: `${sel}:${key}` } : undefined);
  };

  const addText = (over = {}) => {
    if (!canAdd(docRef.current.layers)) {
      setError("full");
      return null;
    }
    pruneEmpty();
    const l = newText(over);
    live((d) => ({ ...d, layers: [...d.layers, l] }));
    commit();
    setSel(l.id);
    setTool("text");
    if (phone) setPmode("text");
    else window.setTimeout(() => textRef.current?.focus(), 40);
    return l.id;
  };

  const addSticker = (kind, extra = {}) => {
    if (!canAdd(docRef.current.layers)) {
      setError("full");
      return;
    }
    let over = { ...extra };
    if (kind === "now") {
      if (!now) return;
      over = { act: now.type, title: now.title, subtitle: now.subtitle };
    } else if (kind === "streak") {
      const it = streakItems.find((x) => x.peerId === streakPeer) || streakItems[0];
      if (!it) return;
      over = { peerId: it.peerId, count: it.count, tier: it.tier, peerName: nameOf(it.peer) };
    } else if (kind === "badge") {
      const b = (badges || []).find((x) => x.id === badgeId) || badges?.[0];
      if (!b) return;
      over = { badgeId: b.id, name: copy.name(b.id) };
    }
    pruneEmpty();
    const l = newSticker(kind, { y: 0.55 + ((docRef.current.layers.length % 4) - 1.5) * 0.04, ...over });
    set((d) => ({ ...d, layers: [...d.layers, l] }));
    setSel(l.id);
    setTool("stk");
    if (phone) setPmode(EDITED_ON_SHEET.includes(kind) ? "edit" : null);
  };

  const deleteSel = () => {
    if (!sel) return;
    set((d) => ({ ...d, layers: removeLayer(d.layers, sel) }));
    setSel(null);
    if (phone) setPmode(null);
  };
  const dupSel = () => {
    if (!sel) return;
    const out = dupLayer(docRef.current.layers, sel);
    if (!out) {
      setError("full");
      return;
    }
    set((d) => ({ ...d, layers: out.layers }));
    setSel(out.id);
  };
  const fwdSel = () => {
    if (!sel) return;
    set((d) => ({ ...d, layers: bringForward(d.layers, sel) }));
  };

  // ---- eyedropper ---------------------------------------------------------------------------------
  const pickColor = useCallback((apply) => {
    if (picking) {
      setPicking(null);
      return;
    }
    if (typeof window !== "undefined" && "EyeDropper" in window) {
      try {
        new window.EyeDropper().open().then((r) => {
          const hex = normHex(r?.sRGBHex);
          if (hex) apply(hex);
        }).catch(() => {});
        return;
      } catch {
        /* fall back to a tap on the story */
      }
    }
    setPicking({ apply });
  }, [picking]);
  const eyeFor = (apply) => ({ on: Boolean(picking), toggle: () => pickColor(apply) });

  // ---- media --------------------------------------------------------------------------------------
  const urlRef = useRef(null);
  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const acceptFile = useCallback(async (file) => {
    setError(null);
    const c = classifyFile(file);
    if (!c.ok) {
      setError(c.error);
      return;
    }
    const url = URL.createObjectURL(file);
    let durationMs = null;
    if (c.kind === "video") {
      const sec = await videoDurationOf(url);
      const d = checkVideoDuration(sec);
      if (!d.ok) {
        URL.revokeObjectURL(url);
        setError(d.error);
        return;
      }
      durationMs = d.ms || null;
    }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = url;
    setMedia({ file, kind: c.kind, url, durationMs, heic: /hei[cf]/i.test(file.type || file.name || ""), poster: null });
    if (c.kind === "video") posterOf(url).then((p) => p && setMedia((m) => (m && m.url === url ? { ...m, poster: p } : m)));
    setMode("media");
    setTool(null);
    setSel(null);
    setPmode(null);
    set((d) => ({ ...d, media: freshMedia() }));
    cam.stop();
  }, [cam, set]);

  const pickFile = () => fileRef.current?.click();

  // Drag and drop (desktop).
  const onDragOver = (e) => {
    if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!drop) setDrop(true);
  };
  const onDragLeave = (e) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDrop(false);
  };
  const onDrop = (e) => {
    e.preventDefault();
    setDrop(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) acceptFile(f);
  };
  // Ctrl V: a picture / video from the clipboard (never while typing into a field).
  useEffect(() => {
    const on = (e) => {
      if (isField(document.activeElement)) return;
      const f = Array.from(e.clipboardData?.files || []).find((x) => /^(image|video)\//.test(x.type || ""));
      if (!f) return;
      e.preventDefault();
      acceptFile(f);
    };
    window.addEventListener("paste", on);
    return () => window.removeEventListener("paste", on);
  }, [acceptFile]);

  // ---- modes --------------------------------------------------------------------------------------
  const addTextRef = useRef(null);
  addTextRef.current = () => addText({ size: 8.4, y: 0.4 });
  const addStickerRef = useRef(null);
  addStickerRef.current = addSticker;

  const chooseMode = (m) => {
    setError(null);
    setPicking(null);
    if (m !== "media") cam.stop();
    setMode(m);
    setSel(null);
    setPmode(null);
    if (m === "text") {
      setTool("text");
      if (!docRef.current.layers.some((l) => l.type === "text" && String(l.text || "").trim())) window.setTimeout(() => addTextRef.current?.(), 0);
    } else setTool(null);
  };

  const quick = (k) => {
    if (k === "text") {
      chooseMode("text");
      return;
    }
    if (k === "voice") {
      cam.stop();
      setMode("text");
      setSel(null);
      set((d) => ({ ...d, bg: "night" }));
      window.setTimeout(() => addStickerRef.current?.("voice"), 0);
      return;
    }
    chooseMode(k);
  };

  // Opened as text / voice from outside: start with the text / the invite ready.
  const openedOnce = useRef(false);
  useEffect(() => {
    if (openedOnce.current) return;
    openedOnce.current = true;
    if (startKind === "voice") quick("voice");
    else if (initialMode === "text") window.setTimeout(() => addTextRef.current?.(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- share --------------------------------------------------------------------------------------
  const draft = {
    mode,
    media,
    layers: finalizeLayers(layers.filter((l) => !(l.type === "sticker" && l.kind === "mention" && !l.userId)), t),
    mediaEdit: doc.media,
    bg: doc.bg,
    streakPeer,
    badgeId,
    now,
  };
  const built = buildMeta(draft);
  const canShare = built.ok;
  const mentionNames = layers.filter((l) => l.kind === "mention" && l.userId && l.name).map((l) => l.name);

  const share = (pick = "all") => {
    // Buttons hand their click event in: only an audience key counts.
    const aud = typeof pick === "string" ? pick : "all";
    if (!built.ok) {
      setError(built.error);
      setAudStep(false);
      return;
    }
    const up = getUpload();
    if (up && (up.status === "uploading" || up.status === "processing")) {
      setError("busy");
      return;
    }
    const ok = startStoryUpload({
      file: mode === "media" ? media.file : null,
      filename: mode === "media" ? media.file.name || `story.${media.kind === "video" ? "mp4" : "jpg"}` : "",
      meta: audienceOn ? withAudience(built.meta, aud) : built.meta,
      mediaKind: mode === "media" ? media.kind : null,
    });
    if (!ok) {
      setError("busy");
      return;
    }
    if (audienceOn) writeAudience(aud);
    if (saveCopy && mode === "media" && media?.file) downloadBlob(media.file, media.file.name || `descall-story.${media.kind === "video" ? "mp4" : "jpg"}`);
    cam.stop();
    onClose();
  };

  // Desktop "Paylaş" and the phone arrow open the audience step; the phone pills share at once.
  const startShare = () => {
    if (!audienceOn) {
      share("all");
      return;
    }
    if (!built.ok) {
      setError(built.error);
      return;
    }
    pruneEmpty();
    setSel(null);
    setAudStep(true);
  };
  const shareCloseFriends = () => {
    if (!closeFriends.count) {
      openCloseFriends({ tab: "suggest" });
      return;
    }
    share("close");
  };
  const pickAudience = (a) => setAudienceRaw(a === "close" ? "close" : "all");
  const backToTool = (k) => {
    setAudStep(false);
    railGo(k);
  };

  const requestClose = useCallback(() => {
    if (isDirty({ mode, media, layers: docRef.current.layers })) setConfirm(true);
    else {
      cam.stop();
      onClose();
    }
  }, [mode, media, cam, onClose]);

  const saveLocal = () => {
    if (!media?.file) return;
    downloadBlob(media.file, media.file.name || `descall-story.${media.kind === "video" ? "mp4" : "jpg"}`);
    showToast(t("stov.c.savedLocal"), "success");
  };

  // ---- keyboard -------------------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (audStep) setAudStep(false);
        else if (confirm) setConfirm(false);
        else if (picking) setPicking(null);
        else if (pmode) {
          if (pmode === "crop" && cropStart.current) set((d) => ({ ...d, media: cropStart.current }));
          setPmode(null);
        } else if (tool === "preview") setTool(null);
        else if (isField(e.target)) e.target.blur();
        else if (sel) {
          pruneEmpty();
          setSel(null);
        } else requestClose();
        return;
      }
      if (confirm || phone) return;
      const mod = e.ctrlKey || e.metaKey;
      const typing = isField(e.target);
      if (mod && (e.key === "z" || e.key === "Z") && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && (e.key === "y" || e.key === "Y") && !typing) {
        e.preventDefault();
        redo();
        return;
      }
      if (typing || !selLayer) return;
      if (mod && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        dupSel();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSel();
        return;
      }
      if (mod || e.altKey) return;
      const st = e.shiftKey ? 0.05 : 0.01;
      const map = {
        ArrowLeft: { dx: -st }, ArrowRight: { dx: st }, ArrowUp: { dy: -st }, ArrowDown: { dy: st },
        "[": { rotate: -15 }, "]": { rotate: 15 }, "{": { rotate: -15 }, "}": { rotate: 15 }, "+": { scale: 0.1 }, "=": { scale: 0.1 }, "-": { scale: -0.1 },
      };
      const step = map[e.key];
      if (!step) return;
      e.preventDefault();
      set((d) => ({ ...d, layers: d.layers.map((l) => (l.id === sel ? nudge(l, step) : l)) }), { key: `${sel}:nudge` });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!error) return undefined;
    const id = setTimeout(() => setError(null), 5200);
    return () => clearTimeout(id);
  }, [error]);

  // Live preview on the camera video element.
  useEffect(() => {
    const v = camVideoRef.current;
    if (v && cam.stream && v.srcObject !== cam.stream) {
      v.srcObject = cam.stream;
      v.play?.().catch(() => {});
    }
  }, [cam.stream, mode, media]);

  // ---- camera (phone shutter: tap = photo, hold = video; Zamanlayıcı counts down first) ------------------
  const hold = useRef({ timer: 0, recording: false, swallow: false });
  const takePhoto = async () => {
    const f = await cam.takePhoto(camVideoRef.current);
    if (f) acceptFile(f);
  };
  const withTimer = (fn) => {
    if (!timer) {
      fn();
      return;
    }
    let n = timer;
    setCount(n);
    const id = window.setInterval(() => {
      n -= 1;
      setCount(n);
      if (n <= 0) {
        window.clearInterval(id);
        fn();
      }
    }, 1000);
  };
  const shutter = async () => {
    if (cam.status !== "live") {
      cam.start();
      return;
    }
    if (camMode === "video" || (!phone && cam.recording)) {
      if (cam.recording) cam.stopRec();
      else withTimer(async () => {
        if (!(await cam.startRec())) setError("record");
      });
      return;
    }
    withTimer(takePhoto);
  };
  const shutterDown = () => {
    if (cam.status !== "live" || camMode === "video" || timer) return;
    window.clearTimeout(hold.current.timer);
    hold.current.timer = window.setTimeout(async () => {
      hold.current.recording = true;
      if (!(await cam.startRec())) {
        hold.current.recording = false;
        setError("record");
      }
    }, 380);
  };
  const shutterUp = () => {
    window.clearTimeout(hold.current.timer);
    if (hold.current.recording) {
      hold.current.recording = false;
      hold.current.swallow = true; // the click after a hold is not a photo
      cam.stopRec();
    }
  };

  // ---- canvas base ------------------------------------------------------------------------------------
  const streakSel = streakItems.find((x) => x.peerId === streakPeer) || null;
  const badgeSel = (badges || []).find((b) => b.id === badgeId) || null;
  const storyCtx = useMemo(() => ({ createdAt: new Date().toISOString() }), []);
  const owner = useMemo(() => ({ id: me?.id, username: me?.username, displayName: me?.displayName || me?.display_name, avatarUrl: me?.avatarUrl || me?.avatar_url }), [me]);
  const editable = Boolean((mode === "media" && media) || mode === "text" || CARD_KINDS.includes(mode));

  let base = null;
  let camView = null;
  if (mode === "media") {
    if (media) {
      base = (
        <div className="stv-c">
          {media.heic ? (
            <div className="stv-pick"><IcImages size={40} /><b>{media.file.name}</b></div>
          ) : (
            <MediaFrame
              kind={media.kind}
              src={media.url}
              poster={media.poster || undefined}
              edit={doc.media}
              autoPlay
              loop
              muted
              onError={() => setMedia((m) => (m && m.kind === "photo" ? { ...m, heic: true } : m))}
            />
          )}
        </div>
      );
    } else if (cam.status !== "idle") {
      camView = (
        <div className="stv-cam">
          {cam.status === "live" || cam.status === "starting" ? <video ref={camVideoRef} className={cam.facing === "user" ? "mirror" : ""} autoPlay muted playsInline /> : null}
          {cam.status === "starting" ? <div className="stv-cam-note"><span className="stv-spin" /><span>{t("stov.c.cam.starting")}</span></div> : null}
          {["denied", "none", "error"].includes(cam.status) ? (
            <div className="stv-cam-note">
              <IcCamera size={36} />
              <span>{t(`stov.c.cam.${cam.status}`)}</span>
              <div className="stv-crow">
                <button type="button" className="stv-cbtn pri" onClick={() => cam.start()}>{t("stov.retry")}</button>
                <button type="button" className="stv-cbtn" onClick={pickFile}>{t("stov.c.cam.useFile")}</button>
              </div>
            </div>
          ) : null}
          {cam.recording ? <div className="stv-rectime"><i />{`${Math.floor(cam.recMs / 60000)}:${String(Math.floor(cam.recMs / 1000) % 60).padStart(2, "0")} / 1:00`}</div> : null}
          {count > 0 ? <div className="ste-count" aria-live="polite">{count}</div> : null}
          {!phone && cam.status === "live" ? (
            <div className="stv-cam-bar">
              <button type="button" className="stv-round" onClick={() => cam.stop()} aria-label={t("stov.close")}><IcX size={20} weight="bold" /></button>
              {cam.recording ? null : <button type="button" className="stv-shutter" onClick={shutter} aria-label={t("stov.c.cam.shutter")} data-testid="stv-shutter"><i /></button>}
              <button
                type="button"
                className={`stv-shutter video${cam.recording ? " rec" : ""}`}
                style={{ width: 52, height: 52, borderWidth: 4 }}
                onClick={async () => {
                  if (cam.recording) cam.stopRec();
                  else if (!(await cam.startRec())) setError("record");
                }}
                aria-label={cam.recording ? t("stov.c.cam.stop") : t("stov.c.cam.record")}
                data-testid="stv-record"
              >
                <i style={{ width: 38, height: 38 }} />
              </button>
              <button type="button" className="stv-round" onClick={() => cam.flip()} aria-label={t("stov.c.cam.flip")}><IcFlip size={20} weight="bold" /></button>
            </div>
          ) : null}
        </div>
      );
    } else if (!phone) {
      camView = (
        <div className={`stv-pick ste-drop${drop ? " hot" : ""}`}>
          <span className="stv-pick-ic"><EdIcon name={drop ? "DownloadSimple" : "CloudArrowUp"} size={30} /></span>
          <b>{drop ? t("stoe.start.dropHot") : t("stoe.start.drop")}</b>
          {drop ? null : (
            <>
              <p>{t("stoe.start.or")}</p>
              <div className="stv-crow">
                <button type="button" className="stv-cbtn pri" onClick={pickFile} data-testid="stv-pick-file"><EdIcon name="Images" size={15} />{t("stoe.start.file")}</button>
                <button type="button" className="stv-cbtn" onClick={() => cam.start()}><IcCamera size={15} />{t("stoe.start.camera")}</button>
              </div>
            </>
          )}
          <p className="ste-drop-sub">
            {t("stov.c.panel.mediaNote")}
            <br />
            {t("stoe.start.paste")} {keyCaps({ mod: true, key: "v" }).map((k) => <span key={k} className="ste-kb">{k}</span>)}
          </p>
        </div>
      );
    } else {
      camView = (
        <div className="stv-cam">
          <div className="stv-cam-note">
            <IcCamera size={40} />
            <button type="button" className="stv-cbtn pri" onClick={() => cam.start()}>{t("stov.c.pick.camera")}</button>
          </div>
        </div>
      );
    }
  } else if (mode === "text") {
    base = <TextStory body={{ bg: doc.bg, layers: [{}] }} t={t} />;
  } else if (mode === "streak") {
    base = streakSel
      ? <StreakStory body={{ peerId: streakSel.peerId, count: streakSel.count, tier: streakSel.tier, startedOn: streakSel.startedOn, peer: streakSel.peer }} owner={me} t={t} locale={locale} />
      : <div className="stv-c stv-c-card stv-c-streak"><p className="stv-csub" style={{ padding: "0 4cqw" }}>{t("stov.c.streakPick.empty")}</p></div>;
  } else if (mode === "badge") {
    base = badgeSel
      ? <BadgeStory body={{ badgeId: badgeSel.id, serial: badgeSel.serial, holders: holdersOf(badgeSel.id), grantedAt: badgeSel.grantedAt }} story={{ createdAt: storyCtx.createdAt }} t={t} locale={locale} />
      : <div className="stv-c stv-c-card stv-c-badge"><p className="stv-csub">{badges ? t("stov.c.badgePick.empty") : ""}</p></div>;
  } else if (mode === "now") {
    base = now
      ? <NowStory body={now} story={{ createdAt: storyCtx.createdAt }} t={t} locale={locale} own />
      : <div className="stv-c stv-c-card stv-c-now"><div className="stv-now-bg" /><p className="stv-csub" style={{ padding: "0 4cqw" }}>{t("stov.c.nowPick.empty")}</p></div>;
  }

  const onEmptyTap = () => {
    pruneEmpty();
    setSel(null);
    if (phone && editable && !pmode && tool !== "preview") addText();
  };
  const onEditLayer = (id) => {
    const l = docRef.current.layers.find((x) => x.id === id);
    if (!l) return;
    setSel(id);
    if (l.type === "text") {
      setTool("text");
      if (phone) setPmode("text");
      else window.setTimeout(() => textRef.current?.focus(), 30);
    } else if (l.type === "sticker") {
      setTool("stk");
      if (phone && EDITED_ON_SHEET.includes(l.kind)) setPmode("edit");
    }
  };

  const canvasTool = tool === "preview" || audStep ? "preview" : phone ? (pmode === "draw" ? "draw" : pmode === "crop" ? "crop" : null) : tool;
  const canvas = editable ? (
    <EditorCanvas
      doc={doc}
      ed={ed}
      sel={sel}
      setSel={select}
      tool={canvasTool}
      phone={phone}
      canvasRef={canvasRef}
      base={base}
      story={storyCtx}
      owner={owner}
      brush={brush}
      picking={Boolean(picking)}
      hidden={phone && pmode === "text" ? sel : null}
      onPick={(hex) => {
        if (hex) picking?.apply(hex);
        setPicking(null);
      }}
      onEditText={onEditLayer}
      onEmptyTap={onEmptyTap}
      onFull={(why) => setError(why === "draw" ? "drawFull" : "full")}
      t={t}
    />
  ) : camView;

  // ---- tool panels ----------------------------------------------------------------------------------
  const mediaThumb = media && !media.heic ? (media.kind === "photo" ? <img src={media.url} alt="" draggable={false} /> : media.poster ? <img src={media.poster} alt="" draggable={false} /> : null) : null;
  const setMediaLive = (patch) => live((d) => ({ ...d, media: { ...d.media, ...patch } }));
  const setMediaStep = (patch) => set((d) => ({ ...d, media: { ...d.media, ...patch } }));
  const drawLayer = layers.find((l) => l.type === "draw") || null;
  const clearDrawing = () => drawLayer && set((d) => ({ ...d, layers: removeLayer(d.layers, drawLayer.id) }));
  const avail = { now: Boolean(now), streak: streakItems.length > 0, badge: Boolean(badges && badges.length) };

  const textPanel = (
    <TextPanel
      layer={selLayer?.type === "text" ? selLayer : null}
      index={selIndex}
      count={layers.length}
      onText={(v) => patchSel({ text: v }, "text")}
      onPatch={(p) => patchSel(p)}
      onAdd={() => addText()}
      onDup={dupSel}
      onFwd={fwdSel}
      onDel={deleteSel}
      canAdd={roomFor()}
      eye={eyeFor((hex) => patchSel({ color: hex }))}
      mode={mode}
      bg={doc.bg}
      setBg={(bg) => set((d) => ({ ...d, bg }))}
      inputRef={textRef}
      t={t}
    />
  );
  const stickerEdit = selLayer?.type === "sticker" ? (
    <StickerEdit
      layer={selLayer}
      onPatch={(p) => patchSel(p)}
      onText={(p, k) => patchSel(p, k || Object.keys(p)[0])}
      friends={friendList}
      streakItems={streakItems}
      badges={badges}
      onDup={dupSel}
      onFwd={fwdSel}
      onDel={deleteSel}
      canAdd={roomFor()}
      t={t}
    />
  ) : null;
  const cardSeg = CARD_KINDS.includes(mode) ? (
    <Seg items={CARD_KINDS.map((k) => ({ key: k, label: t(`stov.c.mode.${k === "now" ? "now" : `${k}Short`}`) }))} value={mode} onPick={(k) => chooseMode(k)} label={t("stoe.mode.card")} testid="ste-card-kind" />
  ) : null;
  const cardPanel = mode === "streak" ? (
    <>
      <div className="stv-opt-h">{t("stov.c.panel.streak")}</div>
      <StreakList items={streakItems} value={streakPeer} onPick={setStreakPeer} t={t} />
      {streakItems.length ? <p className="stv-chint">{t("stov.c.streakPick.note")}</p> : null}
    </>
  ) : mode === "badge" ? (
    <>
      <div className="stv-opt-h">{t("stov.c.panel.badge")}</div>
      {badges ? <BadgeGrid items={badges} value={badgeId} onPick={setBadgeId} copy={copy} t={t} /> : <span className="stv-spin" style={{ display: "inline-block" }} />}
    </>
  ) : mode === "now" ? (
    <>
      <div className="stv-opt-h">{t("stov.c.panel.now")}</div>
      <NowList now={now} t={t} />
    </>
  ) : null;

  let panel = null;
  if (tool === "preview") {
    panel = (
      <ShareCheck
        mentions={mentionNames}
        onShare={startShare}
        onBack={() => setTool(null)}
        canShare={canShare}
        saveCopy={saveCopy}
        setSaveCopy={setSaveCopy}
        canSave={mode === "media" && Boolean(media)}
        t={t}
      />
    );
  } else if (!editable) {
    panel = <QuickStart onPick={quick} subs={{ streak: streakItems[0] ? t("stoe.quick.streakWith", { name: nameOf(streakItems[0].peer), n: streakItems[0].count }) : null, now: now ? now.title : null }} t={t} />;
  } else if (selLayer?.type === "text") panel = textPanel;
  else if (selLayer?.type === "sticker") panel = stickerEdit;
  else if (tool === "stk") {
    panel = (
      <>
        <div className="ste-pn-h"><span>{t("stoe.stk.title")}</span><small>{t("stoe.stk.hint")}</small></div>
        <StickerShelf onAdd={addSticker} avail={avail} t={t} />
      </>
    );
  } else if (tool === "draw") {
    panel = (
      <DrawPanel
        brush={brush}
        setBrush={setBrush}
        onUndo={undo}
        canUndo={canUndo}
        onClear={clearDrawing}
        hasDrawing={Boolean(drawLayer)}
        onDone={() => setTool(null)}
        eye={eyeFor((hex) => setBrush((b) => ({ ...b, color: hex })))}
        t={t}
      />
    );
  } else if (tool === "filter" && media) panel = <FilterPanel media={doc.media} onLive={setMediaLive} onCommit={commit} onPick={(filter) => setMediaStep({ filter })} thumb={mediaThumb} t={t} />;
  else if (tool === "crop" && media) panel = <CropPanel media={doc.media} onLive={setMediaLive} onCommit={commit} onSet={setMediaStep} eye={eyeFor((hex) => setMediaStep({ bg: hex }))} t={t} />;
  else if (CARD_KINDS.includes(mode)) {
    panel = (
      <>
        {cardSeg}
        <div style={{ height: 12 }} />
        {cardPanel}
      </>
    );
  } else panel = textPanel;

  const railOn = (k) => {
    if (k === "text") return selLayer?.type === "text" || (tool === "text" && !selLayer);
    if (k === "stk") return selLayer?.type === "sticker" || (tool === "stk" && !selLayer);
    return tool === k && !selLayer;
  };
  const railGo = (k) => {
    setPicking(null);
    if (k === "save") {
      saveLocal();
      return;
    }
    pruneEmpty(k === "text" && selLayer?.type === "text" ? selLayer.id : null);
    if (k === "preview") {
      setSel(null);
      setTool((x) => (x === "preview" ? null : "preview"));
      return;
    }
    if (k === "text") {
      if (selLayer?.type === "text") {
        textRef.current?.focus();
        return;
      }
      setSel(null);
      addText();
      return;
    }
    setSel(null);
    setTool((x) => (x === k ? null : k));
  };
  const railOff = (k) => (MEDIA_ONLY.includes(k) ? !(mode === "media" && media && !media.heic) : !editable);

  const cardStart = () => chooseMode(CARD_KINDS.includes(mode) ? mode : streakItems.length ? "streak" : badges?.length ? "badge" : "now");
  const modes = phone
    ? [
        { k: "photo", label: t("stov.c.mode.photo"), on: mode === "media" && camMode === "photo", go: () => { setCamMode("photo"); chooseMode("media"); } },
        { k: "video", label: t("stov.c.mode.video"), on: mode === "media" && camMode === "video", go: () => { setCamMode("video"); chooseMode("media"); } },
        { k: "text", label: t("stov.c.mode.text"), on: mode === "text", go: () => chooseMode("text") },
        { k: "card", label: t("stoe.mode.card"), on: CARD_KINDS.includes(mode), go: cardStart },
      ]
    : [
        { k: "media", label: t("stov.c.mode.media"), on: mode === "media", go: () => chooseMode("media") },
        { k: "text", label: t("stov.c.mode.text"), on: mode === "text", go: () => chooseMode("text") },
        { k: "card", label: t("stoe.mode.card"), on: CARD_KINDS.includes(mode), go: cardStart },
      ];

  const errText = error ? (error === "busy" ? t("stov.c.busy") : ["full", "drawFull", "tooComplex"].includes(error) ? t(`stoe.err.${error}`, { n: MAX_LAYERS }) : t(`stov.err.${error}`)) : "";

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept={ACCEPT}
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) acceptFile(f);
      }}
      data-testid="stv-file"
    />
  );

  const confirmEl = confirm ? (
    <div className="stv-confirm-dim" onClick={(e) => { if (e.target === e.currentTarget) setConfirm(false); }}>
      <div className="stv-confirm stv-glass" role="alertdialog" aria-modal="true" aria-labelledby="stv-discard-h">
        <h3 id="stv-discard-h">{t("stov.c.discard.title")}</h3>
        <p>{t("stov.c.discard.body")}</p>
        <div className="stv-crow">
          <button type="button" className="stv-cbtn" onClick={() => setConfirm(false)} autoFocus>{t("stov.c.discard.cancel")}</button>
          <button type="button" className="stv-cbtn red" onClick={() => { setConfirm(false); cam.stop(); onClose(); }}>{t("stov.c.discard.ok")}</button>
        </div>
      </div>
    </div>
  ) : null;

  const mentionLine = mentionNames.length ? <span className="ste-aud-men"> · {t("stoe.check.notifyShort", { names: mentionNames.join(", ") })}</span> : null;
  const audience = (
    <span className="stv-aud" data-testid="ste-audience">
      <IcUsers size={15} weight="fill" />
      {t("stov.c.audience")} · {t("stov.c.hours")}
      {mentionLine}
    </span>
  );

  const previewChrome = tool === "preview" ? (
    <div className="ste-pvw" aria-hidden="true">
      <div className="ste-pvw-prog"><i /></div>
      <div className="ste-pvw-who">
        <span className="ste-pvw-av">{owner.avatarUrl ? <img src={owner.avatarUrl} alt="" /> : null}</span>
        {t("stov.you")}
        <small>{t("stov.age.now")}</small>
      </div>
    </div>
  ) : null;

  // ---- phone --------------------------------------------------------------------------------------
  if (phone) {
    const showCam = mode === "media" && !media;
    const sheetCard = CARD_KINDS.includes(mode) && !pmode && !sel && tool !== "preview";
    const full = pmode === "text" || pmode === "draw" || pmode === "crop" || pmode === "filter";
    const sheet = pmode === "stk" || pmode === "edit";
    const textL = selLayer?.type === "text" ? selLayer : null;
    const closeText = () => {
      if (textL && !String(textL.text || "").trim()) {
        live((d) => ({ ...d, layers: removeLayer(d.layers, textL.id) }));
        commit();
        setSel(null);
      }
      setPmode(null);
      setPalOpen(false);
    };
    const prail = showCam
      ? [
          ["text", "TextAa", () => chooseMode("text")],
          ["card", "SquaresFour", cardStart],
          ["timer", "Timer", () => setTimer((x) => (x === 0 ? 3 : x === 3 ? 10 : 0)), timer ? `${timer}` : null],
          ["flash", "Lightning", () => cam.setTorch(!cam.torch), null, cam.torch === null, cam.torch],
        ]
      : [
          ["text", "TextAa", () => addText()],
          ["stk", "Sticker", () => { pruneEmpty(); setSel(null); setPmode("stk"); }],
          ["draw", "Scribble", () => { pruneEmpty(); setSel(null); setTool("draw"); setPmode("draw"); }],
          ...(mode === "media" && media && !media.heic ? [
            ["filter", "MagicWand", () => { setSel(null); setPmode("filter"); }],
            ["crop", "Crop", () => { setSel(null); cropStart.current = docRef.current.media; setPmode("crop"); }],
          ] : []),
          ["more", "DotsThree", () => setPmode((x) => (x === "more" ? null : "more"))],
        ];
    return (
      <OverlayPortal>
        <div ref={rootRef} tabIndex={-1} className="stv-root stv-scrim stv-cmp ste-cmp is-phone" role="dialog" aria-modal="true" aria-label={t("stov.c.title")}>
          <div className="stv-base">
            <div ref={canvasRef} className={`stv-canvas${pmode === "text" || sheet ? " is-dim" : ""}`}>
              {canvas}
              {previewChrome}
            </div>

            {pmode === "text" ? (
              <div className="ste-ptop">
                <button type="button" className="ste-ovb sm" onClick={() => textL && patchSel({ align: ALIGNS[(ALIGNS.indexOf(textL.align) + 1) % 3] })} aria-label={t("stoe.text.align")}>
                  <EdIcon name={textL?.align === "left" ? "TextAlignLeft" : textL?.align === "right" ? "TextAlignRight" : "TextAlignCenter"} size={18} />
                </button>
                <button type="button" className={`ste-wheel${palOpen ? " on" : ""}`} onClick={() => setPalOpen((v) => !v)} aria-label={t("stoe.color")} aria-pressed={palOpen} data-testid="ste-wheel" />
                <button type="button" className={`ste-ovb sm${textL && textL.bg !== "none" ? " on" : ""}`} onClick={() => textL && patchSel({ bg: TEXT_BACKS[(TEXT_BACKS.indexOf(textL.bg) + 1) % 3] })} aria-label={t("stoe.text.bg")} data-testid="ste-text-bg-cycle">
                  <b className="ste-a">A</b>
                </button>
                {mode === "text" ? (
                  <button type="button" className="ste-ovb sm" onClick={() => set((d) => ({ ...d, bg: TEXT_BGS[(TEXT_BGS.findIndex((b) => b.key === d.bg) + 1) % TEXT_BGS.length].key }))} aria-label={t("stoe.text.ground")} data-testid="ste-ground-cycle">
                    <EdIcon name="PaintBucket" size={18} />
                  </button>
                ) : null}
                <i className="ste-grow" />
                <button type="button" className="ste-done" onClick={closeText} data-testid="ste-text-done">{t("stoe.done")}</button>
              </div>
            ) : pmode === "draw" ? (
              <div className="ste-ptop">
                <button type="button" className="ste-ovb sm" onClick={undo} disabled={!canUndo} aria-label={t("stoe.undo")}><EdIcon name="ArrowUUpLeft" size={18} weight="bold" /></button>
                <i className="ste-grow" />
                {["pen", "marker", "neon", "eraser"].map((b) => (
                  <button key={b} type="button" className={`ste-ovb sm${brush.brush === b ? " on" : ""}`} onClick={() => setBrush((x) => ({ ...x, brush: b }))} aria-label={t(`stoe.draw.${b}`)} aria-pressed={brush.brush === b} data-testid={`ste-brush-${b}`}>
                    <EdIcon name={BRUSH_ICON[b]} size={18} weight={brush.brush === b ? "fill" : "regular"} />
                  </button>
                ))}
                <i className="ste-grow" />
                <button type="button" className="ste-done" onClick={() => { setPmode(null); setTool(null); }} data-testid="ste-draw-done">{t("stoe.done")}</button>
              </div>
            ) : pmode === "crop" ? (
              <div className="ste-ptop crop">
                <button type="button" className="ste-tl" onClick={() => { if (cropStart.current) set((d) => ({ ...d, media: cropStart.current })); setPmode(null); }}>{t("stoe.cancel")}</button>
                <i className="ste-grow" />
                <b>{t("stoe.crop.titlePhone")}</b>
                <i className="ste-grow" />
                <button type="button" className="ste-done" onClick={() => setPmode(null)}>{t("stoe.done")}</button>
              </div>
            ) : pmode === "filter" ? (
              <div className="ste-ptop">
                <i className="ste-grow" />
                <b className="ste-ptitle">{t("stoe.filter.title")}</b>
                <i className="ste-grow" />
                <button type="button" className="ste-done" onClick={() => setPmode(null)}>{t("stoe.done")}</button>
              </div>
            ) : tool === "preview" ? (
              <div className="ste-ptop pvw">
                <button type="button" className="ste-pill-d" onClick={() => setTool(null)}><EdIcon name="CaretLeft" size={14} weight="bold" />{t("stoe.edit")}</button>
              </div>
            ) : sheet ? null : (
              <div className="ste-ptop">
                <button type="button" className="ste-ovb" onClick={requestClose} aria-label={t("stov.c.close")}><EdIcon name="X" size={22} weight="bold" /></button>
                {editable ? <button type="button" className="ste-ovb sm" onClick={undo} disabled={!canUndo} aria-label={t("stoe.undo")} data-testid="ste-undo"><EdIcon name="ArrowUUpLeft" size={18} weight="bold" /></button> : null}
                <i className="ste-grow" />
                {showCam ? (
                  <button type="button" className="ste-ovb sm" onClick={() => { cam.stop(); onClose(); onNavigate?.("/settings/privacy"); }} aria-label={t("stov.c.cam.settings")}><IcGear size={18} /></button>
                ) : null}
              </div>
            )}

            {!full && !sheet && tool !== "preview" && (showCam || editable) ? (
              <div className="ste-ra ov" role="toolbar" aria-orientation="vertical">
                {prail.map(([k, icon, go, badge, disabled, on]) => (
                  <button key={k} type="button" className="ste-t" onClick={go} disabled={Boolean(disabled)} data-testid={`ste-tool-${k}`}>
                    <span className={`ste-rb${on ? " on" : ""}`}><EdIcon name={icon} size={20} />{badge ? <em>{badge}</em> : null}</span>
                    {t(`stoe.rail.${k}`)}
                  </button>
                ))}
              </div>
            ) : null}
            {pmode === "more" ? (
              <div className="ste-more stv-glass" role="menu">
                <button type="button" role="menuitem" onClick={() => { setPmode(null); pruneEmpty(); setSel(null); setTool("preview"); }} disabled={!canShare}><EdIcon name="Eye" size={18} />{t("stoe.rail.preview")}</button>
                <button type="button" role="menuitem" onClick={() => { setPmode(null); saveLocal(); }} disabled={!(mode === "media" && media)}><EdIcon name="DownloadSimple" size={18} />{t("stoe.rail.save")}</button>
                {mode === "media" && media ? <button type="button" role="menuitem" onClick={() => { setPmode(null); pickFile(); }}><EdIcon name="Images" size={18} />{t("stov.c.panel.change")}</button> : null}
              </div>
            ) : null}

            {showCam ? <div className="stv-paud ste-paud"><IcUsers size={14} weight="fill" />{t("stov.c.audience")} · {t("stov.c.hours")}</div> : null}
            {showCam ? (
              <div className="stv-pcam">
                <button type="button" className="stv-gal" onClick={pickFile} aria-label={t("stov.c.cam.gallery")}><IcImages size={22} /></button>
                <button
                  type="button"
                  className={`stv-shutter${camMode === "video" ? " video" : ""}${cam.recording ? " rec" : ""}`}
                  onPointerDown={shutterDown}
                  onPointerUp={shutterUp}
                  onPointerCancel={shutterUp}
                  onPointerLeave={shutterUp}
                  onClick={() => {
                    if (hold.current.swallow) {
                      hold.current.swallow = false;
                      return;
                    }
                    shutter();
                  }}
                  aria-label={camMode === "video" ? (cam.recording ? t("stov.c.cam.stop") : t("stov.c.cam.record")) : t("stoe.cam.shutterHold")}
                >
                  <i />
                </button>
                <button type="button" className="stv-round" onClick={() => (cam.status === "live" ? cam.flip() : cam.start(cam.facing === "user" ? "environment" : "user"))} aria-label={t("stov.c.cam.flip")}><EdIcon name="CameraRotate" size={24} /></button>
              </div>
            ) : null}

            {pmode === "text" && textL ? (
              <>
                <VSlider className="ph" value={textL.size} min={SIZE_MIN} max={SIZE_MAX} onLive={(size) => live((d) => ({ ...d, layers: updateLayer(d.layers, textL.id, { size }) }))} onCommit={commit} label={t("stoe.text.size")} />
                <div className="ste-ptext">
                  <TextArt layer={textL}>
                    <textarea
                      autoFocus
                      rows={1}
                      value={textL.text}
                      maxLength={120}
                      placeholder={t("stoe.text.ph")}
                      onChange={(e) => patchSel({ text: e.target.value }, "text")}
                      aria-label={t("stoe.text.field")}
                      data-testid="stv-text-input"
                    />
                  </TextArt>
                </div>
                <div className="ste-kbrow">
                  {palOpen ? (
                    <Palette value={textL.color} onPick={(color) => patchSel({ color })} onEye={typeof window !== "undefined" && "EyeDropper" in window ? () => pickColor((hex) => patchSel({ color: hex })) : null} t={t} ov />
                  ) : (
                    <FontChips value={textL.font} onPick={(font) => patchSel({ font })} t={t} ov />
                  )}
                </div>
              </>
            ) : null}

            {pmode === "draw" ? (
              <>
                <VSlider className="ph" value={brush.size / 2.5} min={0.8} max={16} onLive={(v) => setBrush((b) => ({ ...b, size: Math.round(clamp(v * 2.5, 2, 40)) }))} onCommit={() => {}} label={t("stoe.draw.size")} />
                <div className="ste-pbot">
                  {brush.brush !== "eraser" ? <Palette value={brush.color} onPick={(color) => setBrush((b) => ({ ...b, color }))} onEye={() => pickColor((hex) => setBrush((b) => ({ ...b, color: hex })))} eyeOn={Boolean(picking)} t={t} ov /> : null}
                  <p className="ste-pcap">{`${t(`stoe.draw.${brush.brush}`)} · ${t("stoe.draw.layer")}`}</p>
                </div>
              </>
            ) : null}

            {pmode === "crop" && media ? (
              <div className="ste-pbot crop">
                <div className="ste-row">
                  <Seg full={false} items={[{ key: "fill", label: t("stoe.crop.fill") }, { key: "fit", label: t("stoe.crop.fit") }]} value={doc.media.fit} onPick={(fit) => setMediaStep({ fit })} label={t("stoe.crop.title")} />
                  <i className="ste-grow" />
                  <button type="button" className={`ste-ovb sm${doc.media.crop.mirror ? " on" : ""}`} onClick={() => setMediaStep({ crop: { ...doc.media.crop, mirror: !doc.media.crop.mirror } })} aria-label={t("stoe.crop.mirror")}><EdIcon name="FlipHorizontal" size={18} /></button>
                  <button type="button" className="ste-ovb sm" onClick={() => setMediaStep({ crop: { ...doc.media.crop, rot: (doc.media.crop.rot + 90) % 360 } })} aria-label={t("stoe.crop.rotate")}><EdIcon name="ArrowClockwise" size={18} /></button>
                </div>
                <div className="ste-row">
                  <b>{t("stoe.crop.bg")}</b>
                  <i className="ste-grow" />
                  <button type="button" className={`ste-pill-d${doc.media.bg === "blur" ? " on" : ""}`} onClick={() => setMediaStep({ bg: "blur" })}>{t("stoe.crop.blur")}</button>
                  <Palette value={doc.media.bg === "blur" ? "" : doc.media.bg} onPick={(bg) => setMediaStep({ bg })} colors={["#000000", "#FFFFFF", "#587AF5", "#FF4FA3"]} t={t} ov />
                </div>
                <Slider mid label={t("stoe.crop.angle")} value={doc.media.crop.angle} min={-45} max={45} step={0.5} onLive={(angle) => setMediaLive({ crop: { ...docRef.current.media.crop, angle } })} onCommit={commit} fmt={(v) => `${v}°`} />
              </div>
            ) : null}

            {pmode === "filter" && media ? (
              <div className="ste-pbot filter">
                <FilterThumbs media={doc.media} value={doc.media.filter} onPick={(filter) => setMediaStep({ filter })} thumb={mediaThumb} t={t} ov />
                <Slider label={t("stoe.filter.intensity")} value={doc.media.intensity} min={0} max={100} onLive={(v) => setMediaLive({ intensity: v })} onCommit={commit} />
                {["brightness", "contrast", "saturation", "warmth"].map((k) => (
                  <Slider key={k} mid label={t(`stoe.adj.${k}`)} value={doc.media.adjust[k]} min={-100} max={100} onLive={(v) => setMediaLive({ adjust: { ...docRef.current.media.adjust, [k]: v } })} onCommit={commit} fmt={(v) => (v > 0 ? `+${v}` : String(v))} />
                ))}
                <Slider label={t("stoe.adj.vignette")} value={doc.media.adjust.vignette} min={0} max={100} onLive={(v) => setMediaLive({ adjust: { ...docRef.current.media.adjust, vignette: v } })} onCommit={commit} />
              </div>
            ) : null}

            {pmode === "stk" ? (
              <>
                <div className="stv-pdim" onClick={() => setPmode(null)} />
                <div className="ste-psheet stv-glass" role="dialog" aria-label={t("stoe.stk.title")}>
                  <div className="stv-vs-grab" aria-hidden="true" />
                  <StickerShelf onAdd={(k, x) => { setPmode(null); addSticker(k, x); }} avail={avail} t={t} dark />
                </div>
              </>
            ) : null}
            {pmode === "edit" && selLayer?.type === "sticker" ? (
              <>
                <div className="stv-pdim" onClick={() => setPmode(null)} />
                <div className="ste-psheet stv-glass edit" role="dialog" aria-label={t(`stoe.stk.${selLayer.kind}`)}>
                  <div className="stv-vs-grab" aria-hidden="true" />
                  {stickerEdit}
                  <button type="button" className="ste-btn pri wide" style={{ marginTop: 12 }} onClick={() => setPmode(null)} data-testid="ste-stk-done">{t("stoe.done")}</button>
                </div>
              </>
            ) : null}

            {!showCam && !full && !sheetCard && !sheet && audienceOn ? (
              <CloseShareBar me={me} onAll={() => share("all")} onCloseFriends={shareCloseFriends} onMore={startShare} disabled={!canShare} />
            ) : !showCam && !full && !sheetCard && !sheet ? (
              tool === "preview" ? (
                <div className="stv-pfoot ste-pfoot pvw">
                  <span className="ste-pill-d big">{t("stov.you")}</span>
                  <button type="button" className="ste-send" onClick={share} disabled={!canShare} aria-label={t("stov.c.share")} data-testid="stv-share"><EdIcon name="PaperPlaneRight" size={22} weight="fill" /></button>
                </div>
              ) : (
                <div className="stv-pfoot ste-pfoot">
                  <span className="stv-paud"><IcUsers size={14} weight="fill" />{t("stov.c.audienceShort")}</span>
                  <button type="button" className="stv-pshare" onClick={share} disabled={!canShare} data-testid="stv-share">{t("stov.c.share")}</button>
                </div>
              )
            ) : null}
            {tool === "preview" && !audienceOn ? <div className="ste-paud-b"><IcUsers size={14} weight="fill" />{t("stov.c.audience")} · {t("stov.c.hours")}{mentionLine}</div> : null}
            {!full && !sheet && tool !== "preview" ? (
              <div className="stv-pmodes" role="tablist">
                {modes.map((m) => <button key={m.k} type="button" role="tab" aria-selected={m.on} className={m.on ? "on" : ""} onClick={m.go} data-testid={`stv-mode-${m.k}`}>{m.label}</button>)}
              </div>
            ) : null}
            {sheetCard ? (
              <div className="stv-psheet stv-glass" role="dialog" aria-label={t(`stov.c.${mode}Pick.sheet`)}>
                <div className="stv-vs-grab" aria-hidden="true" />
                <h3>{t(`stov.c.${mode}Pick.sheet`)}</h3>
                <p>{t(`stov.c.${mode}Pick.sheetSub`)}</p>
                <div className="stv-psheet-body" style={{ "--c-t1": "var(--stv-t1)", "--c-t2": "var(--stv-t2)", "--c-t3": "var(--stv-t3)", "--c-hair": "var(--stv-hair)", "--c-chip": "var(--stv-chip)", "--c-brand": "var(--stv-brand)" }}>
                  {cardSeg}
                  <div style={{ height: 10 }} />
                  {mode === "streak" ? <StreakList items={streakItems} value={streakPeer} onPick={setStreakPeer} t={t} /> : null}
                  {mode === "badge" ? (badges ? <BadgeGrid items={badges} value={badgeId} onPick={setBadgeId} copy={copy} t={t} /> : <span className="stv-spin" style={{ display: "inline-block" }} />) : null}
                  {mode === "now" ? <NowList now={now} t={t} /> : null}
                </div>
                <div className="stv-sh-foot">
                  <button type="button" className="stv-cbtn" onClick={() => addText()} data-testid="ste-card-text"><EdIcon name="TextAa" size={15} />{t("stoe.rail.text")}</button>
                  <button type="button" className="stv-cbtn" onClick={() => setPmode("stk")}><EdIcon name="Sticker" size={15} />{t("stoe.rail.stk")}</button>
                  <i className="ste-grow" />
                  <button type="button" className="stv-share" onClick={startShare} disabled={!canShare} data-testid="stv-share">{t("stov.c.share")}</button>
                </div>
              </div>
            ) : null}
            {picking ? <div className="ste-pickhint">{t("stoe.pickHint")}</div> : null}
            {errText ? <div className="stv-cerr" role="alert" style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 170px)" }}>{errText}</div> : null}
            {fileInput}
            {confirmEl}
            {audStep ? <CloseAudienceSheet audience={shareAudience} setAudience={pickAudience} onCancel={() => setAudStep(false)} onShare={share} canShare={canShare} /> : null}
          </div>
        </div>
      </OverlayPortal>
    );
  }

  // ---- desktop -----------------------------------------------------------------------------------
  const showSize = selLayer?.type === "text" && tool !== "preview";
  return (
    <OverlayPortal>
      <div
        ref={rootRef}
        tabIndex={-1}
        className="stv-root stv-scrim stv-cmp ste-cmp"
        role="dialog"
        aria-modal="true"
        aria-label={t("stov.c.title")}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className={`stv-base${audStep ? " clf-hide" : ""}`} style={{ "--kw": `${lay.kw}px`, "--kh": `${lay.kh}px`, "--kx": `${lay.kx}px`, "--kt": `${lay.kt}px` }}>
          <div className="stv-chead">
            <button type="button" className="stv-cx" onClick={requestClose} aria-label={t("stov.c.close")}><IcX size={20} weight="bold" /></button>
            <h2>{t("stov.c.title")}</h2>
            <span className="ste-undo">
              <button type="button" className="ste-rb sm" onClick={undo} disabled={!canUndo} aria-label={t("stoe.undo")} title={`${t("stoe.undo")} (${keyCaps({ mod: true, key: "z" }).join(" ")})`} data-testid="ste-undo"><EdIcon name="ArrowUUpLeft" size={18} weight="bold" /></button>
              <button type="button" className="ste-rb sm" onClick={redo} disabled={!canRedo} aria-label={t("stoe.redo")} title={`${t("stoe.redo")} (${keyCaps({ mod: true, shift: true, key: "z" }).join(" ")})`} data-testid="ste-redo"><EdIcon name="ArrowUUpRight" size={18} weight="bold" /></button>
            </span>
          </div>
          {showSize ? (
            <VSlider
              value={selLayer.size}
              min={SIZE_MIN}
              max={SIZE_MAX}
              onLive={(size) => live((d) => ({ ...d, layers: updateLayer(d.layers, selLayer.id, { size }) }))}
              onCommit={commit}
              label={t("stoe.text.size")}
              className="desk"
            />
          ) : null}
          <div ref={audStep ? null : canvasRef} className={`stv-canvas${drop ? " is-drop" : ""}${tool === "preview" ? " is-preview" : ""}`}>
            {audStep ? null : canvas}
            {audStep ? null : previewChrome}
          </div>
          <div className="stv-ctools ste-rail" role="toolbar" aria-orientation="vertical">
            {RAIL.map(([k, icon]) => (
              <button
                key={k}
                type="button"
                className={`stv-ctool${railOn(k) ? " on" : ""}`}
                onClick={() => railGo(k)}
                disabled={railOff(k)}
                aria-pressed={railOn(k)}
                data-testid={`ste-tool-${k}`}
              >
                <span><EdIcon name={icon} size={20} weight={railOn(k) ? "fill" : "regular"} /></span>
                {t(`stoe.rail.${k}`)}
              </button>
            ))}
          </div>
          {panel ? <div className="stv-cpanel stv-glass ste-panel" data-testid="stv-panel" key={`${tool}:${selLayer?.type || ""}:${selLayer?.kind || ""}:${mode}`}>{panel}</div> : null}
          {tool !== "preview" ? (
            <div className="stv-cmodes" role="tablist">
              {modes.map((m) => <button key={m.k} type="button" role="tab" aria-selected={m.on} className={m.on ? "on" : ""} onClick={m.go} data-testid={`stv-mode-${m.k}`}>{m.label}</button>)}
            </div>
          ) : null}
          <div className="stv-cshare">
            {audience}
            <button type="button" className="stv-share" onClick={startShare} disabled={!canShare} data-testid="stv-share">
              {t("stov.c.share")}
              <IcRight size={16} weight="bold" />
            </button>
          </div>
          {picking ? <div className="ste-pickhint">{t("stoe.pickHint")}</div> : null}
          {errText ? <div className="stv-cerr" role="alert">{errText}</div> : null}
          {fileInput}
          {confirmEl}
        </div>
        {audStep ? (
          <CloseAudienceStep
            canvas={canvas}
            canvasRef={canvasRef}
            audience={shareAudience}
            setAudience={pickAudience}
            onCancel={() => setAudStep(false)}
            onShare={share}
            canShare={canShare}
            onTool={backToTool}
          />
        ) : null}
      </div>
    </OverlayPortal>
  );
}
