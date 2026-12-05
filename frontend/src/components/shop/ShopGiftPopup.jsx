import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Gift, X } from "../ui/Icon.jsx";
import RippleButton from "../ui/RippleButton";
import { equipShopItem } from "../../api/shop";
import { useLocale, useT } from "../../context/LocaleContext";
import { localizedShopItemName } from "../../lib/shopItemI18n.js";
import { countryCode, countryName, flagEmoji, isCountryItem } from "../../lib/countryFlags";
import OverlayPortal from "../ui/OverlayPortal";
import useModalFocus from "../../hooks/useModalFocus";
import { useToast } from "../../context/ToastContext";

/* Category names come from shop2.cat.* (7 languages). The old English phrase map had no
   translation for Country, Name Effect, Avatar Effect and Chat Bubble Skin, and knew nothing of
   the Market 2.0 voice tiles and join sounds, so those gifts read in English or as "Item". */
export function giftCategoryKey(category) {
  const c = String(category || "");
  return /^[a-z_]+$/.test(c) && c ? `shop2.cat.${c}` : "shop2.cat.other";
}

function categoryLabel(t, category) {
  const key = giftCategoryKey(category);
  const label = t(key);
  return label && label !== key ? label : t("shop2.cat.other");
}

/**
 * Full-screen celebratory popup shown when an admin gifts a user a shop
 * item, e.g. via /api/admin/shop/gift. Renders the gifted item's preview,
 * the sender, and their optional note, with a one-tap equip action.
 */
export default function ShopGiftPopup({ gift, onDismiss, onEquipped }) {
  const t = useT();
  const { locale } = useLocale();
  const { toast } = useToast();
  const [equipping, setEquipping] = useState(false);
  const [equipped, setEquipped] = useState(false);
  const titleId = useId();
  const cardRef = useRef(null);
  // Tab stays in the popup while it is open.
  useModalFocus(Boolean(gift), cardRef, { delay: 80 });
  // A real dialog, like the DesCoin gift popup: Escape closes it.
  useEffect(() => {
    if (!gift) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onDismiss?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [gift, onDismiss]);

  if (!gift) return null;
  const { item, message, from } = gift;
  const itemName = isCountryItem(item)
    ? `${flagEmoji(countryCode(item))} ${countryName(item, locale)}`.trim()
    : localizedShopItemName(item, locale);

  const handleEquip = async () => {
    if (!item?.id || !item?.category) return;
    setEquipping(true);
    try {
      await equipShopItem(item.category, item.id);
      setEquipped(true);
      onEquipped?.(item);
    } catch (_) {
      // The item stays in the inventory; say so instead of failing silently.
      toast(t("Could not equip the gift. You can equip it later from the Shop."), "error");
    } finally {
      setEquipping(false);
    }
  };

  return (
    <OverlayPortal>
    <AnimatePresence>
      <motion.div
        className="shop-gift-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      >
        <motion.div
          ref={cardRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="shop-gift-card"
          initial={{ opacity: 0, scale: 0.85, y: 30 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 20 }}
          transition={{ type: "spring", damping: 20, stiffness: 260 }}
        >
          <button className="shop-gift-close" onClick={onDismiss} aria-label={t("Close")}>
            <X size={18} />
          </button>

          <div className="shop-gift-icon">
            <Gift size={28} />
          </div>

          <h3 id={titleId}>{t("You received a gift!")}</h3>
          <p className="shop-gift-from">
            {t("{name} sent you", { name: from?.username || t("Descall staff") })}
          </p>

          {item?.preview_url && (
            <div className={`shop-gift-preview shop-gift-preview-${item.category}`}>
              <img src={item.preview_url} alt={itemName} />
            </div>
          )}

          <div className="shop-gift-item-name">{itemName}</div>
          <div className="shop-gift-item-category">{categoryLabel(t, item?.category)}</div>

          {message && <p className="shop-gift-message">“{message}”</p>}

          <div className="shop-gift-actions">
            <RippleButton
              className="btn-primary"
              onClick={handleEquip}
              disabled={equipping || equipped}
            >
              {equipped ? t("Equipped") : equipping ? t("Applying…") : t("Equip now")}
            </RippleButton>
            <button type="button" className="us-link-btn" onClick={onDismiss}>
              {t("Maybe later")}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
    </OverlayPortal>
  );
}
