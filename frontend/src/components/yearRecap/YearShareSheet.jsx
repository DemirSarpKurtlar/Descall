/**
 * "Yılını paylaş" (draft A shareSheet): opens inside the story stage. Preview of the card,
 * Video / Görsel, Descall hikâyem (posted as an in-app story through the stories upload queue),
 * Instagram Hikâyesi, TikTok, Kaydet, Diğer (system share sheet on phones, download on desktop),
 * Sohbete gönder (the card image into the forward sheet), the two toggles (friends' names on,
 * server names off) and the privacy line. The files are made on the device (lib/storyEncode.js
 * with the year card renderer), once per toggle state.
 */
import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { encodeStory } from "../../lib/storyEncode.js";
import { downloadBlob, shareFiles, shareMode } from "../../lib/storyShareOut.js";
import { startStoryUpload } from "../../lib/stories/upload.js";
import { openForwardSheet } from "../../lib/forwardMessage.js";
import { uploadFile } from "../../api/media.js";
import { showToast } from "../../lib/toastBus.js";
import { markYear } from "../../lib/yearRecap/store.js";
import { av, createCardDom, ic, markGlyph, scaled, CARD_W, CARD_H } from "./yearEngine.js";

function Raw({ html, className, tag = "span" }) {
  const Tag = tag;
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function YearShareSheet({ scene, deck, showNames, showServers, onNames, onServers, inviteLabel, hasServers, onClose, onLeave }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState("video");
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState("");
  const pvRef = useRef(null);
  const cache = useRef(new Map());
  const abortRef = useRef(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => setOpen(true));
    return () => {
      cancelAnimationFrame(id);
      abortRef.current?.abort();
    };
  }, []);

  // Preview: the DOM card at its last frame, 112 px wide (draft cardStill(theme, 112)).
  useEffect(() => {
    const box = pvRef.current;
    if (!box || !scene) return;
    const c = createCardDom(scene);
    c.upd(c.dur);
    box.innerHTML = "";
    box.appendChild(scaled(c.el, CARD_W, CARD_H, 112 / CARD_W));
  }, [scene]);

  const key = `${showNames ? 1 : 0}${showServers ? 1 : 0}`;
  async function files() {
    if (cache.current.has(key)) return cache.current.get(key);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setProgress(0);
    const out = await encodeStory(scene, { onProgress: (p) => setProgress(p), signal: ac.signal });
    cache.current.set(key, out);
    return out;
  }
  const name = (ext) => `descall-yilin-${scene?.year || 2026}.${ext}`;
  function pick(out) {
    if (format === "video" && out.video) return { blob: out.video, name: name(out.videoExt), kind: "video" };
    return { blob: out.image, name: name("png"), kind: "image" };
  }

  async function run(action) {
    if (busy || !scene) return;
    setBusy(action);
    setMsg(t("dyr.shPreparing"));
    try {
      const out = await files();
      const f = pick(out);
      const onlyImage = format === "video" && !out.video;
      if (action === "descall") {
        const file = new File([f.blob], f.name, { type: f.blob.type || (f.kind === "video" ? "video/mp4" : "image/png") });
        const started = startStoryUpload({ file, filename: f.name, meta: { kind: f.kind === "video" ? "video" : "photo", body: { year: true } }, mediaKind: f.kind === "video" ? "video" : "photo" });
        if (!started) throw new Error("busy");
        void markYear("shared");
        showToast(t("dyr.shPosted"), "success");
        onClose?.();
        return;
      }
      if (action === "chat") {
        const up = await uploadFile(new File([out.image], name("png"), { type: "image/png" }));
        onLeave?.();
        openForwardSheet({ id: `year-${scene.year}`, text: "", plain: true, mediaUrl: up.url, mediaType: up.mediaType || "image", mimeType: up.mimeType || "image/png", size: up.size, originalName: up.originalName || name("png") });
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
    setOpen(false);
    setTimeout(() => onClose?.(), 320);
  };
  const avatars = (deck?.friends || []).map((f) => av({ name: showNames ? f.raw : "?", url: showNames ? f.avatarUrl : null, hue: f.hue }, 26)).join("");
  const working = Boolean(busy);
  return (
    <div className={`sheet${open ? " open" : ""}`} data-testid="dyr-sheet" role="dialog" aria-label={t("dyr.shTitle")}>
      <div className="sh-scrim" onClick={close} aria-hidden="true" />
      <div className="sh-card" data-notap>
        <i className="sh-grab" />
        <div className="sh-h">
          <span>
            <b>{t("dyr.shTitle")}</b>
            <small>{t("dyr.shSub")}</small>
          </span>
          <button type="button" onClick={close} aria-label={t("dyr.close")} dangerouslySetInnerHTML={{ __html: ic("X", 16) }} />
        </div>
        <div className="sh-prev">
          <div className="sh-pv" ref={pvRef} />
          <div className="sh-seg" role="radiogroup">
            <button type="button" role="radio" aria-checked={format === "video"} className={format === "video" ? "on" : ""} onClick={() => setFormat("video")}>
              <Raw html={ic("Play", 12)} tag="i" />
              {t("dyr.shVideo")}
            </button>
            <button type="button" role="radio" aria-checked={format === "image"} className={format === "image" ? "on" : ""} onClick={() => setFormat("image")}>
              {t("dyr.shImage")}
            </button>
          </div>
        </div>
        <div className="sh-tg">
          {targets.map((x) => (
            <button key={x.id} type="button" className={`${x.cls || ""}${busy === x.id ? " is-busy" : ""}`} disabled={working} onClick={() => run(x.id)} data-testid={`dyr-share-${x.id}`}>
              <Raw html={x.icon} tag="span" className="sh-ic" />
              <small>{x.label}</small>
            </button>
          ))}
        </div>
        <button type="button" className="sh-send" disabled={working} onClick={() => run("chat")} data-testid="dyr-share-chat">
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
        {working ? (
          <div className="sh-prog" aria-hidden="true">
            <b style={{ transform: `scaleX(${Math.max(0.02, progress)})` }} />
          </div>
        ) : null}
        <div className="sh-msg" role="status" aria-live="polite">{msg}</div>
        <p className="sh-foot">
          <Raw html={ic("Lock", 13)} />
          <span>{t("dyr.shFoot", { url: inviteLabel })}</span>
        </p>
      </div>
    </div>
  );
}
