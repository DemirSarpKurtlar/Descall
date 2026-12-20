/**
 * The in-DM birthday card (draft B "Kutlama kartı", screen 1): shown once a day in the chat with
 * a friend whose visible birthday is today. Desktop: gold ring + title, who celebrated, "Kutlama
 * kartı gönder" / "Kendin yaz", three gift tiles from the sender's current Market 2.0 offer (the
 * birthday person does not own them) and "Mağazada tümü". Phone: the same card with stacked
 * buttons ("Hediye seç" opens a sheet with the three gifts).
 *
 * Gifts open the Market 2.0 gift composer with the item and the friend already picked
 * (requestShop2Focus({ kind: "gift" }) + Ayarlar › Mağaza).
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLocale } from "../../context/LocaleContext";
import { Avatar } from "../ui/Avatar";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { Check, Confetti as ConfettiIcon, Gift, Pencil, X } from "../ui/Icon.jsx";
import { formatDate, formatNumber } from "../../i18n/format.js";
import { dayMonthLabel, celebratedLine, GIFT_CAT_KEYS, nameVars } from "../../lib/birthdays/model.js";
import { loadBirthdayToday, onBirthdayTodayChange, peekBirthdayToday, sendCard } from "../../lib/birthdays/store.js";
import { requestShop2Focus } from "../../lib/shop2Look.js";
import { focusComposerForReply } from "../../lib/composerFocus.js";
import { showToast } from "../../lib/toastBus.js";
import useModalFocus from "../../hooks/useModalFocus.js";
import { Balloons, Confetti, GoldRing } from "./BirthdayArt.jsx";
import Shop2Art, { useItemName } from "../shop2/Shop2Art.jsx";
import "../../styles/shop2-ui.css";
import "../../styles/birthday.css";


function useToday(ownerId) {
  const [data, setData] = useState(() => (ownerId ? peekBirthdayToday(ownerId) : null));
  useEffect(() => {
    if (!ownerId) return undefined;
    let live = true;
    loadBirthdayToday(ownerId).then((d) => live && setData(d)).catch(() => live && setData(null));
    const off = onBirthdayTodayChange((id) => {
      if (String(id) === String(ownerId)) setData(peekBirthdayToday(ownerId));
    });
    return () => {
      live = false;
      off();
    };
  }, [ownerId]);
  return data;
}

function Coin({ n, locale }) {
  return (
    <span className="bday-coin">
      <i aria-hidden="true" />
      {formatNumber(n, locale)}
    </span>
  );
}

function GiftTile({ g, owner, onPick }) {
  const { t, locale } = useLocale();
  const itemName = useItemName();
  const name = itemName(g.item);
  const cat = GIFT_CAT_KEYS[g.item?.category] ? t(GIFT_CAT_KEYS[g.item.category]) : t(`shop2.cat.${g.item?.category || "other"}`);
  return (
    <button type="button" className="bday-gift" onClick={() => onPick(g)} aria-label={t("bday.card.giftAria", { item: name, price: g.price })} data-testid="bday-gift">
      <span className="bday-gift-art">
        <Shop2Art item={g.item} size="tile" me={owner} fit />
      </span>
      <b>{name}</b>
      <span className="bday-gift-pr">
        <span>{cat}</span>
        <Coin n={g.price} locale={locale} />
      </span>
    </button>
  );
}

function GiftSheet({ data, onClose, onPick }) {
  const { t, locale } = useLocale();
  const ref = useRef(null);
  useModalFocus(true, ref, { allowTextFocus: false });
  const name = data.user.displayName;
  return (
    <OverlayPortal>
      <div className="bday-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="bday-sheet bday-gift-sheet" role="dialog" aria-modal="true" aria-label={t("bday.sheet.gifts", nameVars(name, locale))} ref={ref} tabIndex={-1} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
          <div className="bday-grab" aria-hidden="true" />
          <div className="bday-sheet-hd">
            <b>{t("bday.sheet.gifts", nameVars(name, locale))}</b>
            <button type="button" className="bday-x" onClick={onClose} aria-label={t("bday.sheet.close")}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="bday-gifts is-sheet">
            {data.gifts.map((g) => (
              <GiftTile key={g.item.id} g={g} owner={data.user} onPick={onPick} />
            ))}
          </div>
          <p className="bday-note">
            <Gift size={14} aria-hidden="true" />
            {t("bday.card.giftNote", nameVars(name, locale))}
          </p>
        </div>
      </div>
    </OverlayPortal>
  );
}

/** Composer gift button: the same three gifts in a sheet (loads the card data on open). */
export function BirthdayGiftSheetHost({ ownerId, onClose }) {
  const navigate = useNavigate();
  const data = useToday(ownerId);
  if (!data || !data.user || !data.gifts?.length) return null;
  const pick = (g) => {
    onClose();
    requestShop2Focus({ kind: "gift", ref: g.item.id, target: { item: g.item, price: g.price, toUserId: ownerId } });
    navigate("/settings/shop");
  };
  return <GiftSheet data={data} onClose={onClose} onPick={pick} />;
}

export default function BirthdayDmCard({ ownerId, phone = false }) {
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const data = useToday(ownerId);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);
  if (!data || !data.user) return null;
  const name = data.user.displayName || data.user.username;
  const date = dayMonthLabel(data.birthday, locale, formatDate);
  const [whoKey, whoVars] = celebratedLine(data.named, data.celebrated);
  const sent = Boolean(data.sent?.card);

  const send = async () => {
    if (busy || sent) return;
    setBusy(true);
    try {
      await sendCard(ownerId);
    } catch (err) {
      const code = err?.code || "";
      showToast(code === "already_sent" ? t("bday.err.already") : code === "not_found" ? t("bday.err.gone") : t("bday.err.generic"), "error");
    } finally {
      setBusy(false);
    }
  };
  const pick = (g) => {
    setSheet(false);
    requestShop2Focus({ kind: "gift", ref: g.item.id, target: { item: g.item, price: g.price, toUserId: ownerId } });
    navigate("/settings/shop");
  };
  const write = () => focusComposerForReply();
  const people = (data.people || []).slice(0, phone ? 3 : 4);

  return (
    <div className={`bday-card${phone ? " is-phone" : ""}`} role="group" aria-label={t("bday.card.title", nameVars(name, locale))} data-testid="bday-card">
      <Confetti width={phone ? 360 : 560} height={phone ? 260 : 360} count={phone ? 40 : 60} seed={phone ? 11 : 7} className="bday-cf bday-cf-card" />
      <Balloons at={phone ? "phone" : "card"} />
      <div className="bday-card-top">
        <GoldRing outer={phone ? 64 : 82} stroke={phone ? 4 : 5}>
          <Avatar name={name} size={phone ? 50 : 64} user={data.user} />
        </GoldRing>
        <div className="bday-card-tx">
          <h3>{t("bday.card.title", nameVars(name, locale))}</h3>
          {!phone ? <div className="bday-card-s">{t("bday.card.sub", { date })}</div> : null}
        </div>
      </div>
      <div className="bday-who">
        {people.length ? (
          <span className="bday-stk" aria-hidden="true">
            {people.map((u) => (
              <Avatar key={u.id} name={u.displayName} size={phone ? 22 : 26} user={u} />
            ))}
          </span>
        ) : null}
        <span>{phone && data.celebrated > 0 ? t("bday.card.count", { n: data.celebrated }) : t(whoKey, whoVars)}</span>
      </div>
      <div className="bday-ac">
        <button type="button" className={`bday-btn is-gold${sent ? " is-done" : ""}`} onClick={send} disabled={busy || sent} aria-busy={busy || undefined} data-testid="bday-send">
          {sent ? <Check size={16} aria-hidden="true" /> : <ConfettiIcon size={16} aria-hidden="true" />}
          {sent ? t("bday.card.sent") : t("bday.card.send")}
        </button>
        {phone ? (
          data.gifts?.length ? (
            <button type="button" className="bday-btn is-ghost" onClick={() => setSheet(true)} data-testid="bday-pick">
              <Gift size={16} aria-hidden="true" />
              {t("bday.card.pick")}
            </button>
          ) : null
        ) : (
          <button type="button" className="bday-btn is-ghost" onClick={write}>
            <Pencil size={16} aria-hidden="true" />
            {t("bday.card.write")}
          </button>
        )}
      </div>
      {!phone && data.gifts?.length ? (
        <>
          <div className="bday-gifts">
            {data.gifts.map((g) => (
              <GiftTile key={g.item.id} g={g} owner={data.user} onPick={pick} />
            ))}
          </div>
          <div className="bday-card-ft">
            <span className="bday-note">
              <Gift size={14} aria-hidden="true" />
              {t("bday.card.giftNote", nameVars(name, locale))}
            </span>
            <button type="button" className="bday-link" onClick={() => navigate("/store")}>
              {t("bday.card.storeAll")}
            </button>
          </div>
        </>
      ) : null}
      {sheet ? <GiftSheet data={data} onClose={() => setSheet(false)} onPick={pick} /> : null}
    </div>
  );
}
