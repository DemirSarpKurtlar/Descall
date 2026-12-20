/**
 * "Yılını paylaş" (draft A shareSheet): preview of the card, Video / Görsel, Descall hikâyem
 * (posted as an in-app story through the stories upload queue), Instagram Hikâyesi, TikTok,
 * Kaydet, Diğer (system share sheet on phones, download on desktop), Sohbete gönder (the card
 * image into the forward sheet), the two toggles (friends' names on, server names off) and the
 * privacy line.
 *
 * Its own layer in document.body (OverlayPortal) above the player, with its own full-window scrim
 * (.dyr-sh-scrim, in the overlay.css lists): the card sits over the story frame at the player's
 * scale like the draft's in-phone sheet, but it is no longer inside the player's screen, so the
 * engine's tap / hold handlers, its clipped and scaled stage and the slide's buttons can never
 * take its clicks, and useModalFocus makes the player inert while it is open (Tab stays here,
 * Esc closes the sheet and the story stays open).
 *
 * The files are made on the device (lib/storyEncode.js with the year card renderer), once per
 * toggle state, as soon as the sheet opens: the PNG first (a moment), then the video. While the
 * video is being made only the five targets wait, and only in "Video" (they need the finished
 * file, and a share needs a fresh tap); Görsel, the targets in Görsel, Sohbete gönder (the PNG),
 * the toggles and the close button work at once. An encoder that stops making progress for
 * STALL_MS is given up: the image is shared instead.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import { useLocale } from "../../context/LocaleContext";
import { encodeStory, prepareStoryAssets, renderStoryPng } from "../../lib/storyEncode.js";
import { downloadBlob, shareFiles, shareMode } from "../../lib/storyShareOut.js";
import { startStoryUpload } from "../../lib/stories/upload.js";
import { openForwardSheet } from "../../lib/forwardMessage.js";
import { uploadFile } from "../../api/media.js";
import { showToast } from "../../lib/toastBus.js";
import { markYear } from "../../lib/yearRecap/store.js";
import { av, createCardDom, ic, markGlyph, scaled, CARD_W, CARD_H, STAGE_W, STAGE_H } from "./yearEngine.js";

export const STALL_MS = 20000;

function Raw({ html, className, tag = "span" }) {
  const Tag = tag;
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

class Stalled extends Error {
  constructor() {
    super("encoder stalled");
    this.name = "Stalled";
  }
}

/** Where the card goes: over the story frame, at the player's scale (k). */
function useFrameBox(frameRef, k) {
  const measure = () => {
    const r = frameRef?.current?.getBoundingClientRect?.();
    if (!r || !r.width) return null;
    return { left: r.left, top: r.top, k: r.width / STAGE_W };
  };
  const [box, setBox] = useState(measure);
  useLayoutEffect(() => {
    setBox(measure());
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setBox(measure()));
    };
    window.addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);
  return box || { left: 0, top: 0, k: k || 1 };
}

export default function YearShareSheet({ scene, deck, showNames, showServers, onNames, onServers, inviteLabel, hasServers, onClose, onLeave, frameRef, k, phone = false }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState("video");
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState("");
  // key -> { image } once the PNG is made, then { image, video, videoExt } (video null = none).
  const [made, setMade] = useState({});
  const rootRef = useRef(null);
  const pvRef = useRef(null);
  const images = useRef(new Map());
  const closing = useRef(false);
  const box = useFrameBox(frameRef, k);

  useEffect(() => {
    const id = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Focus moves into the sheet, Tab stays in it, the player behind is inert until it closes.
  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current?.querySelector(".sh-h button") });

  // Preview: the DOM card at its last frame, 112 px wide (draft cardStill(theme, 112)).
  useEffect(() => {
    const el = pvRef.current;
    if (!el || !scene) return;
    const c = createCardDom(scene);
    c.upd(c.dur);
    el.innerHTML = "";
    el.appendChild(scaled(c.el, CARD_W, CARD_H, 112 / CARD_W));
  }, [scene]);

  const key = `${showNames ? 1 : 0}${showServers ? 1 : 0}`;
  const cur = made[key] || null;
  const videoDone = Boolean(cur && "video" in cur);
  const preparing = !videoDone;

  // Make this toggle state's files as soon as it is shown (PNG first, then the video).
  useEffect(() => {
    if (!scene || made[key]?.video !== undefined) return undefined;
    const ac = new AbortController();
    let last = Date.now();
    let stallTimer = 0;
    setProgress(0);
    const imageP = (async () => {
      const assets = await prepareStoryAssets(scene);
      const image = await renderStoryPng(scene, assets);
      return { assets, image };
    })();
    images.current.set(key, imageP.then((x) => x.image, () => null));
    (async () => {
      let base;
      try {
        base = await imageP;
      } catch {
        images.current.delete(key);
        if (!ac.signal.aborted) setMade((m) => ({ ...m, [key]: { image: null, video: null } }));
        return;
      }
      if (ac.signal.aborted) return;
      setMade((m) => ({ ...m, [key]: { ...(m[key] || {}), image: base.image } }));
      // e2e hook (descallYear.e2e.cjs): hold the video step to check the sheet while it waits.
      if (typeof window !== "undefined" && window.__descallYearShareHold) await window.__descallYearShareHold;
      if (ac.signal.aborted) return;
      last = Date.now();
      const stall = new Promise((_, reject) => {
        stallTimer = setInterval(() => {
          if (Date.now() - last > STALL_MS) reject(new Stalled());
        }, 1000);
      });
      let out = null;
      try {
        out = await Promise.race([
          encodeStory(scene, { assets: base.assets, signal: ac.signal, onProgress: (p) => { last = Date.now(); setProgress(p); } }),
          stall,
        ]);
      } catch (err) {
        if (err?.name === "AbortError" || ac.signal.aborted) return;
        ac.abort();
        out = null;
      } finally {
        clearInterval(stallTimer);
      }
      setMade((m) => ({ ...m, [key]: { image: base.image, video: out?.video || null, videoExt: out?.videoExt || null } }));
    })();
    return () => {
      clearInterval(stallTimer);
      ac.abort();
    };
    // `made` is read only to skip a state that is already done.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, scene]);

  const name = (ext) => `descall-yilin-${scene?.year || 2026}.${ext}`;
  async function imageFor() {
    if (cur?.image) return cur.image;
    const p = images.current.get(key);
    const img = p ? await p : null;
    if (!img) throw new Error("no image");
    return img;
  }
  async function pick() {
    if (format === "video" && cur?.video) return { blob: cur.video, name: name(cur.videoExt || "mp4"), kind: "video" };
    return { blob: await imageFor(), name: name("png"), kind: "image" };
  }

  async function run(action) {
    if (busy || !scene) return;
    if (action !== "chat" && format === "video" && !videoDone) return;
    setBusy(action);
    setMsg("");
    try {
      if (action === "chat") {
        const image = await imageFor();
        const up = await uploadFile(new File([image], name("png"), { type: "image/png" }));
        onLeave?.();
        openForwardSheet({ id: `year-${scene.year}`, text: "", plain: true, mediaUrl: up.url, mediaType: up.mediaType || "image", mimeType: up.mimeType || "image/png", size: up.size, originalName: up.originalName || name("png") });
        return;
      }
      const f = await pick();
      const onlyImage = format === "video" && f.kind !== "video";
      if (action === "descall") {
        const file = new File([f.blob], f.name, { type: f.blob.type || (f.kind === "video" ? "video/mp4" : "image/png") });
        const started = startStoryUpload({ file, filename: f.name, meta: { kind: f.kind === "video" ? "video" : "photo", body: { year: true } }, mediaKind: f.kind === "video" ? "video" : "photo" });
        if (!started) throw new Error("busy");
        void markYear("shared");
        showToast(t("dyr.shPosted"), "success");
        onClose?.();
        return;
      }
      const mode = shareMode();
      if (action === "save" && mode === "download") {
        downloadBlob(f.blob, f.name);
        setMsg(onlyImage ? t("dyr.shImageOnly") : t("dyr.shSaved"));
        return;
      }
      if (mode === "download") {
        downloadBlob(f.blob, f.name);
        setMsg(t("dyr.shDesktopHint"));
        return;
      }
      const r = await shareFiles([{ blob: f.blob, name: f.name }], { title: t("dyr.brand") });
      if (r === "unsupported") {
        downloadBlob(f.blob, f.name);
        setMsg(t("dyr.shDesktopHint"));
      } else setMsg(onlyImage ? t("dyr.shImageOnly") : "");
    } catch (err) {
      if (err?.name !== "AbortError") setMsg(t("dyr.shFailed"));
    } finally {
      setBusy(null);
    }
  }

  const targets = [
    { id: "descall", cls: "pri", icon: markGlyph(22, "#fff"), label: t("dyr.shDescall") },
    { id: "instagram", icon: ic("Camera", 22), label: t("dyr.shInstagram") },
    { id: "tiktok", icon: ic("MusicNote", 22), label: t("dyr.shTiktok") },
    { id: "save", icon: ic("DownloadSimple", 22), label: t("dyr.shSave") },
    { id: "other", icon: ic("ShareNetwork", 22), label: t("dyr.shOther") },
  ];
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    setOpen(false);
    setTimeout(() => onClose?.(), 320);
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    // Space / arrows belong to the sheet's own controls, never to the story behind it.
    e.stopPropagation();
  };
  const waiting = format === "video" && preparing;
  const noVideo = videoDone && !cur?.video;
  const avatars = (deck?.friends || []).map((f) => av({ name: showNames ? f.raw : "?", url: showNames ? f.avatarUrl : null, hue: f.hue }, 26)).join("");
  return (
    <OverlayPortal>
      <div
        ref={rootRef}
        className={`dyr dyr-shv${open ? " open" : ""}${phone ? " is-phone" : ""}`}
        data-testid="dyr-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t("dyr.shTitle")}
        tabIndex={-1}
        onKeyDown={onKey}
      >
        <div className="dyr-sh-scrim" onClick={close} aria-hidden="true" />
        <div className="dyr-shbox" style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${STAGE_W}px`, height: `${STAGE_H}px`, transform: `scale(${box.k})` }}>
          <div className="sh-card">
            <i className="sh-grab" />
            <div className="sh-h">
              <span>
                <b>{t("dyr.shTitle")}</b>
                <small>{t("dyr.shSub")}</small>
              </span>
              <button type="button" onClick={close} aria-label={t("dyr.close")} data-testid="dyr-sheet-close" dangerouslySetInnerHTML={{ __html: ic("X", 16) }} />
            </div>
            <div className="sh-prev">
              <div className="sh-pv" ref={pvRef} />
              <div className="sh-seg" role="radiogroup" aria-label={t("dyr.shTitle")}>
                <button type="button" role="radio" aria-checked={format === "video"} className={format === "video" ? "on" : ""} onClick={() => setFormat("video")} data-testid="dyr-format-video">
                  <Raw html={ic("Play", 12)} tag="i" />
                  {t("dyr.shVideo")}
                </button>
                <button type="button" role="radio" aria-checked={format === "image"} className={format === "image" ? "on" : ""} onClick={() => setFormat("image")} data-testid="dyr-format-image">
                  {t("dyr.shImage")}
                </button>
              </div>
            </div>
            <div className="sh-tg">
              {targets.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className={`${x.cls || ""}${busy === x.id ? " is-busy" : ""}`}
                  disabled={waiting}
                  aria-busy={busy === x.id || undefined}
                  aria-describedby={waiting ? "dyr-sh-wait" : undefined}
                  onClick={() => run(x.id)}
                  data-testid={`dyr-share-${x.id}`}
                >
                  <Raw html={x.icon} tag="span" className="sh-ic" />
                  <small>{x.label}</small>
                </button>
              ))}
            </div>
            <button type="button" className={`sh-send${busy === "chat" ? " is-busy" : ""}`} aria-busy={busy === "chat" || undefined} onClick={() => run("chat")} data-testid="dyr-share-chat">
              <span>
                <Raw html={ic("PaperPlaneTilt", 17)} />
                {t("dyr.shChat")}
              </span>
              <Raw tag="i" html={avatars} />
            </button>
            <button type="button" className="sh-opt" role="switch" aria-checked={showNames} onClick={() => onNames?.(!showNames)} data-testid="dyr-opt-names">
              <span>{t("dyr.shNames")}</span>
              <i className={`tg${showNames ? " on" : ""}`} />
            </button>
            <button type="button" className="sh-opt" role="switch" aria-checked={showServers} disabled={!hasServers} onClick={() => onServers?.(!showServers)} data-testid="dyr-opt-servers">
              <span>{t("dyr.shServers")}</span>
              <i className={`tg${showServers ? " on" : ""}`} />
            </button>
            {preparing ? (
              <div className="sh-prep" data-testid="dyr-sheet-preparing">
                <div className="sh-prog" aria-hidden="true">
                  <b style={{ transform: `scaleX(${Math.max(0.02, progress)})` }} />
                </div>
                <b className="sh-prep-l">{t("dyr.shPreparing")}</b>
                {waiting ? <small id="dyr-sh-wait">{t("dyr.shWaitHint")}</small> : null}
              </div>
            ) : null}
            <div className="sh-msg" role="status" aria-live="polite">{msg || (noVideo && format === "video" ? t("dyr.shNoVideo") : "")}</div>
            <p className="sh-foot">
              <Raw html={ic("Lock", 13)} />
              <span>{t("dyr.shFoot", { url: inviteLabel })}</span>
            </p>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
