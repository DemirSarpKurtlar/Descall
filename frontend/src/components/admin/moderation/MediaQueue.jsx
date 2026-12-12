/**
 * Moderasyon › Medya: uploads the automatic safety check flagged (backend lib/mediaSafety,
 * routes/adminMediaSafety.js). Every card shows a blurred 64 px preview only; "Göster" asks
 * the server for a 5 minute signed link (audited) and shows the real file in place until
 * "Gizle". Items in the sexual_minors category have no preview and only the owner can open
 * or decide them. Approve restores a quarantined file, remove takes it down, ban opens
 * BanDialog (the desk then records the item as sanctioned).
 */
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import { formatDate } from "../../../i18n/format.js";
import { Image as ImageIcon, Check, Trash2, Ban, Eye, EyeOff, Lock } from "../../ui/Icon.jsx";
import { ModAvatar, Chip } from "./ModParts.jsx";
import { MEDIA_FILTERS, mediaCardModel } from "./modDeskModel.js";

function MediaCard({ item, t, locale, busy, onDecide, onBan }) {
  const [shown, setShown] = useState(null); // null | "loading" | { url, kind }
  const [err, setErr] = useState("");
  const card = mediaCardModel(item);
  const decided = Boolean(item.review);
  const who = item.user?.username ? `@${item.user.username}` : t("modDesk.media.unknownUser");
  const when = item.createdAt ? formatDate(item.createdAt, locale, { dateStyle: "short", timeStyle: "short" }) : "";

  const reveal = useCallback(() => {
    setShown("loading");
    setErr("");
    adminFetch(`/moderation/media/${encodeURIComponent(item.id)}/view`, { method: "POST", body: "{}" })
      .then((d) => setShown(d?.url ? { url: d.url, kind: d.kind } : null))
      .catch((e) => {
        setShown(null);
        setErr(e?.message || t("modDesk.loadError"));
      });
  }, [item.id, t]);

  return (
    <article className={`mdk-msg mdk-media${item.urgent ? " is-urgent" : ""}`} aria-label={who}>
      <div className="mdk-mh">
        <ModAvatar user={item.user} size={24} />
        <b>{who}</b>
        <small>
          {t(`modDesk.media.purpose.${card.purpose}`)}
          {when ? ` · ${when}` : ""}
        </small>
        <span className="mdk-mh-chips">
          {item.urgent ? <Chip tone="red">{t("modDesk.media.urgent")}</Chip> : null}
          <Chip tone={item.action === "block" ? "red" : "gold"}>{item.action === "block" ? t("modDesk.media.blocked") : t("modDesk.media.queued")}</Chip>
          {item.quarantined ? <Chip tone="gray">{t("modDesk.media.quarantined")}</Chip> : null}
          {item.source === "async" ? <Chip tone="gray">{t("modDesk.media.async")}</Chip> : null}
        </span>
      </div>
      <div className="mdk-media-body">
        {item.restricted && !item.canAct ? (
          <div className="mdk-media-thumb is-locked">
            <Lock size={18} aria-hidden="true" />
          </div>
        ) : shown && shown !== "loading" ? (
          shown.kind === "video" ? (
            <video className="mdk-media-full" src={shown.url} controls preload="metadata" />
          ) : (
            <img className="mdk-media-full" src={shown.url} alt="" />
          )
        ) : item.preview ? (
          <img className="mdk-media-thumb" src={item.preview} alt="" />
        ) : (
          <div className="mdk-media-thumb is-empty">
            <ImageIcon size={18} aria-hidden="true" />
            <span>{t("modDesk.media.noPreview")}</span>
          </div>
        )}
        <div className="mdk-media-info">
          <div className="mdk-media-cats">
            {card.categories.map((c) => (
              <Chip key={c.category} tone={c.tone}>
                {t(`modDesk.media.cat.${c.category}`)} · {t("modDesk.media.conf", { pct: c.pct })}
              </Chip>
            ))}
          </div>
          {item.restricted ? <p className="mdk-note">{t("modDesk.media.restricted")}</p> : null}
          {err ? (
            <p className="mdk-err" role="alert">
              {err}
            </p>
          ) : null}
          {item.canAct && item.hasObject ? (
            <button type="button" className="mdk-btn is-xs" disabled={shown === "loading"} onClick={() => (shown && shown !== "loading" ? setShown(null) : reveal())}>
              {shown && shown !== "loading" ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
              {shown === "loading" ? t("modDesk.loading") : shown ? t("modDesk.media.hide") : t("modDesk.media.show")}
            </button>
          ) : null}
        </div>
      </div>
      {decided ? (
        <p className="mdk-decided">{t(`modDesk.media.status.${item.review}`)}</p>
      ) : (
        <div className="mdk-mact">
          <button type="button" className="mdk-btn is-xs" disabled={busy || !item.canAct} onClick={() => onDecide(item, "approve")}>
            <Check size={14} aria-hidden="true" />
            {t("modDesk.media.approve")}
          </button>
          <button type="button" className="mdk-btn is-xs" disabled={busy || !item.canAct} onClick={() => onDecide(item, "remove")}>
            <Trash2 size={14} aria-hidden="true" />
            {t("modDesk.media.remove")}
          </button>
          <button type="button" className="mdk-btn is-xs is-red-text" disabled={busy || !item.canAct || !item.user?.username} onClick={() => onBan(item)}>
            <Ban size={14} aria-hidden="true" />
            {t("modDesk.media.ban")}
          </button>
        </div>
      )}
    </article>
  );
}

export default function MediaQueue({ t, locale, epoch, onChanged, onToast, onBan }) {
  const [filter, setFilter] = useState("pending");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    adminFetch(`/moderation/media?status=${filter}`)
      .then((d) => {
        setData(d || { items: [], ready: true });
        setErr("");
      })
      .catch((e) => {
        setErr(e?.message || t("modDesk.loadError"));
        setData((cur) => cur || { items: [], ready: true });
      });
  }, [filter, t]);
  useEffect(() => {
    load();
  }, [load, epoch]);

  const decide = async (item, decision) => {
    setBusyId(item.id);
    const before = data;
    setData((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== item.id) } : d)); // optimistic
    try {
      await adminFetch(`/moderation/media/${encodeURIComponent(item.id)}/decide`, { method: "POST", body: JSON.stringify({ decision }) });
      onToast(t(`modDesk.media.done.${decision}`, { user: item.user?.username ? `@${item.user.username}` : t("modDesk.media.unknownUser") }));
      onChanged();
    } catch (e) {
      setData(before);
      onToast(e?.message || t("modDesk.actionFailed"), "red");
    } finally {
      setBusyId(null);
    }
  };

  const items = data?.items || [];
  return (
    <div className="mdk-card mdk-queue-card">
      <h3>
        <ImageIcon size={16} aria-hidden="true" />
        {t("modDesk.media.title")}
      </h3>
      <p className="mdk-note">{t("modDesk.media.hint")}</p>
      <div className="mdk-pills is-sm is-b" role="group" aria-label={t("modDesk.media.title")}>
        {MEDIA_FILTERS.map((f) => (
          <button key={f} type="button" className={filter === f ? "is-on" : ""} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(`modDesk.media.f.${f}`)}
          </button>
        ))}
      </div>
      {data && data.ready === false ? <p className="mdk-note">{t("modDesk.media.notReady")}</p> : null}
      {err ? (
        <p className="mdk-err" role="alert">
          {err}
        </p>
      ) : null}
      <div className="mdk-msgs">
        {data == null ? (
          [0, 1].map((i) => (
            <div key={i} className="mdk-msg is-skel">
              <i className="mdk-skel is-line" />
              <i className="mdk-skel is-line" />
            </div>
          ))
        ) : !items.length ? (
          <p className="mdk-empty">{t(`modDesk.media.empty.${filter}`)}</p>
        ) : (
          items.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              t={t}
              locale={locale}
              busy={busyId === item.id}
              onDecide={decide}
              onBan={(it) => onBan([it.user], { mediaScanId: it.id, category: it.verdict === "sexual_minors" ? "child_safety" : "nsfw" })}
            />
          ))
        )}
      </div>
    </div>
  );
}
