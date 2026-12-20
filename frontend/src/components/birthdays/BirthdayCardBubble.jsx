/**
 * A sent "Kutlama kartı" (draft B, screen 1): a normal DM row (media_type birthday_card, the card
 * in reply_to.birthday, both made by the server) drawn as the warm gradient card with confetti:
 * "İyi ki doğdun Ayşe" + "Deniz bir kutlama kartı gönderdi" (desktop) / "Kutlama kartı" (phone).
 */
import { useLocale } from "../../context/LocaleContext";
import { cardOf } from "../../lib/birthdays/model.js";
import { resolveDisplayName } from "../../lib/userProfile";
import { Confetti } from "./BirthdayArt.jsx";
import "../../styles/birthday.css";

const CARD_CONFETTI = ["#ffe08a", "#ffffff", "#2b0b2e"];

export default function BirthdayCardBubble({ message, isOwn = false }) {
  const { t } = useLocale();
  const card = cardOf(message);
  const name = card?.name || "";
  const sender = resolveDisplayName(message?.from) || message?.from?.username || "";
  return (
    <div className={`bday-sent${isOwn ? " is-own" : ""}`} data-testid="bday-sent">
      <Confetti width={300} height={84} count={22} seed={13} colors={CARD_CONFETTI} className="bday-cf bday-cf-sent" />
      <b>{t("bday.sent.title", { name })}</b>
      <small className="bday-sent-by">{t("bday.sent.by", { name: sender })}</small>
      <small className="bday-sent-short">{t("bday.sent.short")}</small>
    </div>
  );
}
