/**
 * Yönetici bildirimleri (Dec 2026): the bell in the admin shell header.
 *  - Gelen kutusu: the admin's recent notifications (GET /admin/notify/inbox), live through
 *    socket `admin:notify`; a row opens its panel section and marks it read.
 *  - Ayarlar (Bildirimler card): master switches, quiet hours, per-event phone / panel
 *    switches (GET / PUT /admin/notify/prefs), "Test bildirimi gönder". Before the
 *    migration the card is read-only.
 * Portaled drawer (OverlayPortal) above the 99998 admin shell, Phosphor icons only.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { formatRelativeTime } from "../../../i18n/format.js";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import useModalFocus from "../../../hooks/useModalFocus.js";
import { ADMIN_MODAL_FOCUS } from "../../../lib/focusPolicy.js";
import { AlertCircle, AlertTriangle, Bell, Check, Info, Send, Settings, X } from "../../ui/Icon.jsx";
import {
  groupKinds,
  itemText,
  kindName,
  markReadLocal,
  mergeIncoming,
  normSeverity,
  prefsBody,
  prefsDraft,
  unreadCount,
} from "./adminNotifyModel.js";
import "../../../styles/admin-notify.css";

const SEVERITY_ICON = { info: Info, warning: AlertTriangle, critical: AlertCircle };

function browserTz() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={`anf-switch${checked ? " is-on" : ""}${disabled ? " is-disabled" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span aria-hidden="true" />
    </button>
  );
}

function InboxView({ items, ready, error, loading, onOpen, onRetry, t, locale }) {
  if (error) {
    return (
      <div className="anf-empty">
        <p>{t("admn.ui.loadFailed")}</p>
        <button type="button" className="anf-ghost" onClick={onRetry}>{t("admn.ui.retry")}</button>
      </div>
    );
  }
  if (!items.length) return <p className="anf-empty">{loading ? "" : t("admn.ui.empty")}</p>;
  return (
    <>
      {!ready ? <p className="anf-note">{t("admn.ui.memoryOnly")}</p> : null}
      <ul className="anf-list">
        {items.map((item) => {
          const sev = normSeverity(item.severity);
          const Icon = SEVERITY_ICON[sev];
          const text = itemText(item, t);
          return (
            <li key={item.id}>
              <button type="button" className={`anf-item is-${sev}${item.read ? "" : " is-unread"}`} onClick={() => onOpen(item)}>
                <span className="anf-item-icon"><Icon size={17} weight="fill" /></span>
                <span className="anf-item-text">
                  <b>{text.title}</b>
                  {text.body ? <span>{text.body}</span> : null}
                  <time dateTime={item.createdAt}>
                    {formatRelativeTime(item.createdAt, locale)}
                    {sev !== "info" ? <i className={`anf-sev is-${sev}`}>{t(`admn.severity.${sev}`)}</i> : null}
                  </time>
                </span>
                {!item.read ? <span className="anf-dot" aria-hidden="true" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function SettingsView({ view, draft, setDraft, tabs, status, onSave, onTest, t }) {
  if (!view || !draft) return <p className="anf-empty" />;
  const ro = !view.ready;
  const setKind = (kind, key, value) => setDraft((d) => ({ ...d, kinds: { ...d.kinds, [kind]: { ...d.kinds[kind], [key]: value } } }));
  const groups = groupKinds(view.kinds);
  const tabLabel = (tab) => {
    const x = tabs.find((v) => v.id === tab);
    return x ? t(x.label) : t("admn.ui.kindsTitle");
  };
  const dirty = !ro && prefsBody(view, draft, browserTz()) !== null;
  return (
    <div className="anf-settings">
      <p className="anf-hint">{t("admn.ui.prefsHint")}</p>
      {ro ? <p className="anf-note">{t("admn.ui.notReady")}</p> : null}
      <section className="anf-card">
        <div className="anf-row">
          <span>{t("admn.ui.masterPush")}</span>
          <Switch checked={draft.push} disabled={ro} label={t("admn.ui.masterPush")} onChange={(v) => setDraft((d) => ({ ...d, push: v }))} />
        </div>
        <div className="anf-row">
          <span>{t("admn.ui.masterInApp")}</span>
          <Switch checked={draft.inApp} disabled={ro} label={t("admn.ui.masterInApp")} onChange={(v) => setDraft((d) => ({ ...d, inApp: v }))} />
        </div>
      </section>
      <section className="anf-card">
        <div className="anf-row">
          <span>
            <b>{t("admn.ui.quietTitle")}</b>
            <small>{t("admn.ui.quietHint")}</small>
          </span>
          <Switch checked={draft.quietOn} disabled={ro} label={t("admn.ui.quietOn")} onChange={(v) => setDraft((d) => ({ ...d, quietOn: v }))} />
        </div>
        {draft.quietOn ? (
          <div className="anf-times">
            <label>
              <span>{t("admn.ui.quietStart")}</span>
              <input type="time" value={draft.quietStart} disabled={ro} onChange={(e) => setDraft((d) => ({ ...d, quietStart: e.target.value }))} />
            </label>
            <label>
              <span>{t("admn.ui.quietEnd")}</span>
              <input type="time" value={draft.quietEnd} disabled={ro} onChange={(e) => setDraft((d) => ({ ...d, quietEnd: e.target.value }))} />
            </label>
          </div>
        ) : null}
      </section>
      <section className="anf-card">
        <div className="anf-kinds-head">
          <b>{t("admn.ui.kindsTitle")}</b>
          <span>{t("admn.ui.colPush")}</span>
          <span>{t("admn.ui.colInApp")}</span>
        </div>
        {groups.map((g) => (
          <div key={g.section} className="anf-group" role="group" aria-label={tabLabel(g.tab)}>
            <div className="anf-group-label">{tabLabel(g.tab)}</div>
            {g.kinds.map((k) => {
              const d = draft.kinds[k.kind] || { push: k.push, inApp: k.inApp };
              const name = kindName(k.kind, t);
              return (
                <div key={k.kind} className="anf-kind">
                  <span className="anf-kind-name">
                    {name}
                    {k.severity === "critical" ? <i className="anf-sev is-critical">{t("admn.severity.critical")}</i> : null}
                  </span>
                  <Switch checked={d.push} disabled={ro || !draft.push} label={`${name}: ${t("admn.ui.colPush")}`} onChange={(v) => setKind(k.kind, "push", v)} />
                  <Switch checked={d.inApp} disabled={ro || !draft.inApp} label={`${name}: ${t("admn.ui.colInApp")}`} onChange={(v) => setKind(k.kind, "inApp", v)} />
                </div>
              );
            })}
          </div>
        ))}
      </section>
      <div className="anf-actions">
        <button type="button" className="anf-ghost" onClick={onTest} disabled={status === "testing"}>
          <Send size={15} /> {t("admn.ui.test")}
        </button>
        <button type="button" className="anf-primary" onClick={onSave} disabled={ro || !dirty || status === "saving"}>
          {status === "saving" ? t("admn.ui.saving") : t("admn.ui.save")}
        </button>
      </div>
      {status && !["saving", "testing"].includes(status) ? (
        <p className={`anf-status${/Failed$/.test(status) ? " is-bad" : ""}`} role="status">
          {status === "saved" || status === "testSent" ? <Check size={14} /> : null} {t(`admn.ui.${status}`)}
        </p>
      ) : null}
    </div>
  );
}

/**
 * @param {{ socket?: any, tabs: {id: string, label: string}[], onOpenTab: (tab: string) => void }} props
 */
export default function AdminNotifyBell({ socket, tabs = [], onOpenTab }) {
  const { t, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("inbox");
  const [items, setItems] = useState([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [prefs, setPrefs] = useState(null);
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("");
  const [pulse, setPulse] = useState(false);
  const btnRef = useRef(null);
  const drawerRef = useRef(null);
  useModalFocus(open, drawerRef, ADMIN_MODAL_FOCUS);
  const unread = unreadCount(items);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminFetch("/notify/inbox?limit=60");
      setItems(Array.isArray(d?.items) ? d.items : []);
      setReady(d?.ready !== false);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPrefs = useCallback(async () => {
    try {
      const d = await adminFetch("/notify/prefs");
      setPrefs(d);
      setDraft(prefsDraft(d));
    } catch {
      setStatus("loadFailed");
    }
  }, []);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (!socket) return undefined;
    const on = (item) => {
      setItems((list) => mergeIncoming(list, item));
      setPulse(true);
    };
    socket.on("admin:notify", on);
    return () => socket.off("admin:notify", on);
  }, [socket]);

  useEffect(() => {
    if (!pulse) return undefined;
    const id = setTimeout(() => setPulse(false), 1200);
    return () => clearTimeout(id);
  }, [pulse]);

  useEffect(() => {
    if (open && view === "settings" && !prefs) loadPrefs();
  }, [open, view, prefs, loadPrefs]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    setStatus("");
    btnRef.current?.focus?.();
  };

  const markRead = useCallback(async (ids) => {
    setItems((list) => markReadLocal(list, ids));
    try {
      await adminFetch("/notify/inbox/read", { method: "POST", body: JSON.stringify(ids ? { ids } : { all: true }) });
    } catch {
      /* the next load shows the truth */
    }
  }, []);

  const openItem = (item) => {
    if (!item.read) markRead([item.id]);
    if (item.tab && tabs.some((x) => x.id === item.tab)) onOpenTab?.(item.tab);
    close();
  };

  const save = async () => {
    const body = prefsBody(prefs, draft, browserTz());
    if (!body || body.error) {
      if (body?.error) setStatus("saveFailed");
      return;
    }
    setStatus("saving");
    try {
      const d = await adminFetch("/notify/prefs", { method: "PUT", body: JSON.stringify(body) });
      setPrefs(d);
      setDraft(prefsDraft(d));
      setStatus("saved");
    } catch {
      setStatus("saveFailed");
    }
  };

  const test = async () => {
    setStatus("testing");
    try {
      await adminFetch("/notify/test", { method: "POST", body: "{}" });
      setStatus("testSent");
    } catch {
      setStatus("testFailed");
    }
  };

  const label = unread > 0 ? t("admn.ui.bellUnread", { count: unread }) : t("admn.ui.bell");
  const tabsList = useMemo(() => tabs, [tabs]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`adm-icon-btn anf-bell${unread > 0 ? " has-unread" : ""}${pulse ? " is-pulse" : ""}`}
        onClick={() => {
          setOpen(true);
          setView("inbox");
          loadInbox();
        }}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Bell size={18} weight={unread > 0 ? "fill" : "regular"} />
        {unread > 0 ? <em className="anf-badge tnum">{unread > 99 ? "99+" : unread}</em> : null}
      </button>
      {open ? (
        <OverlayPortal>
          <div className="anf-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
            <aside ref={drawerRef} className="anf-drawer" role="dialog" aria-modal="true" aria-label={t("admn.ui.bell")}>
              <header className="anf-head">
                <h2>{t("admn.ui.bell")}</h2>
                <button type="button" className="adm-icon-btn" onClick={close} aria-label={t("admn.ui.close")}>
                  <X size={17} />
                </button>
              </header>
              <div className="anf-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={view === "inbox"} className={view === "inbox" ? "is-on" : ""} onClick={() => setView("inbox")}>
                  <Bell size={15} /> {t("admn.ui.inbox")}
                  {unread > 0 ? <em className="tnum">{unread}</em> : null}
                </button>
                <button type="button" role="tab" aria-selected={view === "settings"} className={view === "settings" ? "is-on" : ""} onClick={() => setView("settings")}>
                  <Settings size={15} /> {t("admn.ui.settings")}
                </button>
                {view === "inbox" && unread > 0 ? (
                  <button type="button" className="anf-link" onClick={() => markRead(null)}>{t("admn.ui.markAll")}</button>
                ) : null}
              </div>
              <div className="anf-body">
                {view === "inbox" ? (
                  <InboxView items={items} ready={ready} error={error} loading={loading} onOpen={openItem} onRetry={loadInbox} t={t} locale={locale} />
                ) : (
                  <SettingsView view={prefs} draft={draft} setDraft={setDraft} tabs={tabsList} status={status} onSave={save} onTest={test} t={t} />
                )}
              </div>
            </aside>
          </div>
        </OverlayPortal>
      ) : null}
    </>
  );
}
