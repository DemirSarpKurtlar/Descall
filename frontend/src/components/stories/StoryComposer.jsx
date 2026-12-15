/**
 * Story composer, draft B "Tam ekran" (docs/design/in-app-stories/draft-b-composer.png).
 * Desktop: full-window editor, canvas in the middle, vertical tool bar (Yazı, Renk, Seri,
 * Rozet, Şu an, Kaydet) and the selected tool's panel on the right, the mode strip under the
 * canvas, the audience line + Paylaş at the bottom right. Drop a file anywhere on it.
 * Phone: camera mode (opened by a tap, never by itself), the mode strip under the viewfinder,
 * tools on the right; streak / badge / now pick in a bottom sheet.
 *
 * Paylaş hands the story to lib/stories/upload.js and closes at once: the upload keeps going
 * (progress card in StoryHost), a failed one can be retried, nothing is lost when this window
 * closes. Closing with an unsent draft asks first.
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
import { buildMeta, checkVideoDuration, classifyFile, defaultCaption, isDirty } from "../../lib/stories/composerModel.js";
import { useNowActivity } from "../../lib/stories/nowActivity.js";
import { startStoryUpload, getUpload } from "../../lib/stories/upload.js";
import { CAPTION_COLORS, TEXT_BGS, TEXT_POS_DEFAULT, textBg } from "../../lib/stories/viewerModel.js";
import { StreakStory, BadgeStory, NowStory, TextStory } from "./StoryCards.jsx";
import { CaptionEditor, CaptionPanel, TextPanel, StreakList, BadgeGrid, NowList, TextEditor } from "./StoryComposerParts.jsx";
import { useStoryCamera } from "./useStoryCamera.js";
import { composerLayout, isPhoneLayout, titlebarHeight } from "../../lib/stories/layout.js";
import {
  IcX, IcText, IcPalette, IcFire, IcMedal, IcMusic, IcDownload, IcUsers, IcRight, IcImages, IcCamera, IcFlip, IcFlash, IcGear,
} from "./storyIcons.jsx";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif,video/mp4,video/quicktime,video/webm,video/x-m4v,.heic,.heif,.mov,.m4v";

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

export default function StoryComposer({ detail, me, friends = [], onClose, onNavigate }) {
  const { t, locale } = useLocale();
  const copy = useBadgeCopy();
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const capInputRef = useRef(null);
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

  const initialMode = ["text", "streak", "badge", "now"].includes(detail?.kind) ? detail.kind : "media";
  const [mode, setMode] = useState(initialMode);
  const [camMode, setCamMode] = useState(detail?.kind === "video" ? "video" : "photo"); // phone
  const [tool, setTool] = useState(initialMode === "media" ? "text" : initialMode);
  const [media, setMedia] = useState(null); // { file, kind, url, durationMs }
  const [caption, setCaption] = useState(defaultCaption);
  const [capSel, setCapSel] = useState(true);
  const [capEdit, setCapEdit] = useState(false); // phone inline caption input
  const [text, setText] = useState("");
  const [textPos, setTextPos] = useState(TEXT_POS_DEFAULT);
  const [bg, setBg] = useState(TEXT_BGS[0].key);
  const [font, setFont] = useState("bold");
  const [streakPeer, setStreakPeer] = useState(detail?.peerId ? String(detail.peerId) : null);
  const [badgeId, setBadgeId] = useState(detail?.badgeId ? String(detail.badgeId) : null);
  const [badges, setBadges] = useState(null);
  const [error, setError] = useState(null);
  const [drop, setDrop] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const cam = useStoryCamera({
    onRecorded: (file) => {
      if (file) acceptFile(file);
      else setError("record");
    },
  });

  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current, allowTextFocus: false, textFallback: false });

  // ---- data for the cards -----------------------------------------------------------------
  useEffect(() => {
    refreshDmStreaks().catch?.(() => {});
  }, []);
  useEffect(() => {
    if (!me?.id) return;
    loadUserBadges(me.id, { fresh: true }).then((d) => setBadges(d?.badges || [])).catch(() => setBadges([]));
  }, [me?.id]);

  const friendById = useMemo(() => {
    const m = new Map();
    for (const f of friends || []) {
      const u = f?.user || f;
      if (u?.id != null) m.set(String(u.id), u);
    }
    return m;
  }, [friends]);

  const streakItems = useMemo(() => {
    const out = [];
    for (const [peerId, v] of Object.entries(streaks?.byPeer || {})) {
      const count = Number(v?.count) || 0;
      if (count <= 0 || v?.status === "broken") continue;
      const peer = friendById.get(String(peerId));
      if (!peer) continue;
      out.push({ peerId: String(peerId), count, tier: Number.isFinite(Number(v?.tier)) ? Number(v.tier) : streakTierIndex(count), startedOn: v?.startedOn || null, peer });
    }
    return out.sort((a, b) => b.count - a.count);
  }, [streaks, friendById]);

  useEffect(() => {
    if (!streakPeer && streakItems[0]) setStreakPeer(streakItems[0].peerId);
  }, [streakItems, streakPeer]);
  useEffect(() => {
    if (!badgeId && badges?.[0]) setBadgeId(badges[0].id);
  }, [badges, badgeId]);

  // ---- media ----------------------------------------------------------------------------------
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
    setMedia({ file, kind: c.kind, url, durationMs, heic: /hei[cf]/i.test(file.type || file.name || "") });
    setMode("media");
    setTool("text");
    cam.stop();
  }, [cam]);

  const pickFile = () => fileRef.current?.click();
  const removeMedia = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setMedia(null);
  };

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

  // ---- share ------------------------------------------------------------------------------------
  const draft = { mode, media, caption, text, bg, font, textPos, streakPeer, badgeId, now };
  const dirty = isDirty(draft);
  const built = buildMeta(draft);
  const canShare = built.ok;

  const share = () => {
    if (!built.ok) {
      setError(built.error);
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
      meta: built.meta,
      mediaKind: mode === "media" ? media.kind : null,
    });
    if (!ok) {
      setError("busy");
      return;
    }
    cam.stop();
    onClose();
  };

  const requestClose = useCallback(() => {
    if (isDirty({ mode, media, caption, text })) setConfirm(true);
    else {
      cam.stop();
      onClose();
    }
  }, [mode, media, caption, text, cam, onClose]);

  const saveLocal = () => {
    if (!media?.file) return;
    downloadBlob(media.file, media.file.name || `descall-story.${media.kind === "video" ? "mp4" : "jpg"}`);
    showToast(t("stov.c.savedLocal"), "success");
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      if (confirm) setConfirm(false);
      else if (capEdit) setCapEdit(false);
      else requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, capEdit, requestClose]);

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

  const chooseMode = (m) => {
    setError(null);
    setMode(m);
    setTool(m === "media" ? "text" : m);
    if (m !== "media") cam.stop();
    if (m === "text") window.setTimeout(() => textRef.current?.focus(), 30);
  };

  const shutter = async () => {
    if (cam.status !== "live") {
      cam.start();
      return;
    }
    if (camMode === "video" || (!phone && cam.recording)) {
      if (cam.recording) cam.stopRec();
      else if (!(await cam.startRec())) setError("record");
      return;
    }
    const f = await cam.takePhoto(camVideoRef.current);
    if (f) acceptFile(f);
  };

  // ---- canvas -----------------------------------------------------------------------------------
  const streakSel = streakItems.find((x) => x.peerId === streakPeer) || null;
  const badgeSel = (badges || []).find((b) => b.id === badgeId) || null;

  let canvasBody = null;
  if (mode === "media") {
    if (media) {
      canvasBody = (
        <div className="stv-c">
          {media.kind === "video" ? (
            <video className="stv-c-media" src={media.url} autoPlay loop muted playsInline />
          ) : media.heic ? (
            <div className="stv-pick"><IcImages size={40} /><b>{media.file.name}</b></div>
          ) : (
            <img className="stv-c-media" src={media.url} alt="" draggable={false} onError={() => setMedia((m) => (m ? { ...m, heic: true } : m))} />
          )}
          <CaptionEditor caption={caption} onChange={setCaption} canvasRef={canvasRef} selected={capSel && !phone} onSelect={() => setCapSel(true)} t={t} />
          {phone && capEdit ? (
            <input
              className="stv-capin"
              autoFocus
              value={caption.text}
              maxLength={120}
              placeholder={t("stov.c.panel.captionPh")}
              onChange={(e) => {
                const v = e.target.value;
                setCaption((c) => ({ ...c, text: v }));
              }}
              onBlur={() => setCapEdit(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") setCapEdit(false);
              }}
              aria-label={t("stov.c.panel.text")}
            />
          ) : null}
        </div>
      );
    } else if (cam.status !== "idle") {
      canvasBody = (
        <div className="stv-cam">
          {cam.status === "live" || cam.status === "starting" ? (
            <video ref={camVideoRef} className={cam.facing === "user" ? "mirror" : ""} autoPlay muted playsInline />
          ) : null}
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
          {!phone && cam.status === "live" ? (
            <div className="stv-cam-bar">
              <button type="button" className="stv-round" onClick={() => cam.stop()} aria-label={t("stov.close")}><IcX size={20} weight="bold" /></button>
              {cam.recording ? null : (
                <button type="button" className="stv-shutter" onClick={shutter} aria-label={t("stov.c.cam.shutter")} data-testid="stv-shutter"><i /></button>
              )}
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
      canvasBody = (
        <div className="stv-pick">
          <span className="stv-pick-ic"><IcImages size={32} /></span>
          <b>{drop ? t("stov.c.pick.drop") : t("stov.c.pick.title")}</b>
          <p>{t("stov.c.pick.sub")}</p>
          <div className="stv-crow">
            <button type="button" className="stv-cbtn pri" onClick={pickFile} data-testid="stv-pick-file">{t("stov.c.pick.file")}</button>
            <button type="button" className="stv-cbtn" onClick={() => cam.start()}><IcCamera size={16} />{t("stov.c.pick.camera")}</button>
          </div>
        </div>
      );
    } else {
      canvasBody = (
        <div className="stv-cam">
          <div className="stv-cam-note">
            <IcCamera size={40} />
            <button type="button" className="stv-cbtn pri" onClick={() => cam.start()}>{t("stov.c.pick.camera")}</button>
          </div>
        </div>
      );
    }
  } else if (mode === "text") {
    canvasBody = (
      <TextStory body={{ bg }} t={t}>
        <TextEditor value={text} onChange={setText} font={font} t={t} inputRef={textRef} pos={textPos} onPos={setTextPos} canvasRef={canvasRef} handles={!phone} />
      </TextStory>
    );
  } else if (mode === "streak") {
    canvasBody = streakSel
      ? <StreakStory body={{ peerId: streakSel.peerId, count: streakSel.count, tier: streakSel.tier, startedOn: streakSel.startedOn, peer: streakSel.peer }} owner={me} t={t} locale={locale} />
      : <div className="stv-c stv-c-card stv-c-streak"><p className="stv-csub" style={{ padding: "0 4cqw" }}>{t("stov.c.streakPick.empty")}</p></div>;
  } else if (mode === "badge") {
    canvasBody = badgeSel
      ? <BadgeStory body={{ badgeId: badgeSel.id, serial: badgeSel.serial, holders: holdersOf(badgeSel.id), grantedAt: badgeSel.grantedAt }} story={{ createdAt: new Date().toISOString() }} t={t} locale={locale} />
      : <div className="stv-c stv-c-card stv-c-badge"><p className="stv-csub">{badges ? t("stov.c.badgePick.empty") : ""}</p></div>;
  } else if (mode === "now") {
    canvasBody = now
      ? <NowStory body={now} story={{ createdAt: new Date().toISOString() }} t={t} locale={locale} own />
      : <div className="stv-c stv-c-card stv-c-now"><div className="stv-now-bg" /><p className="stv-csub" style={{ padding: "0 4cqw" }}>{t("stov.c.nowPick.empty")}</p></div>;
  }

  // ---- panel (desktop) -------------------------------------------------------------------------
  let panel = null;
  if (mode === "media" && media) {
    panel = (
      <CaptionPanel
        caption={caption}
        setCaption={setCaption}
        media={media}
        onChangeMedia={pickFile}
        onRemoveMedia={removeMedia}
        t={t}
        focusRef={capInputRef}
        colorOnly={tool === "color"}
      />
    );
  } else if (mode === "text") {
    panel = <TextPanel bg={bg} setBg={setBg} font={font} setFont={setFont} t={t} />;
  } else if (mode === "streak") {
    panel = (
      <>
        <div className="stv-opt-h">{t("stov.c.panel.streak")}</div>
        <StreakList items={streakItems} value={streakPeer} onPick={setStreakPeer} t={t} />
        {streakItems.length ? <p className="stv-chint">{t("stov.c.streakPick.note")}</p> : null}
      </>
    );
  } else if (mode === "badge") {
    panel = (
      <>
        <div className="stv-opt-h">{t("stov.c.panel.badge")}</div>
        {badges ? <BadgeGrid items={badges} value={badgeId} onPick={setBadgeId} copy={copy} t={t} /> : <span className="stv-spin" style={{ display: "inline-block" }} />}
      </>
    );
  } else if (mode === "now") {
    panel = (
      <>
        <div className="stv-opt-h">{t("stov.c.panel.now")}</div>
        <NowList now={now} t={t} />
      </>
    );
  }

  // Where Yazı / Renk go: the text story when it is open, the photo's caption when there is a
  // photo, else (the empty photo picker, nothing to caption yet; a card mode) the text story.
  const textTarget = () => (mode === "text" ? "text" : media ? "media" : "text");
  const tools = [
    { k: "text", Ic: IcText, on: () => { const m = textTarget(); if (mode !== m) chooseMode(m); setTool("text"); window.setTimeout(() => (m === "text" ? textRef : capInputRef).current?.focus(), 30); } },
    { k: "color", Ic: IcPalette, on: () => { const m = textTarget(); if (mode !== m) chooseMode(m); setTool("color"); } },
    { k: "streak", Ic: IcFire, on: () => chooseMode("streak") },
    { k: "badge", Ic: IcMedal, on: () => chooseMode("badge") },
    { k: "now", Ic: IcMusic, on: () => chooseMode("now") },
    { k: "save", Ic: IcDownload, on: saveLocal, disabled: !(mode === "media" && media) },
  ];
  const toolOn = (k) => (k === "streak" || k === "badge" || k === "now" ? mode === k : (mode === "media" || mode === "text") && tool === k);

  const modes = phone
    ? [
        { k: "photo", label: t("stov.c.mode.photo"), on: mode === "media" && camMode === "photo", go: () => { setCamMode("photo"); chooseMode("media"); } },
        { k: "video", label: t("stov.c.mode.video"), on: mode === "media" && camMode === "video", go: () => { setCamMode("video"); chooseMode("media"); } },
        { k: "text", label: t("stov.c.mode.text"), on: mode === "text", go: () => chooseMode("text") },
        { k: "streak", label: t("stov.c.mode.streakShort"), on: mode === "streak", go: () => chooseMode("streak") },
        { k: "badge", label: t("stov.c.mode.badgeShort"), on: mode === "badge", go: () => chooseMode("badge") },
        { k: "now", label: t("stov.c.mode.now"), on: mode === "now", go: () => chooseMode("now") },
      ]
    : ["media", "text", "streak", "badge", "now"].map((k) => ({ k, label: t(`stov.c.mode.${k}`), on: mode === k, go: () => chooseMode(k) }));

  const errText = error ? (error === "busy" ? t("stov.c.busy") : t(`stov.err.${error}`)) : "";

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

  // ---- phone ----------------------------------------------------------------------------------
  if (phone) {
    const showCamControls = mode === "media" && !media;
    const sheetMode = mode === "streak" || mode === "badge" || mode === "now";
    const ready = canShare;
    return (
      <OverlayPortal>
        <div ref={rootRef} tabIndex={-1} className="stv-root stv-scrim stv-cmp is-phone" role="dialog" aria-modal="true" aria-label={t("stov.c.title")}>
          <div className="stv-base">
            <div ref={canvasRef} className="stv-canvas">{canvasBody}</div>
            <div className="stv-ptop">
              <button type="button" className={`stv-pbtn${mode === "text" ? " fill" : ""}`} onClick={requestClose} aria-label={t("stov.c.close")}><IcX size={26} weight="bold" /></button>
              {mode === "text" ? (
                <div className="grp">
                  <button type="button" className="stv-pbtn fill" onClick={() => setFont((f) => (f === "bold" ? "plain" : f === "plain" ? "mono" : "bold"))} aria-label={t("stov.c.panel.font")}><IcText size={22} /></button>
                  <button type="button" className="stv-pbtn fill" onClick={() => setBg((b) => TEXT_BGS[(TEXT_BGS.findIndex((x) => x.key === b) + 1) % TEXT_BGS.length].key)} aria-label={t("stov.c.panel.bg")}><IcPalette size={22} /></button>
                </div>
              ) : showCamControls ? (
                <>
                  <button type="button" className={`stv-pbtn${cam.torch ? " on" : ""}`} onClick={() => cam.setTorch(!cam.torch)} disabled={cam.torch === null} aria-label={t("stov.c.cam.torch")}><IcFlash size={24} weight="fill" /></button>
                  <button type="button" className="stv-pbtn" onClick={() => { cam.stop(); onClose(); onNavigate?.("/settings/privacy"); }} aria-label={t("stov.c.cam.settings")}><IcGear size={24} /></button>
                </>
              ) : <span />}
            </div>
            {showCamControls ? <div className="stv-paud"><IcUsers size={14} weight="fill" />{t("stov.c.audienceShort")}</div> : null}
            {mode === "media" ? (
              <div className="stv-ptools">
                <button type="button" onClick={() => { if (media) setCapEdit(true); else chooseMode("text"); }}><span><IcText size={22} /></span>{t("stov.c.tool.text")}</button>
                {media ? <button type="button" className={paletteOpen ? "on" : ""} onClick={() => setPaletteOpen((v) => !v)}><span><IcPalette size={22} /></span>{t("stov.c.tool.color")}</button> : null}
                <button type="button" onClick={() => chooseMode("streak")}><span><IcFire size={22} weight="fill" /></span>{t("stov.c.tool.streak")}</button>
                <button type="button" onClick={() => chooseMode("badge")}><span><IcMedal size={22} weight="fill" /></span>{t("stov.c.tool.badge")}</button>
                <button type="button" onClick={() => chooseMode("now")}><span><IcMusic size={22} weight="fill" /></span>{t("stov.c.tool.now")}</button>
              </div>
            ) : null}
            {showCamControls ? (
              <div className="stv-pcam">
                <button type="button" className="stv-gal" onClick={pickFile} aria-label={t("stov.c.cam.gallery")}><IcImages size={22} /></button>
                <button type="button" className={`stv-shutter${camMode === "video" ? " video" : ""}${cam.recording ? " rec" : ""}`} onClick={shutter} aria-label={camMode === "video" ? (cam.recording ? t("stov.c.cam.stop") : t("stov.c.cam.record")) : t("stov.c.cam.shutter")}><i /></button>
                <button type="button" className="stv-round" onClick={() => (cam.status === "live" ? cam.flip() : cam.start(cam.facing === "user" ? "environment" : "user"))} aria-label={t("stov.c.cam.flip")}><IcFlip size={24} weight="bold" /></button>
              </div>
            ) : null}
            {mode === "text" ? (
              <div className="stv-pdots">
                {TEXT_BGS.map((b, i) => (
                  <button key={b.key} type="button" className={bg === b.key ? "on" : ""} style={{ background: textBg(b.key).css }} onClick={() => setBg(b.key)} aria-label={`${t("stov.c.panel.bg")} ${i + 1}`} aria-pressed={bg === b.key} />
                ))}
              </div>
            ) : null}
            {mode === "media" && media && paletteOpen ? (
              <div className="stv-pdots">
                {CAPTION_COLORS.map((c, i) => (
                  <button key={c.key} type="button" className={caption.color === c.key ? "on" : ""} style={{ background: c.hex }} onClick={() => setCaption((x) => ({ ...x, color: c.key }))} aria-label={`${t("stov.c.panel.color")} ${i + 1}`} aria-pressed={caption.color === c.key} />
                ))}
              </div>
            ) : null}
            {!sheetMode && (media || mode === "text") ? (
              <div className="stv-pfoot">
                <span className="stv-paud"><IcUsers size={14} weight="fill" />{t("stov.c.audience")} · {t("stov.c.hours")}</span>
                <button type="button" className="stv-pshare" onClick={share} disabled={!ready} data-testid="stv-share">{t("stov.c.share")}</button>
              </div>
            ) : null}
            <div className="stv-pmodes" role="tablist">
              {modes.map((m) => <button key={m.k} type="button" role="tab" aria-selected={m.on} className={m.on ? "on" : ""} onClick={m.go}>{m.label}</button>)}
            </div>
            {sheetMode ? (
              <div className="stv-psheet stv-glass" role="dialog" aria-label={t(`stov.c.${mode}Pick.sheet`)}>
                <div className="stv-vs-grab" aria-hidden="true" />
                <h3>{t(`stov.c.${mode}Pick.sheet`)}</h3>
                <p>{t(`stov.c.${mode}Pick.sheetSub`)}</p>
                <div className="stv-psheet-body" style={{ "--c-t1": "var(--stv-t1)", "--c-t2": "var(--stv-t2)", "--c-t3": "var(--stv-t3)", "--c-hair": "var(--stv-hair)", "--c-chip": "var(--stv-chip)", "--c-brand": "var(--stv-brand)" }}>
                  {mode === "streak" ? <StreakList items={streakItems} value={streakPeer} onPick={setStreakPeer} t={t} /> : null}
                  {mode === "badge" ? (badges ? <BadgeGrid items={badges} value={badgeId} onPick={setBadgeId} copy={copy} t={t} /> : <span className="stv-spin" style={{ display: "inline-block" }} />) : null}
                  {mode === "now" ? <NowList now={now} t={t} /> : null}
                </div>
                <div className="stv-sh-foot">
                  <span className="stv-aud" style={{ color: "var(--stv-t2)" }}><IcUsers size={14} weight="fill" />{t("stov.c.audience")} · {t("stov.c.hours")}</span>
                  <button type="button" className="stv-share" onClick={share} disabled={!ready} data-testid="stv-share">{t("stov.c.share")}</button>
                </div>
              </div>
            ) : null}
            {errText ? <div className="stv-cerr" role="alert" style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 170px)" }}>{errText}</div> : null}
            {fileInput}
            {confirmEl}
          </div>
        </div>
      </OverlayPortal>
    );
  }

  // ---- desktop ---------------------------------------------------------------------------------
  return (
    <OverlayPortal>
      <div
        ref={rootRef}
        tabIndex={-1}
        className="stv-root stv-scrim stv-cmp"
        role="dialog"
        aria-modal="true"
        aria-label={t("stov.c.title")}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="stv-base" style={{ "--kw": `${lay.kw}px`, "--kh": `${lay.kh}px`, "--kx": `${lay.kx}px`, "--kt": `${lay.kt}px` }}>
          <div className="stv-chead">
            <button type="button" className="stv-cx" onClick={requestClose} aria-label={t("stov.c.close")}><IcX size={20} weight="bold" /></button>
            <h2>{t("stov.c.title")}</h2>
          </div>
          <div
            ref={canvasRef}
            className={`stv-canvas${drop ? " is-drop" : ""}`}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget || e.target.classList?.contains("stv-c-media")) setCapSel(false);
            }}
          >
            {canvasBody}
          </div>
          <div className="stv-ctools" role="toolbar" aria-orientation="vertical">
            {tools.map(({ k, Ic, on, disabled }) => (
              <button key={k} type="button" className={`stv-ctool${toolOn(k) ? " on" : ""}`} onClick={on} disabled={disabled} aria-pressed={toolOn(k)} data-testid={`stv-tool-${k}`}>
                <span><Ic size={22} weight={k === "streak" || k === "badge" || k === "color" ? "fill" : "regular"} /></span>
                {t(`stov.c.tool.${k}`)}
              </button>
            ))}
          </div>
          {panel ? <div className="stv-cpanel stv-glass" data-testid="stv-panel">{panel}</div> : null}
          <div className="stv-cmodes" role="tablist">
            {modes.map((m) => <button key={m.k} type="button" role="tab" aria-selected={m.on} className={m.on ? "on" : ""} onClick={m.go} data-testid={`stv-mode-${m.k}`}>{m.label}</button>)}
          </div>
          <div className="stv-cshare">
            <span className="stv-aud"><IcUsers size={15} weight="fill" />{t("stov.c.audience")} · {t("stov.c.hours")}</span>
            <button type="button" className="stv-share" onClick={share} disabled={!canShare} data-testid="stv-share">
              {t("stov.c.share")}
              <IcRight size={16} weight="bold" />
            </button>
          </div>
          {errText ? <div className="stv-cerr" role="alert">{errText}</div> : null}
          {fileInput}
          {confirmEl}
        </div>
      </div>
    </OverlayPortal>
  );
}

