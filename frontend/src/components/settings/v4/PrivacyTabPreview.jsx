/**
 * Ayarlar › Gizlilik, "Başkaları ne görüyor": what a friend, a server member or anyone else
 * sees of the person right now. Every line comes from previewFor() in
 * backend/lib/privacyRules.mjs, the module the server applies, so the preview never shows
 * something the server would hide (or the other way round).
 */
import { Avatar } from "../../ui/Avatar";
import StatusBadge from "../../ui/StatusBadge";
import AdminBadge from "../../social/AdminBadge";
import PremiumBadge from "../../../premium/PremiumBadge.jsx";
import { artUrl } from "../../../lib/stillArt.js";
import { cssUrl } from "../../../lib/cssUrl";
import { profileCardModel, effectRoom } from "../../../lib/settingsProfileCard";
import { formatMessageClock, intlLocaleTag } from "../../../lib/datetime";
import { activityIconKind, activityTitle, activityVerbKey, formatDuration, minutesSince } from "../../../lib/privacyTab";
import { useLocale } from "../../../context/LocaleContext";
import { S4gSeg } from "./PrivacyTabParts";
import {
  Check,
  Clock,
  Code,
  Eye,
  EyeOff,
  Gamepad2,
  Globe,
  LayoutGrid,
  MessageSquare,
  Music,
  Smile,
} from "../../ui/Icon.jsx";

const AV = 56;

const ITEM_ICON = { game: Gamepad2, app: LayoutGrid, browser: Globe, usage: Clock, seen: Check, typing: MessageSquare };
const ITEM_LABEL = {
  game: "s4g.item.game",
  app: "s4g.item.app",
  browser: "s4g.item.browser",
  usage: "s4g.item.usage",
  seen: "s4g.item.seen",
  typing: "s4g.item.typing",
};
const STATE_TEXT = {
  hidden: "s4g.pv.stateHidden",
  invisible: "s4g.pv.stateInvisible",
  excluded: "s4g.pv.stateExcluded",
  off: "s4g.pv.stateOff",
  none: "s4g.pv.stateNone",
};

function ActivityGlyph({ kind }) {
  const Icon = kind === "game" ? Gamepad2 : kind === "browser" ? Globe : kind === "music" ? Music : kind === "dev" ? Code : kind === "status" ? Smile : LayoutGrid;
  return <Icon size={20} weight="bold" />;
}

function sinceText(t, startedAt) {
  if (!startedAt) return t("s4g.since.now");
  const m = minutesSince(startedAt);
  if (m < 1) return t("s4g.since.now");
  if (m < 60) return t("s4g.since.m", { m });
  return t("s4g.since.hm", { h: Math.floor(m / 60), m: m % 60 });
}

export default function PrivacyTabPreview({ me, avatarUrl, isAdmin, status, preview, viewer, onViewer, startedAt }) {
  const { t, locale } = useLocale();
  const model = profileCardModel(me, { status, isAdmin, fallbackName: t("User") });
  const user = { ...me, avatarUrl: avatarUrl || me?.avatarUrl };
  const p = preview;
  const usageToday = p.usage && p.usage.todaySec >= 60 ? p.usage.todaySec : 0;
  const showUsageBlock = !p.activity && Boolean(p.usage);
  const kicker = p.activity ? t(activityVerbKey(p.activity)) : "";
  const seenTime = formatMessageClock(new Date(), intlLocaleTag(locale));

  return (
    <section className="s4g-card s4g-pv" aria-labelledby="s4g-pv-title" data-testid="s4g-preview">
      <div className="s4g-pv-h">
        <h3 id="s4g-pv-title">{t("s4g.pv.title")}</h3>
        <span className="s4g-live">
          <i aria-hidden="true" />
          {t("s4g.pv.live")}
        </span>
      </div>
      <S4gSeg
        className="s4g-pv-seg"
        label={t("s4g.pv.viewerLabel")}
        value={viewer}
        onChange={onViewer}
        testId="s4g-viewer"
        options={[
          { value: "friend", label: t("s4g.pv.friend") },
          { value: "server", label: t("s4g.pv.server") },
          { value: "other", label: t("s4g.pv.other") },
        ]}
      />
      <div className="s4g-stage" aria-live="polite">
        <div
          className="s4g-mini-ban"
          aria-hidden="true"
          style={{ background: model.bannerUrl ? `${cssUrl(artUrl(model.bannerUrl))} center/cover no-repeat` : model.bannerFallback }}
        />
        <div className="s4g-mini-b" style={{ "--s4g-av": `${AV}px`, "--s4g-room": `${effectRoom(AV)}px` }}>
          <div className="s4g-mini-av">
            <Avatar name={model.display} size={AV} user={user} animate="hover" />
            {model.status ? <StatusBadge status={model.status} user={me} /> : null}
          </div>
          <div className="s4g-mini-n">
            <span className="s4g-mini-name">{model.display}</span>
            <AdminBadge user={me} variant="inline" />
            <PremiumBadge user={me} variant="inline" />
          </div>
          <div className="s4g-mini-hd" data-testid="s4g-pv-handle">
            {model.handle}
            {p.activity && usageToday ? <> · {t("s4g.usageToday", { time: formatDuration(usageToday, t) })}</> : null}
          </div>
          {p.activity ? (
            <div className="s4g-actv" data-testid="s4g-pv-activity" data-state="shown">
              <span className={`s4g-actv-ap is-${activityIconKind(p.activity)}`} aria-hidden="true">
                <ActivityGlyph kind={activityIconKind(p.activity)} />
              </span>
              <span className="s4g-actv-t">
                <span className="s4g-k">{kicker}</span>
                <b>{activityTitle(p.activity)}</b>
                <small>{sinceText(t, startedAt)}</small>
              </span>
            </div>
          ) : showUsageBlock ? (
            <div className="s4g-actv" data-testid="s4g-pv-activity" data-state="usage">
              <span className="s4g-actv-ap is-usage" aria-hidden="true">
                <Clock size={20} weight="bold" />
              </span>
              <span className="s4g-actv-t">
                <span className="s4g-k">{t("s4g.pv.usageKicker")}</span>
                <b>{t("s4g.pv.today", { time: formatDuration(p.usage.todaySec, t) })}</b>
                <small>{t("s4g.pv.week", { time: formatDuration(p.usage.weekSec, t) })}</small>
              </span>
            </div>
          ) : (
            <div className="s4g-actv is-empty" data-testid="s4g-pv-activity" data-state={p.activityState}>
              <span className="s4g-actv-ap is-empty" aria-hidden="true">
                {p.activityState === "none" ? <LayoutGrid size={18} /> : <EyeOff size={18} />}
              </span>
              <span className="s4g-actv-t">
                <small>{t(STATE_TEXT[p.activityState] || STATE_TEXT.none, { name: activityTitle(p.rawActivity) })}</small>
              </span>
            </div>
          )}
        </div>
        {p.canMessage ? (
          <div className="s4g-chat" data-testid="s4g-pv-chat">
            <div className="s4g-bub is-in">{t("s4g.pv.msgIn")}</div>
            <div className="s4g-bub is-me">{t("s4g.pv.msgOut")}</div>
            {p.seen ? (
              <div className="s4g-seen" data-testid="s4g-pv-seen">
                <Check size={13} aria-hidden="true" />
                {t("msg4.seen.at", { time: seenTime })}
              </div>
            ) : null}
            {p.typing ? (
              <div className="s4g-typing" data-testid="s4g-pv-typing">
                <i aria-hidden="true">
                  <b />
                  <b />
                  <b />
                </i>
                {t("{name} is typing", { name: model.display })}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="s4g-chat is-none" data-testid="s4g-pv-chat">
            <small>{t("s4g.pv.cantMessage")}</small>
          </div>
        )}
      </div>
      <ul className="s4g-legend" data-testid="s4g-pv-legend">
        {p.items.map((item) => {
          const Icon = ITEM_ICON[item.key];
          return (
            <li key={item.key} className="s4g-lgr" data-key={item.key} data-visible={item.visible ? "1" : "0"}>
              <Icon size={15} aria-hidden="true" />
              <span>{t(ITEM_LABEL[item.key])}</span>
              <em className={item.visible ? "is-y" : "is-n"}>
                {item.visible ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
                {item.visible ? t("s4g.pv.visible") : t("s4g.pv.hidden")}
              </em>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
