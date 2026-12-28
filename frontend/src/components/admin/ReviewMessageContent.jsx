import { BarChart3, Cake, Download, FileText, Gamepad2, Info, LayoutGrid, Mic, Sparkles, Sticker, Users } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format.js";
import { usePrivateMediaUrl } from "../../lib/privateMediaUrls.js";
import { stickerPreviewText } from "../../lib/descallStickers.js";
import CallSummaryBubble from "../chat/CallSummaryBubble.jsx";
import VoiceMessagePlayer from "../chat/VoiceMessagePlayer.jsx";
import { PokeHandIcon } from "../streaks/StreakIcons.jsx";
import { reviewContent } from "./reviewMessageModel.js";
import "../../styles/admin-review.css";

/**
 * One message of a conversation opened through the reason dialog (DM / group inceleme): the
 * call card, the photo / GIF / video, a playable voice note, the file by its name, and words for
 * everything else. What it is comes from reviewContent(); nothing here fetches anything by itself.
 */

function formatSize(bytes, locale) {
  const mb = bytes >= 1024 * 1024;
  return formatNumber(mb ? bytes / (1024 * 1024) : Math.max(1, Math.round(bytes / 1024)), locale, { style: "unit", unit: mb ? "megabyte" : "kilobyte", unitDisplay: "short", maximumFractionDigits: mb ? 1 : 0 });
}

function Line({ icon: Icon, children }) {
  return <p className="arvw-line"><Icon size={16} /> <span>{children}</span></p>;
}

function Media({ c, t, locale }) {
  const { url, onMediaError } = usePrivateMediaUrl(c.url);
  if (c.type === "video") return <video className="arvw-media" src={url} controls preload="metadata" aria-label={t("arvw.video")} onError={onMediaError} />;
  if (c.type === "voice") return <div className="arvw-voice"><VoiceMessagePlayer audioUrl={url} duration={c.seconds} /></div>;
  if (c.type === "file") {
    return (
      <a className="arvw-file" href={url} target="_blank" rel="noreferrer noopener">
        <FileText size={20} />
        <span className="arvw-file-meta">
          <strong>{c.name || (c.ext ? t("arvw.fileExt", { ext: c.ext }) : t("arvw.file"))}</strong>
          <small>{[c.name && c.ext, c.size ? formatSize(c.size, locale) : ""].filter(Boolean).join(" · ") || t("arvw.open")}</small>
        </span>
        <Download size={16} />
      </a>
    );
  }
  const label = t(c.type === "gif" ? "arvw.gif" : "arvw.image");
  return (
    <a className="arvw-media" href={url} target="_blank" rel="noreferrer noopener" title={t("arvw.open")}>
      <img src={url} alt={label} onError={onMediaError} />
      {c.type === "gif" ? <span className="arvw-badge">GIF</span> : null}
    </a>
  );
}

const MEDIA_TYPES = new Set(["image", "gif", "video", "voice", "file"]);

export default function ReviewMessageContent({ message }) {
  const { t, locale } = useLocale();
  const c = reviewContent(message);
  const text = c.text ? <p>{stickerPreviewText(c.text, t)}</p> : null;

  if (MEDIA_TYPES.has(c.type)) {
    const what = c.type === "voice" ? t("admin.dmKindVoice") : t(`arvw.${c.type}`);
    return (
      <>
        {c.gone ? <Line icon={c.type === "voice" ? Mic : FileText}>{t("arvw.gone", { what })}</Line> : <Media c={c} t={t} locale={locale} />}
        {text}
      </>
    );
  }
  switch (c.type) {
    case "call":
      return <CallSummaryBubble summary={c.summary} />;
    case "sticker":
      return <img className="arvw-sticker" src={c.sticker.src} alt={t(c.sticker.label)} title={t(c.sticker.label)} />;
    case "serverSticker":
      return <Line icon={Sticker}>{t("arvw.sticker")} :{c.name}:</Line>;
    case "poke":
      return <><Line icon={PokeHandIcon}>{t("arvw.poke")}</Line>{text}</>;
    case "birthday":
      return <><Line icon={Cake}>{t("arvw.birthday")}</Line>{text}</>;
    case "poll":
      return <><Line icon={BarChart3}>{t("arvw.poll")}</Line>{text}</>;
    case "game":
      return <><Line icon={Gamepad2}>{t("arvw.game", { name: c.game ? t(`cgm.kind.${c.game}`) : "-" })}</Line>{text}</>;
    case "card":
      return <><Line icon={LayoutGrid}>{t("arvw.card")}</Line>{text}</>;
    case "story":
      return <><Line icon={Sparkles}>{t(`arvw.${c.label}`, { reaction: c.reaction })}</Line>{text}</>;
    case "member":
      return <Line icon={Users}>{c.removed ? t("arvw.memberRemoved", { name: c.actor, target: c.target || "-" }) : t("arvw.memberLeft", { name: c.actor })}</Line>;
    case "system":
      return <><Line icon={Info}>{t("arvw.system")}</Line>{text}</>;
    case "unknown":
      return <><Line icon={Info}>{t("arvw.unknown", { type: c.mediaType })}</Line>{text}</>;
    case "noText":
      return <Line icon={Info}>{t("arvw.noText")}</Line>;
    default:
      return text;
  }
}
