/**
 * "Doğum günleri" section of the desktop home column (draft B screen 1): today first (gold row
 * with "Kutla"), then the next ones with a bell (reminder on / off), "Tümü" shows every visible
 * birthday. On the person's own birthday the section is the single "Bugün senin günün" row that
 * opens the owner page (screen 2). Renders nothing when nobody's birthday is visible.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLocale } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import { Bell, BellOff, ChevronRight, Confetti } from "../ui/Icon.jsx";
import { formatDate } from "../../i18n/format.js";
import { directPath } from "../../lib/appRoutes.js";
import { dayMonthLabel, rowLine, sectionRows } from "../../lib/birthdays/model.js";
import { openBirthdayOwnerPage, toggleBirthdayMute, useBirthdayFeed } from "../../lib/birthdays/store.js";
import { showToast } from "../../lib/toastBus.js";
import { CakeBadge } from "./BirthdayArt.jsx";
import "../../styles/birthday.css";

export function OwnerTodayRow({ me, className = "" }) {
  const { t } = useLocale();
  if (!me?.today) return null;
  return (
    <button type="button" className={`bday-today ${className}`.trim()} onClick={() => openBirthdayOwnerPage()} data-testid="bday-owner-row">
      <span className="bday-tile is-gold" aria-hidden="true">
        <Confetti size={19} />
      </span>
      <span className="bday-t">
        <b>{t("bday.owner.row")}</b>
        <small>{t("bday.owner.rowSub", { n: me.celebrated || 0, g: me.gifts || 0 })}</small>
      </span>
      <ChevronRight size={15} weight="bold" className="bday-caret" aria-hidden="true" />
    </button>
  );
}

export default function DeskBirthdaySection() {
  const { t, locale } = useLocale();
  const feed = useBirthdayFeed();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  if (!feed.ready) return null;
  if (feed.me?.today) return <OwnerTodayRow me={feed.me} />;
  const all = feed.friends || [];
  if (!all.length) return null;
  const rows = sectionRows(all, { expanded });
  const mute = (f) => {
    toggleBirthdayMute(f.user.id).catch(() => showToast(t("bday.err.generic"), "error"));
  };
  return (
    <section className="bday-sec" aria-labelledby="bday-sec-title" data-testid="bday-section">
      <div className="bday-shd">
        <span id="bday-sec-title">{t("bday.sec.title")}</span>
        {all.length > rows.length || expanded ? (
          <button type="button" className="bday-all" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
            {expanded ? t("bday.sec.less") : t("bday.sec.all")}
          </button>
        ) : (
          <span className="bday-all is-static" aria-hidden="true">{t("bday.sec.all")}</span>
        )}
      </div>
      <div className="bday-rows">
        {rows.map((f) => {
          const name = f.user.displayName || f.user.username;
          const date = dayMonthLabel(f.birthday, locale, formatDate);
          const [key, vars] = rowLine(f.birthday, { celebrated: f.celebrated || 0, date });
          const line = key ? t(key, vars) : date;
          const today = f.birthday.today;
          const open = () => f.user.username && navigate(directPath(f.user.username));
          return (
            <div key={f.user.id} className={`bday-row${today ? " is-today" : ""}`} data-testid={today ? "bday-row-today" : "bday-row"}>
              <button type="button" className="bday-row-main" onClick={open}>
                <span className="bday-av">
                  <Avatar name={name} size={32} user={f.user} />
                  {today ? <CakeBadge /> : null}
                </span>
                <span className="bday-t">
                  <b>{name}</b>
                  <small>{line}</small>
                </span>
              </button>
              {today ? (
                <button type="button" className="bday-btn is-gold is-sm" onClick={open} data-testid="bday-celebrate">
                  {t("bday.row.celebrate")}
                </button>
              ) : (
                <button
                  type="button"
                  className={`bday-bell${f.birthday.daysUntil <= 7 ? " is-near" : ""}${f.muted ? " is-off" : ""}`}
                  onClick={() => mute(f)}
                  aria-pressed={!f.muted}
                  aria-label={f.muted ? t("bday.row.bellOn", { name }) : t("bday.row.bellOff", { name })}
                  title={f.muted ? t("bday.row.bellOn", { name }) : t("bday.row.bellOff", { name })}
                >
                  {f.muted ? <BellOff size={16} aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
