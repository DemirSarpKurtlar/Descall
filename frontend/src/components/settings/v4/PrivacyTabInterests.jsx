/**
 * Ayarlar › Gizlilik › Verilerin › "İlgi alanların": what the person answered in
 * "Deneyimini kişiselleştir" (counts only), "Cevapları değiştir" (reopens the flow through
 * PersonalizeHost) and "Cevapları sil" (DELETE /api/onboarding/personalize). Before the
 * migration (ready:false) or with no catalog the card is not shown.
 */
import { useCallback, useEffect, useState } from "react";
import { getPersonalize, clearPersonalize } from "../../../api/interestServers";
import { answerSummary, CHANGED_EVENT, openPersonalize } from "../../../lib/interestServers";
import { confirmAction } from "../../../lib/glassConfirm";
import { formatRelativeTime } from "../../../i18n/format";
import { useLocale } from "../../../context/LocaleContext";
import { Compass, Pencil, Trash2 } from "../../ui/Icon.jsx";
import { S4gRow } from "./PrivacyTabParts";

export default function PrivacyTabInterests({ api = { get: getPersonalize, clear: clearPersonalize } }) {
  const { t, locale } = useLocale();
  const [state, setState] = useState(null); // GET answer
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => {
    api
      .get({ suggestions: false })
      .then((res) => setState(res || null))
      .catch(() => setState(null));
  }, [api]);

  useEffect(() => {
    load();
    window.addEventListener(CHANGED_EVENT, load);
    return () => window.removeEventListener(CHANGED_EVENT, load);
  }, [load]);

  if (!state?.ready || !state.available) return null;

  const sum = answerSummary(state.answers);
  const answered = state.status === "done" && !sum.empty;
  let desc = t("isv.settings.none");
  if (answered) {
    desc = t("isv.settings.summary", { p: sum.purposes, g: sum.games, tp: sum.topics });
    if (state.answeredAt) desc = `${desc} · ${t("isv.settings.updated", { when: formatRelativeTime(state.answeredAt, locale) })}`;
  } else if (state.status === "skipped") desc = t("isv.settings.skipped");
  else if (state.status === "cleared") desc = t("isv.settings.cleared");

  const remove = async () => {
    const ok = await confirmAction({
      title: t("isv.settings.deleteTitle"),
      message: t("isv.settings.deleteConfirm"),
      confirmLabel: t("isv.settings.delete"),
      cancelLabel: t("Cancel"),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.clear();
      setMsg({ ok: true, text: t("isv.settings.deleted") });
      load();
    } catch {
      setMsg({ ok: false, text: t("isv.error.save") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="s4g-card s4g-blk isv-settings" data-testid="s4g-interests">
      <S4gRow icon={Compass} title={t("isv.settings.title")} desc={desc}>
        <button type="button" className="s4g-btn is-sec" onClick={() => openPersonalize({ from: "settings" })} data-testid="s4g-interests-edit">
          <Pencil size={15} aria-hidden="true" />
          {answered ? t("isv.settings.edit") : t("isv.settings.start")}
        </button>
      </S4gRow>
      <p className="s4g-hint isv-settings-note">{t("isv.settings.note")}</p>
      {answered ? (
        <div className="isv-settings-acts">
          <button type="button" className="s4g-btn is-ghost" disabled={busy} onClick={remove} data-testid="s4g-interests-delete">
            <Trash2 size={15} aria-hidden="true" />
            {t("isv.settings.delete")}
          </button>
        </div>
      ) : null}
      {msg ? (
        <p className={`s4g-hint${msg.ok ? "" : " is-err"}`} role="status">
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
