/**
 * Descall Yılın entry points (draft A themeA bannerDesk / bannerPhone / ring / deskNotif):
 *   <YearBanner variant="desk|phone" />  aurora card under Mağaza (desk) / under the story strip (phone)
 *   <YearRingCell size />                 "Yılın" ring at the start of the phone story strip
 *   <YearNotice />                        bottom-right card on desktop until the story was seen
 * All of them read lib/yearRecap/store.js and render nothing until a recap is ready.
 */
import { memo, useMemo } from "react";
import { useLocale } from "../../context/LocaleContext";
import { bannerNumbers, buildDeck, entryState } from "../../lib/yearRecap/model.js";
import { dismissedLocally, markYear, openYearRecap, useYearRecap } from "../../lib/yearRecap/store.js";
import { ic, markGlyph, markTile } from "./yearArt.js";
import "../../styles/descall-year.css";

const BLOBS = ["#587AF6", "#9a7bff", "#ff7cb5"];

function Raw({ html, tag = "span", className }) {
  const Tag = tag;
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

function useEntry() {
  const { view } = useYearRecap();
  const { t, locale } = useLocale();
  const st = entryState(view, { dismissedLocal: dismissedLocally() });
  const nums = useMemo(() => (st.ring ? bannerNumbers(buildDeck(view, { t, locale })) : null), [view, t, locale, st.ring]);
  return { view, st, nums, t };
}

export const YearBanner = memo(function YearBanner({ variant = "desk" }) {
  const { st, nums, t } = useEntry();
  if (!st.banner || !nums) return null;
  const phone = variant === "phone";
  const line = phone ? t("dyr.bannerPhone", { n: nums.minutes }) : t("dyr.bannerDesk", { frames: nums.frames, min: nums.playMinutes });
  const open = () => openYearRecap({ from: "banner" });
  return (
    <div className={`dyr dyr-banner${phone ? " is-phone" : ""}`} data-testid={`dyr-banner-${variant}`}>
      <div
        className={`ay-b${phone ? " ph" : ""}`}
        role="button"
        tabIndex={0}
        aria-label={`${t("dyr.bannerK")} 2026. ${line}`}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        }}
      >
        {BLOBS.map((c, i) => <i key={c} style={{ "--c": c, "--i": i }} />)}
        <div className="ay-in">
          <span className="ay-k">
            <Raw html={markGlyph(14, "#fff")} />
            {t("dyr.bannerK")}
          </span>
          <b>2026</b>
          <p>{line}</p>
          <span className="ay-btn">
            <Raw html={ic("Play", 13)} />
            {t("dyr.bannerWatch")}
          </span>
          {phone ? (
            <button
              type="button"
              className="ay-x"
              aria-label={t("dyr.bannerClose")}
              onClick={(e) => {
                e.stopPropagation();
                void markYear("dismissed");
              }}
              onKeyDown={(e) => e.stopPropagation()}
              data-testid="dyr-banner-close"
            >
              <Raw html={ic("X", 14)} />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
});

export const YearRingCell = memo(function YearRingCell({ size = 62 }) {
  const { st, t } = useEntry();
  if (!st.ring) return null;
  return (
    <div role="listitem" className="sto-strip-cell">
      <button
        type="button"
        className="dyr dyr-ringbtn"
        style={{ width: Math.max(62, size + 4) }}
        onClick={() => openYearRecap({ from: "ring" })}
        aria-label={t("dyr.ringAria", { year: 2026 })}
        data-testid="dyr-ring"
      >
        <i className={`dyr-ring${st.ringSeen ? " is-seen" : ""}`} style={{ width: size, height: size }}>
          <b>26</b>
        </i>
        <small>{t("dyr.ring")}</small>
      </button>
    </div>
  );
});

export function YearNotice({ onLater }) {
  const { view, st, nums, t } = useEntry();
  if (!st.notice || !nums) return null;
  return (
    <div className="dyr dyr-notice" role="status" aria-live="polite" data-testid="dyr-notice">
      <div className="ay-n gl">
        <Raw html={markTile(40)} />
        <div>
          <b>{t("dyr.noticeTitle")}</b>
          <p>{t("dyr.noticeBody", { year: view?.year || 2026, frames: nums.frames })}</p>
          <span>
            <em className="pri" role="button" tabIndex={0} onClick={() => openYearRecap({ from: "notice" })} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && openYearRecap({ from: "notice" })} data-testid="dyr-notice-watch">{t("dyr.noticeWatch")}</em>
            <em role="button" tabIndex={0} onClick={() => onLater?.()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onLater?.()}>{t("dyr.noticeLater")}</em>
          </span>
        </div>
      </div>
    </div>
  );
}
