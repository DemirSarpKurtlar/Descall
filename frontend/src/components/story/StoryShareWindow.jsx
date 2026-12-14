// "Seri ve rozet hikâyesi" share window (owner pick draft A "Gece camı", docs/design/story-share/).
// Desktop / tablet: a centred glass window (preview left, actions right); phones: a bottom
// sheet. The preview plays the story live on a canvas (lib/storyRender.js), once, and holds
// the final frame; the files (5 s 1080 x 1920 video + PNG) are made in the background as soon
// as the window opens (lib/storyEncode.js) with a progress ring. Reduce Motion: the preview is
// the still final frame (the exported video stays animated).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus.js";
import { Camera, Download, Image as ImageIcon, Info, Link2, Lock, MessageCircle, MusicNotes, Play, Share2, Video, X } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { FINAL_T, STORY, storyFileName } from "../../lib/storyShare.js";
import { createStoryRenderer } from "../../lib/storyRender.js";
import { encodeStory, prepareStoryAssets } from "../../lib/storyEncode.js";
import { downloadBlob, shareFiles, shareMode } from "../../lib/storyShareOut.js";
import { copyText } from "../../lib/copyText.js";
import "../../styles/story-share.css";

const reducedMotionNow = () => {
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) || document.documentElement.classList.contains("reduce-motion");
  } catch {
    return false;
  }
};

/** Live canvas preview: plays 0 -> 5 s once, then holds the final frame. */
function StoryPreview({ scene, assets, still, playKey, barRef, width }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !assets) return undefined;
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round((width * dpr * STORY.H) / STORY.W);
    const r = createStoryRenderer(scene, canvas, assets);
    // The progress line is set directly (no React render per frame).
    const bar = (t) => {
      if (barRef?.current) barRef.current.style.transform = `scaleX(${(t / FINAL_T).toFixed(3)})`;
    };
    if (still) {
      r.draw(FINAL_T);
      bar(FINAL_T);
      return undefined;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now) => {
      const t = Math.min(FINAL_T, (now - t0) / 1000);
      r.draw(t);
      bar(t);
      if (t < FINAL_T) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [scene, assets, still, playKey, width, barRef]);
  return <canvas ref={ref} className="sts-canvas" style={{ width, height: (width * STORY.H) / STORY.W }} />;
}

function Ring({ value }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <svg className="sts-ring" width="38" height="38" viewBox="0 0 38 38" aria-hidden="true">
      <circle cx="19" cy="19" r={r} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="4" />
      <circle cx="19" cy="19" r={r} fill="none" stroke="#587AF6" strokeWidth="4" strokeLinecap="round"
        strokeDasharray={`${(c * Math.max(0.02, value)).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 19 19)" />
    </svg>
  );
}

/**
 * `scene`: lib/storyShare.js streakScene / badgeScene. `meta`: { title, sub, phoneTitle,
 * phoneSub, privacy } (already translated). `onShareChat` adds "Sohbete gönder" (badges).
 */
export default function StoryShareWindow({ scene, meta, phone = false, onClose, onShareChat = null }) {
  const { t } = useLocale();
  const kind = scene.kind;
  const rootRef = useRef(null);
  useModalFocus(true, rootRef);
  const [assets, setAssets] = useState(null);
  const [files, setFiles] = useState(null);
  const [progress, setProgress] = useState(0);
  const [format, setFormat] = useState("video");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [playKey, setPlayKey] = useState(0);
  const barRef = useRef(null);
  const still = useMemo(reducedMotionNow, []);
  const waiters = useRef([]);
  const msgTimer = useRef(0);
  const mode = useMemo(() => shareMode(), []);

  // Make the files once, in the background, as soon as the window opens.
  useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    (async () => {
      const a = await prepareStoryAssets(scene);
      if (!alive) return;
      setAssets(a);
      try {
        const out = await encodeStory(scene, { assets: a, signal: ac.signal, onProgress: (p) => alive && setProgress(p) });
        if (!alive) return;
        setFiles(out);
        if (!out.video) setFormat("image");
        waiters.current.splice(0).forEach((fn) => fn(out));
      } catch {
        if (alive) setFiles({ video: null, image: null, path: "failed" });
      }
    })();
    return () => {
      alive = false;
      ac.abort();
      clearTimeout(msgTimer.current);
    };
  }, [scene]);

  const flash = useCallback((text) => {
    setMsg(text);
    clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setMsg(""), 7000);
  }, []);
  const ready = () => (files ? Promise.resolve(files) : new Promise((res) => waiters.current.push(res)));

  const videoOk = files ? Boolean(files.video) : true;
  const useVideo = format === "video" && videoOk;
  const pick = (f) => (format === "video" && f.video
    ? { blob: f.video, name: storyFileName(scene, f.videoExt) }
    : { blob: f.image, name: storyFileName(scene, "png") });

  const shareText = scene.invite?.url || "";
  const run = async (action) => {
    if (busy) return;
    // The link goes on the clipboard inside the tap (the Instagram "Bağlantı" sticker).
    if (action === "instagram" && shareText) await copyText(shareText);
    setBusy(true);
    try {
      const f = await ready();
      if (!f?.image) {
        flash(t("sts.failed"));
        return;
      }
      const one = pick(f);
      const both = [f.video && { blob: f.video, name: storyFileName(scene, f.videoExt) }, { blob: f.image, name: storyFileName(scene, "png") }].filter(Boolean);
      if (action === "save") {
        if (mode === "download") {
          both.forEach((x) => downloadBlob(x.blob, x.name));
          flash(t(f.video ? "sts.savedBoth" : "sts.savedImage"));
          return;
        }
        const r = await shareFiles(both, {});
        if (r === "needs-tap") flash(t("sts.needsTap"));
        else if (r === "unsupported") {
          both.forEach((x) => downloadBlob(x.blob, x.name));
          flash(t(f.video ? "sts.savedBoth" : "sts.savedImage"));
        }
        return;
      }
      if ((action === "instagram" || action === "tiktok") && mode === "download") {
        downloadBlob(one.blob, one.name);
        const isImg = one.blob.type === "image/png";
        flash(t(action === "instagram" ? (isImg ? "sts.desktopImageInstagram" : "sts.desktopInstagram") : (isImg ? "sts.desktopImageTiktok" : "sts.desktopTiktok")));
        return;
      }
      const r = await shareFiles([one], {});
      if (r === "needs-tap") flash(t("sts.needsTap"));
      else if (r === "unsupported") {
        downloadBlob(one.blob, one.name);
        flash(t("sts.noShareMenu"));
      } else if (r === "shared" && action === "instagram") flash(t("sts.copied"));
    } finally {
      setBusy(false);
    }
  };
  const copyLink = async () => flash(t((await copyText(shareText)) ? "sts.copied" : "sts.failed"));

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      onClose?.();
    }
  };
  // Esc also closes while focus is outside the window (after a download or a click on the page).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onDocKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (rootRef.current && rootRef.current.contains(e.target)) return;
      e.preventDefault();
      closeRef.current?.();
    };
    document.addEventListener("keydown", onDocKey);
    return () => document.removeEventListener("keydown", onDocKey);
  }, []);

  const encoding = !files;
  const imageOnly = files && !files.video;
  const saveSub = imageOnly ? "sts.actSaveSubImage" : files?.videoExt === "webm" ? "sts.actSaveSubWebm" : "sts.actSaveSub";
  const acts = [
    { id: "instagram", icon: Camera, label: t("sts.actInstagram"), sub: t(useVideo ? "sts.actInstagramSub" : "sts.actInstagramSubImage"), primary: true },
    { id: "tiktok", icon: MusicNotes, label: t("sts.actTiktok"), sub: t(useVideo ? "sts.actTiktokSub" : "sts.actTiktokSubImage") },
    { id: "save", icon: Download, label: t("sts.actSave"), sub: t(saveSub) },
    { id: "other", icon: Share2, label: t("sts.actOther"), sub: t("sts.actOtherSub") },
  ];
  if (onShareChat) acts.push({ id: "chat", icon: MessageCircle, label: t("sts.actChat"), sub: t("sts.actChatSub") });
  const act = (id) => (id === "chat" ? onShareChat?.() : run(id));

  const hintKey = phone ? "sts.hintPhone" : "sts.hint";
  const hintParts = String(t(hintKey, { sticker: "\u0000" })).split("\u0000");
  const hint = (
    <p className="sts-hint"><Info size={14} aria-hidden="true" />
      <span>{hintParts[0]}<b>{t("sts.sticker")}</b>{hintParts[1] || ""}</span>
    </p>
  );
  const status = encoding
    ? (progress >= 0.01 ? t("sts.preparingPct", { pct: Math.round(progress * 100) }) : t("sts.preparing"))
    : msg || (imageOnly ? t("sts.imageOnly") : "");

  const preview = (width) => (
    <div className="sts-pv" style={{ width }}>
      <div className="sts-prog" aria-hidden="true"><i ref={barRef} /></div>
      <button type="button" className="sts-chip5" onClick={() => setPlayKey((k) => k + 1)} aria-label={t("sts.replay")} disabled={still}>
        <Play size={12} weight="fill" aria-hidden="true" />{t("sts.seconds")}
      </button>
      {assets ? <StoryPreview scene={scene} assets={assets} still={still} playKey={playKey} barRef={barRef} width={width} /> : <div className="sts-canvas is-empty" style={{ width, height: (width * STORY.H) / STORY.W }} />}
      {encoding ? <div className="sts-enc" title={t("sts.preparing")}><Ring value={progress} /></div> : null}
    </div>
  );
  const seg = (
    <div className="sts-seg" role="radiogroup" aria-label={t("sts.format")}>
      <button type="button" role="radio" aria-checked={format === "video"} className={format === "video" ? "is-on" : ""} disabled={Boolean(imageOnly)} onClick={() => setFormat("video")}>
        <Video size={15} aria-hidden="true" />{t("sts.video")}
      </button>
      <button type="button" role="radio" aria-checked={format === "image"} className={format === "image" ? "is-on" : ""} onClick={() => setFormat("image")}>
        <ImageIcon size={15} aria-hidden="true" />{t("sts.image")}
      </button>
    </div>
  );
  const copyRow = (
    <div className="sts-copy">
      <span className="sts-url" translate="no">{scene.invite?.display}</span>
      <button type="button" className="sts-copy-btn" onClick={copyLink}><Link2 size={15} aria-hidden="true" />{t("sts.copy")}</button>
    </div>
  );
  const privacy = meta.privacy ? (
    <div className="sts-priv"><span className="sts-mini-av" aria-hidden="true">{scene.b?.initial}</span>{meta.privacy}</div>
  ) : null;
  const closeBtn = (
    <button type="button" className="sts-x" onClick={onClose} aria-label={t("sts.close")}><X size={16} /></button>
  );

  return (
    <OverlayPortal>
      <div className={`sts-root${phone ? " is-phone" : ""}`} data-testid="story-share">
        <div className="sts-scrim" onClick={onClose} aria-hidden="true" />
        <div
          ref={rootRef}
          className={`sts-win${phone ? " is-phone" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="sts-title"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          data-kind={kind}
          data-path={files?.path || "pending"}
        >
          {phone ? (
            <>
              <span className="sts-grab" aria-hidden="true" />
              <div className="sts-head">
                <div><h3 id="sts-title">{meta.phoneTitle}</h3><p className="sts-sub">{meta.phoneSub}</p></div>
                {closeBtn}
              </div>
              {privacy}
              <div className="sts-pv-wrap">{preview(150)}</div>
              {seg}
              <div className="sts-round">
                {acts.map((a) => (
                  <button key={a.id} type="button" className={`sts-rb${a.primary ? " is-pri" : ""}`} onClick={() => act(a.id)} data-act={a.id} disabled={busy && a.id !== "chat"}>
                    <span className="sts-rb-ic"><a.icon size={24} aria-hidden="true" /></span>
                    <span className="sts-rb-l">{a.label}</span>
                  </button>
                ))}
              </div>
              {copyRow}
              {hint}
              <p className="sts-status" role="status" aria-live="polite">{status}</p>
            </>
          ) : (
            <>
              <div className="sts-left">
                {preview(266)}
                {seg}
              </div>
              <div className="sts-right">
                {closeBtn}
                <h3 id="sts-title">{meta.title}</h3>
                <p className="sts-sub">{imageOnly && meta.subImage ? meta.subImage : meta.sub}</p>
                {privacy}
                <div className="sts-acts">
                  {acts.map((a) => (
                    <button key={a.id} type="button" className={`sts-act${a.primary ? " is-pri" : ""}`} onClick={() => act(a.id)} data-act={a.id} disabled={busy && a.id !== "chat"}>
                      <span className="sts-act-ic"><a.icon size={20} aria-hidden="true" /></span>
                      <span className="sts-act-t"><b>{a.label}</b><small>{a.sub}</small></span>
                    </button>
                  ))}
                </div>
                {copyRow}
                {hint}
                <p className="sts-status" role="status" aria-live="polite">{status}</p>
                <p className="sts-foot"><Lock size={13} aria-hidden="true" />{t(kind === "badge" ? "sts.footBadge" : "sts.footStreak")}</p>
              </div>
            </>
          )}
        </div>
      </div>
    </OverlayPortal>
  );
}
