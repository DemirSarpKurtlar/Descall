/**
 * App-level birthday host (lazy, App.jsx): asks the privacy question once ("Doğum gününü kimler
 * görsün?") when the account has a date of birth and never answered, greets the birthday person
 * once per day per device ("Doğum günün kutlu olsun"), and on phones shows their celebration page
 * as a full-screen layer. Desktop shows that page inside the main area (ChatPanel).
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { Cake } from "../ui/Icon.jsx";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import { showToast } from "../../lib/toastBus.js";
import { resolveDisplayName } from "../../lib/userProfile";
import { shouldGreet } from "../../lib/birthdays/model.js";
import {
  closeBirthdayAsk,
  closeBirthdayOwnerPage,
  openBirthdayAsk,
  openBirthdayOwnerPage,
  refreshBirthdays,
  useBirthdayFeed,
  useBirthdayUi,
} from "../../lib/birthdays/store.js";

const BirthdayPrivacySheet = lazy(() => import("./BirthdayPrivacySheet.jsx"));
const BirthdayOwnerPage = lazy(() => import("./BirthdayOwnerPage.jsx"));

const storage = {
  get: (k) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => window.localStorage.setItem(k, v),
};

function usePhone() {
  const query = "(max-width: 768px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return Boolean(phone);
}

export default function BirthdayHost({ me, onNavigate }) {
  const { t } = useLocale();
  const feed = useBirthdayFeed();
  const ui = useBirthdayUi();
  const phone = usePhone();
  const layerRef = useRef(null);
  // Phone owner page: focus moves into the sheet, Tab stays inside, focus goes back on close.
  useModalFocus(Boolean(ui.owner && phone), layerRef);

  useEffect(() => {
    refreshBirthdays();
  }, []);

  // The privacy question: once, only with a stored date of birth and no saved answer.
  const needsAsk = Boolean(feed.ready && feed.me?.date && feed.settings && !feed.settings.asked);
  useEffect(() => {
    if (needsAsk) openBirthdayAsk();
  }, [needsAsk]);

  // "Doğum günün kutlu olsun": once per Istanbul day per device.
  const today = Boolean(feed.ready && feed.me?.date?.today && feed.settings?.visibility === "friends");
  useEffect(() => {
    if (!today || !me?.id || !feed.day) return;
    if (!shouldGreet(me.id, feed.day, storage)) return;
    const name = resolveDisplayName(me) || me.username || "";
    showToast(t("bday.toast.title", { name }), "info", {
      className: "is-bday",
      subtitle: t("bday.toast.sub"),
      leading: (
        <span className="bday-tile is-gold" aria-hidden="true">
          <Cake size={19} />
        </span>
      ),
      actionLabel: t("bday.toast.open"),
      actionVariant: "solid",
      duration: 9000,
      onOpen: () => {
        if (!phone) onNavigate?.("/direct");
        openBirthdayOwnerPage();
      },
    });
  }, [today, me, feed.day, phone, onNavigate, t]);

  return (
    <>
      {ui.ask && feed.me?.date ? (
        <Suspense fallback={null}>
          <BirthdayPrivacySheet date={feed.me.date} phone={phone} onClose={closeBirthdayAsk} />
        </Suspense>
      ) : null}
      {ui.owner && phone ? (
        <OverlayPortal>
          <div ref={layerRef} className="bday-layer" role="dialog" aria-modal="true" aria-label={t("bday.owner.row")} tabIndex={-1}>
            <Suspense fallback={null}>
              <BirthdayOwnerPage me={me} phone onClose={closeBirthdayOwnerPage} />
            </Suspense>
          </div>
        </OverlayPortal>
      ) : null}
    </>
  );
}
