/**
 * Small Doğum günü pieces used across the app (draft B): the cake badge on a friend's avatar,
 * the gold ring around the chat header avatar, the "Doğum günü" header chip and the gold
 * "Bugün doğum günü" DM row preview. Each reads only its own friend from the store, so a change
 * re-renders just the rows it touches, and each renders nothing on any other day.
 */
import { lazy, Suspense, useId, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { Cake, Gift } from "../ui/Icon.jsx";
import { useBirthdayToday } from "../../lib/birthdays/store.js";
import { CakeBadge } from "./BirthdayArt.jsx";
import "../../styles/birthday.css";

export function BirthdayAvatarBadge({ userId }) {
  const today = useBirthdayToday(userId);
  return today ? <CakeBadge /> : null;
}

/** Gold ring drawn around an avatar box (the parent is position: relative). */
export function BirthdayHeaderRing({ userId }) {
  const today = useBirthdayToday(userId);
  const id = useId().replace(/[:]/g, "");
  if (!today) return null;
  return (
    <svg className="bday-hring" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`h${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFE39A" />
          <stop offset="0.3333" stopColor="#FFB648" />
          <stop offset="0.6667" stopColor="#FF7A6B" />
          <stop offset="1" stopColor="#FFD36E" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="23" fill="none" stroke={`url(#h${id})`} strokeWidth="2" opacity=".28" style={{ filter: "blur(2px)" }} />
      <circle cx="24" cy="24" r="23" fill="none" stroke={`url(#h${id})`} strokeWidth="2" />
    </svg>
  );
}

export function BirthdayChip({ userId, iconOnly = false }) {
  const { t } = useLocale();
  const today = useBirthdayToday(userId);
  if (!today) return null;
  return (
    <span className={`bday-chip${iconOnly ? " is-icon" : ""}`} role="img" aria-label={t("bday.ringAria")} title={t("bday.chip")} data-testid="bday-chip">
      <Cake size={13} aria-hidden="true" />
      {iconOnly ? null : <span>{t("bday.chip")}</span>}
    </span>
  );
}

/** The DM row preview on the friend's birthday ("Bugün doğum günü", gold), else `children`. */
export function BirthdayRowPreview({ userId, className, children }) {
  const { t } = useLocale();
  const today = useBirthdayToday(userId);
  if (!today) return children;
  return <span className={`${className || ""} bday-dms`.trim()}>{t("bday.dm.today")}</span>;
}

const GiftSheetHost = lazy(() => import("./BirthdayDmCard.jsx").then((m) => ({ default: m.BirthdayGiftSheetHost })));

/** Composer button on a friend's birthday (draft: Gift next to Smiley and Mic). */
export function BirthdayGiftButton({ userId }) {
  const { t } = useLocale();
  const today = useBirthdayToday(userId);
  const [open, setOpen] = useState(false);
  if (!today) return null;
  return (
    <>
      <button type="button" className="composer-action-btn bday-composer-gift" onClick={() => setOpen(true)} title={t("bday.card.pick")} aria-label={t("bday.card.pick")} data-testid="bday-composer-gift">
        <Gift size={22} aria-hidden="true" />
      </button>
      {open ? (
        <Suspense fallback={null}>
          <GiftSheetHost ownerId={userId} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
