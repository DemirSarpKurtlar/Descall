/**
 * Buy / preview dialog of the desktop Store (draft A .a-dlg): before / after on the left
 * (the real profile card, chat line or voice tile wearing the item), price lines, balance
 * after, "Satın alınca hemen kuşan", refund note and Hediye et / Vazgeç / Satın al on the
 * right. Insufficient balance turns the main button into "DesCoin kazan". Owned items open
 * the same dialog as a preview with Kuşan / Çıkar.
 * Portaled (OverlayPortal), focus trapped (useModalFocus), scrim + card in the overlay.css /
 * frost.css lists (.dst-scrim, .dst-dlg).
 */
import { useId, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Gift, Info, Tag, Undo2, Wallet, X } from "../ui/Icon.jsx";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus.js";
import Shop2Art, { useItemLabels, useItemName } from "../shop2/Shop2Art.jsx";
import { S2ChatMessage, S2JoinSound, S2ProfileCard, S2VoiceTile } from "../shop2/Shop2Preview.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format.js";
import { composeTryOnUser, localText } from "../../lib/shop2Logic.js";
import { STORE_EQUIP_FIELD, balanceAfter, priceParts, storeCategoryVisible, wornIn } from "../../lib/deskStore.js";
import { Coin } from "./DeskStoreParts.jsx";

/** Which preview shows an item best on the left side. */
function previewKind(category) {
  if (category === "chat_bubble" || category === "typing_flare") return "chat";
  if (category === "voice_tile" || category === "join_sound") return "voice";
  if (category === "theme" || category === "call_overlay" || category === "reaction_burst") return "art";
  return "card";
}

function Preview({ kind, user, item, me }) {
  const { t } = useLocale();
  if (kind === "chat") return <S2ChatMessage user={user} text={t("dstore.hero.chat")} />;
  if (kind === "voice") return <S2VoiceTile user={user} size="md" joined={item?.category === "join_sound" ? { who: t("shop2.sample.joined", { name: user?.displayName || user?.username || "" }), sound: "" } : null} />;
  if (kind === "art") return <Shop2Art item={item} size="card" me={me} fit />;
  return <S2ProfileCard user={user} compact={false} about={false} />;
}

/**
 * target: { kind: "item", entry, mode: "buy" | "preview" } or { kind: "set", slide, detail }.
 * balance: number|null. busy: purchase in flight.
 */
export default function DeskStoreDialog({ target, me, balance, busy, refundMinutes = 10, giftEnabled = true, onClose, onBuy, onEquip, onGift, onEarn }) {
  const { t, locale } = useLocale();
  const nameOf = useItemName();
  const labelsOf = useItemLabels();
  const ref = useRef(null);
  const titleId = useId();
  const isSet = target?.kind === "set";
  const entry = isSet ? null : target?.entry;
  const owned = !isSet && Boolean(entry?.owned);
  const [side, setSide] = useState("after");
  const [equip, setEquip] = useState(true);
  useModalFocus(Boolean(target), ref, { allowTextFocus: false });

  const item = isSet ? target.slide.cover : entry?.item;
  const category = item?.category;
  // The sound being sold (a join sound, or the join sound piece of a set) gets the Ayarlar >
  // Mağaza player (JoinSoundPreview -> previewJoinSound). The store had no player at all, so
  // sound items could not be heard before buying (owner report, 16 Dec 2026).
  const joinItem = isSet
    ? (target?.detail?.pieces || []).find((p) => p?.item?.category === "join_sound")?.item || null
    : category === "join_sound" ? item : null;
  const canEquip = isSet || Boolean(STORE_EQUIP_FIELD[category]);
  const worn = !isSet && canEquip ? wornIn(me, category) : null;

  const afterUser = useMemo(() => {
    if (!target) return me;
    if (isSet) {
      const map = {};
      for (const p of target.detail?.pieces || []) if (p?.item && storeCategoryVisible(p.item.category)) map[p.item.category] = p.item;
      return composeTryOnUser(me, map);
    }
    return composeTryOnUser(me, { [category]: item });
  }, [target, isSet, me, category, item]);

  if (!target) return null;

  const kind = isSet ? "card" : previewKind(category);
  const shown = side === "before" && kind !== "art" ? me : afterUser;
  const pp = isSet ? priceParts(target.slide.pay, target.slide.sum) : priceParts(entry.price, entry.base);
  const bal = balanceAfter(balance, pp.price);
  const name = isSet ? localText(target.slide.name, locale) : nameOf(item);
  const labels = isSet ? null : labelsOf(item);
  const sub = isSet
    ? (target.slide.ownedCount > 0 ? t("dstore.dlg.setOwnedSub", { n: target.slide.ownedCount, total: target.slide.pieceCount }) : t("dstore.dlg.setSub", { n: target.slide.pieceCount }))
    : entry.setName
      ? t("dstore.dlg.itemSubSet", { cat: labels.category, rarity: labels.rarity, set: localText(entry.setName, locale) })
      : t("dstore.dlg.itemSub", { cat: labels.category, rarity: labels.rarity });
  const fmt = (n) => formatNumber(n, locale);
  const title = owned ? t("dstore.dlg.ownedTitle") : t("dstore.dlg.title");
  const giftOff = !giftEnabled || (isSet && target.slide.rateClosed);

  return (
    <OverlayPortal>
      <div
        className="dst-scrim"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !busy) onClose();
        }}
      >
        <div
          ref={ref}
          className="dst-dlg"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-store-dialog={isSet ? "set" : owned ? "owned" : "buy"}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <div className="dst-dlg-l">
            {kind !== "art" ? (
              <span className="dst-seg" role="tablist" aria-label={t("dstore.dlg.note")}>
                <button type="button" role="tab" aria-selected={side === "before"} className={`dst-seg-b${side === "before" ? " is-on" : ""}`} onClick={() => setSide("before")}>{t("dstore.dlg.before")}</button>
                <button type="button" role="tab" aria-selected={side === "after"} className={`dst-seg-b${side === "after" ? " is-on" : ""}`} onClick={() => setSide("after")}>{t("dstore.dlg.after")}</button>
              </span>
            ) : null}
            <div data-store-preview={side} className={kind === "chat" || kind === "voice" ? "dst-pv-stage" : undefined}>
              <Preview kind={kind} user={shown} item={item} me={me} />
            </div>
            {joinItem ? (
              <div className="dst-pv-sound" data-store-sound={joinItem.id}>
                <S2JoinSound key={joinItem.id} item={joinItem} />
              </div>
            ) : null}
            <div className="dst-note"><Info size={14} className="dst-ic" />{t("dstore.dlg.note")}</div>
          </div>
          <div className="dst-dlg-r">
            <div className="dst-dlg-h">
              <h2 id={titleId}>{title}</h2>
              <button type="button" className="dst-ibtn" onClick={onClose} disabled={busy} aria-label={t("dstore.dlg.close")}><X size={18} /></button>
            </div>
            <div className="dst-it">
              <span className="dst-thumb"><Shop2Art item={item} size="card" me={me} /></span>
              <div className="dst-it-tx">
                <b>{name}</b>
                <small>{sub}</small>
              </div>
            </div>
            {owned ? (
              <>
                {entry.equipped ? <span className="dst-wearing"><Check size={15} weight="bold" />{t("dstore.dlg.wearing")}</span> : null}
                <div className="dst-dlg-f">
                  <span className="dst-grow" />
                  <button type="button" className="dst-btn is-gho" onClick={onClose} disabled={busy}>{t("dstore.dlg.cancel")}</button>
                  {canEquip ? (
                    <button type="button" className="dst-btn is-pri" disabled={busy} onClick={() => onEquip(entry, !entry.equipped)}>
                      {entry.equipped ? t("dstore.dlg.unequip") : t("dstore.dlg.equip")}
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <div className="dst-lines">
                  <div className="dst-kv">{t("dstore.dlg.price")}<b><Coin />{fmt(pp.base)}</b></div>
                  {pp.off > 0 ? <div className="dst-kv is-minus">{t("dstore.dlg.discount", { n: pp.pct })}<b>−{fmt(pp.off)}</b></div> : null}
                  <div className="dst-kv is-tot">{t("dstore.dlg.total")}<b><Coin lg />{fmt(pp.price)}</b></div>
                </div>
                {bal.before != null ? (
                  <div className={`dst-bal${bal.enough ? "" : " is-short"}`} data-store-balance={bal.enough ? "ok" : "short"}>
                    {bal.enough ? <Tag size={15} className="dst-ic" /> : <Wallet size={15} className="dst-ic" />}
                    {t("dstore.dlg.balance")}<b>{fmt(bal.before)}</b>
                    {bal.enough ? <><ArrowRight size={14} className="dst-ic" /><b>{fmt(bal.after)}</b></> : null}
                    <span className="dst-grow" />
                    <small>{bal.enough ? t("dstore.dlg.enough") : t("dstore.dlg.short", { n: fmt(bal.short) })}</small>
                  </div>
                ) : null}
                {canEquip ? (
                  <button type="button" className="dst-opt" role="checkbox" aria-checked={equip} onClick={() => setEquip((v) => !v)} disabled={busy}>
                    <span className={`dst-cbx${equip ? " is-on" : ""}`} aria-hidden="true">{equip ? <Check size={12} weight="bold" /> : null}</span>
                    <span>
                      {t("dstore.dlg.equipNow")}
                      <small>{worn ? t("dstore.dlg.keeps", { name: nameOf(worn) }) : isSet ? t("dstore.dlg.setSub", { n: target.slide.pieceCount }) : t("dstore.dlg.nothingWorn")}</small>
                    </span>
                  </button>
                ) : null}
                <div className="dst-note"><Undo2 size={14} className="dst-ic" />{t("dstore.dlg.refund", { n: refundMinutes })}</div>
                <div className="dst-dlg-f">
                  {!giftOff ? (
                    <button type="button" className="dst-btn is-gho" onClick={() => onGift(target)} disabled={busy}><Gift size={15} />{t("dstore.dlg.gift")}</button>
                  ) : null}
                  <span className="dst-grow" />
                  <button type="button" className="dst-btn is-gho" onClick={onClose} disabled={busy}>{t("dstore.dlg.cancel")}</button>
                  {bal.enough ? (
                    <button type="button" className="dst-btn is-pri" data-store-confirm="" disabled={busy} aria-busy={busy || undefined} onClick={() => onBuy(target, { equip: canEquip && equip })}>
                      {busy ? t("dstore.dlg.buying") : <>{t("dstore.dlg.buy")} <Coin /> {fmt(pp.price)}</>}
                    </button>
                  ) : (
                    <button type="button" className="dst-btn is-pri" data-store-earn="" onClick={onEarn}>
                      <Wallet size={15} />{t("dstore.dlg.earnMore")}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
