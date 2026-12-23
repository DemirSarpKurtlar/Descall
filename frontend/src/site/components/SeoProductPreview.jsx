import { IconMic, IconMonitor } from "../icons";
import Deddy from "./Deddy";
import { PREVIEW_SIZES, previewAvifSrcset, previewSrcset } from "../seo/featureGroups.js";

const SHOTS = {
  chat: { src: "brand/previews/02-dm.webp", width: 1440, height: 900 },
  servers: { src: "brand/previews/06-server.webp", width: 1440, height: 900 },
  call: { src: "brand/previews/09-server-voice.webp", width: 1440, height: 900 },
  friends: { src: "brand/previews/11-friends.webp", width: 1440, height: 900 },
};

/**
 * Approved desktop app screenshot inside the public glass device frame.
 * `frame="flat"` is the servers panel; the home hero tilts and floats chips.
 */
export default function SeoProductPreview({
  caption = "Descall chat, with servers and a voice channel in the same window",
  mode = "chat",
  frame = "tilt",
  chips = false,
  priority = false,
  chipScreen = "Screen share",
  chipVoice = "Voice · Lobby",
  deddy = null,
}) {
  const kind = SHOTS[mode] ? mode : "chat";
  const shot = SHOTS[kind];
  const src = `${import.meta.env.BASE_URL}${shot.src}`;
  const tilted = frame !== "flat";

  return (
    <figure className={`seo-product-preview seo-pp-is-${kind}${tilted ? " is-tilt" : " is-flat"}`}>
      <div className="seo-device-wrap">
        {tilted ? <div className="seo-device-halo" aria-hidden /> : null}
        <div className="seo-device">
          <div className="seo-device-scr">
            <picture>
              <source type="image/avif" srcSet={previewAvifSrcset(src)} sizes={PREVIEW_SIZES} />
              <img
                src={src}
                srcSet={previewSrcset(src)}
                sizes={PREVIEW_SIZES}
                alt={caption}
                width={shot.width}
                height={shot.height}
                decoding="async"
                loading={priority ? "eager" : "lazy"}
              />
            </picture>
          </div>
        </div>
        {deddy ? <Deddy pose={deddy.pose} place={deddy.place} /> : null}
        {chips ? (
          <>
            <div className="seo-float-chip is-voice">
              <span className="seo-float-ico is-green" aria-hidden>
                <IconMic size={16} />
              </span>
              {chipVoice}
            </div>
            <div className="seo-float-chip is-share">
              <span className="seo-float-ico is-blue" aria-hidden>
                <IconMonitor size={16} />
              </span>
              {chipScreen}
            </div>
          </>
        ) : null}
      </div>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
