import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal";
import { Avatar } from "../../ui/Avatar";
import {
  Ban, BookOpen, ChevronLeft, ChevronRight, Clock, Eye, GripVertical, History, Link2, Lock, Plus,
  Settings, Shield, ShieldCheck, Smile, Trash2, UserCheck, X,
} from "../../ui/Icon";
import { useLocale, useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import useModalFocus from "../../../hooks/useModalFocus";
import useEscapeClose from "../../../hooks/useEscapeClose";
import { confirmAction } from "../../../lib/glassConfirm";
import { formatNumber } from "../../../i18n/format";
import { serverDisplayName } from "../../../lib/serverL10n.js";
import { serverHasPermission } from "../../../lib/serverPermissions";
import { resolveDisplayName } from "../../../lib/userProfile";
import "../../../styles/rules-screening.css";
import { getRulesAcceptance, getServerRules, saveServerRules } from "../../../api/servers";
import {
  DETAIL_MAX, MAX_RULES, TITLE_MAX, canViewAcceptance, draftsDirty, draftsForSave, draftsFrom,
  existingUnaffected, moveRule, newRuleId, serverRules,
} from "../../../lib/rulesScreening";
import RulesCard from "./RulesCard";

/**
 * Rules screening settings, draft A "Kapıda kabul": switch card with the locked chips,
 * sortable rule rows, acceptance status (counts, waiting list, who accepted) and the
 * save choice "Sadece yeni üyeler" / "Herkes yeniden kabul etsin" (confirm with the count).
 * Desktop: RulesSettingsPane inside the Server Settings desk (server menu v2; the older
 * stand-alone RulesSettingsDesk window stays exported). iPhone / iPad hub:
 * RulesSettingsBody variant="phone" inside the hub page (hub/pagesGeneral.jsx RulesPage).
 */

function ago(t, iso) {
  const ms = Date.now() - new Date(iso || 0).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return t("rsc.set.now");
  const min = Math.round(ms / 60_000);
  if (min < 60) return t("rsc.set.minutesAgo", { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t("rsc.set.hoursAgo", { n: h });
  return t("rsc.set.daysAgo", { n: Math.round(h / 24) });
}

/** Editor state shared by the desktop window and the phone page. */
export function useRulesEditor(server, { onServerUpdated } = {}) {
  const t = useT();
  const { toast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(true);
  const [saved, setSaved] = useState(() => serverRules(server));
  const [drafts, setDrafts] = useState(() => draftsFrom(serverRules(server)));
  const [screening, setScreening] = useState(Boolean(server?.rulesScreening));
  const [savedScreening, setSavedScreening] = useState(Boolean(server?.rulesScreening));
  const [reaccept, setReaccept] = useState(false);
  const [reacceptCount, setReacceptCount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const serverId = server?.id;
  // Drafts start from the rules the server list already carries, so the page draws at
  // once; the fresh copy from GET replaces them only while nothing was edited.
  const touchedRef = useRef(false);

  useEffect(() => {
    if (!serverId) return undefined;
    let alive = true;
    getServerRules(serverId)
      .then((r) => {
        if (!alive) return;
        const list = serverRules({ rules: r?.rules, rulesText: r?.rulesText });
        setSaved(list);
        if (!touchedRef.current) {
          setDrafts(draftsFrom(list));
          setScreening(Boolean(r?.screening));
        }
        setSavedScreening(Boolean(r?.screening));
        setReady(r?.ready !== false);
        if (typeof r?.reacceptCount === "number") setReacceptCount(r.reacceptCount);
        setLoaded(true);
      })
      .catch(() => {
        if (!alive) return;
        setError(t("rsc.set.loadFailed"));
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [serverId]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = draftsDirty(drafts, saved) || screening !== savedScreening || reaccept;

  const touch = () => { touchedRef.current = true; };
  const setScreeningTouched = useCallback((v) => { touch(); setScreening(v); }, []);
  const update = useCallback((id, patch) => { touch(); setDrafts((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d))); }, []);
  const add = useCallback(() => {
    let id = null;
    touch();
    setDrafts((list) => {
      if (list.length >= MAX_RULES) return list;
      id = newRuleId();
      return [...list, { id, title: "", detail: "" }];
    });
    return id;
  }, []);
  const remove = useCallback((id) => { touch(); setDrafts((list) => list.filter((d) => d.id !== id)); }, []);
  const move = useCallback((from, to) => { touch(); setDrafts((list) => moveRule(list, from, to)); }, []);
  const reset = useCallback(() => {
    setDrafts(draftsFrom(saved));
    setScreening(savedScreening);
    setReaccept(false);
  }, [saved, savedScreening]);

  const save = useCallback(async () => {
    if (busy || !serverId) return false;
    const n = draftsForSave(drafts);
    if (!n.ok) {
      toast(t(n.code, { n: (n.index ?? -1) + 1 }), "error");
      return false;
    }
    if (screening && !n.rules.length) {
      toast(t("rsc.err.empty"), "error");
      return false;
    }
    if (reaccept) {
      const count = typeof reacceptCount === "number" ? reacceptCount : Math.max(0, (Number(server?.memberCount) || 1) - 1);
      const ok = await confirmAction({
        title: t("rsc.set.confirmTitle"),
        message: t("rsc.set.confirmBody", { n: count }),
        confirmLabel: t("rsc.set.confirmOk"),
        cancelLabel: t("rsc.set.cancel"),
        danger: true,
      });
      if (!ok) return false;
    }
    setBusy(true);
    try {
      const body = { rules: n.rules };
      if (ready) body.screening = screening;
      if (reaccept) body.reaccept = true;
      const r = await saveServerRules(serverId, body);
      const list = serverRules({ rules: r?.rules, rulesText: r?.rulesText });
      setSaved(list);
      setDrafts(draftsFrom(list));
      setScreening(Boolean(r?.screening));
      setSavedScreening(Boolean(r?.screening));
      setReaccept(false);
      touchedRef.current = false;
      if (r?.ready === false) setReady(false);
      onServerUpdated?.({
        ...server,
        rules: r?.rules,
        rulesText: r?.rulesText,
        rulesVersion: r?.version,
        rulesScreening: Boolean(r?.screening),
        rulesUpdatedAt: r?.updatedAt,
      });
      toast(t("rsc.set.saved"), "success");
      return true;
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, serverId, drafts, screening, reaccept, reacceptCount, ready, server, onServerUpdated, t, toast]);

  return {
    loaded, ready, error, drafts, saved, screening, setScreening: setScreeningTouched, reaccept, setReaccept,
    reacceptCount, busy, dirty, update, add, remove, move, reset, save,
  };
}

/** Acceptance counts + one page of the waiting / accepted list (MANAGE_GUILD or KICK_MEMBERS). */
export function useAcceptance(server, { enabled = true } = {}) {
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState(null);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [tick, setTick] = useState(0);
  const allowed = enabled && canViewAcceptance(server);
  const serverId = server?.id;
  useEffect(() => {
    if (!allowed || !serverId) return undefined;
    let alive = true;
    getRulesAcceptance(serverId, { status })
      .then((r) => {
        if (!alive) return;
        setData(r);
        setItems(r?.items || []);
        setCursor(r?.nextCursor ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [allowed, serverId, status, tick]);
  // Someone accepted (server:rules:member): counts move at once (the list is cached 30 s).
  useEffect(() => {
    if (!allowed) return undefined;
    const on = (e) => {
      if (String(e?.detail?.serverId || "") !== String(serverId)) return;
      setData((d) => (d?.counts ? { ...d, counts: { accepted: d.counts.accepted + 1, pending: Math.max(0, d.counts.pending - 1) } } : d));
      if (status === "pending") setItems((list) => list.filter((it) => String(it.user?.id) !== String(e.detail.userId)));
      setTimeout(() => setTick((n) => n + 1), 31_000);
    };
    window.addEventListener("descall:server-rules-member", on);
    return () => window.removeEventListener("descall:server-rules-member", on);
  }, [allowed, serverId, status]);
  const more = useCallback(async () => {
    if (cursor == null || !serverId) return;
    try {
      const r = await getRulesAcceptance(serverId, { status, cursor });
      setItems((list) => [...list, ...(r?.items || [])]);
      setCursor(r?.nextCursor ?? null);
    } catch {
      /* keep the list */
    }
  }, [cursor, serverId, status]);
  return { allowed, status, setStatus, counts: data?.counts || null, ready: data?.ready !== false, items, more, hasMore: cursor != null };
}

function Toggle({ on, onChange, disabled, label, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`rsc-toggle${on ? " is-on" : ""}`}
      onClick={() => onChange(!on)}
      disabled={disabled}
      data-testid={testId}
    >
      <span aria-hidden="true" />
    </button>
  );
}

function RuleRow({ d, index, count, ed, dragState }) {
  const t = useT();
  const detailRef = useRef(null);
  return (
    <li
      className={`rsc-edit-row${dragState.over === index ? " is-over" : ""}${dragState.from === index ? " is-dragging" : ""}`}
      onDragOver={(e) => {
        if (dragState.from == null) return;
        e.preventDefault();
        dragState.setOver(index);
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (dragState.from != null) ed.move(dragState.from, index);
        dragState.end();
      }}
      data-testid="rsc-edit-row"
    >
      <button
        type="button"
        className="rsc-grip"
        draggable
        aria-label={t("rsc.set.drag", { n: index + 1 })}
        title={t("rsc.set.drag", { n: index + 1 })}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", d.id);
          dragState.start(index);
        }}
        onDragEnd={() => dragState.end()}
        onKeyDown={(e) => {
          // Keyboard sorting: arrow keys move the rule.
          if (e.key === "ArrowUp" && index > 0) {
            e.preventDefault();
            ed.move(index, index - 1);
          } else if (e.key === "ArrowDown" && index < count - 1) {
            e.preventDefault();
            ed.move(index, index + 1);
          }
        }}
      >
        <GripVertical size={16} />
      </button>
      <span className="rsc-num" aria-hidden="true">{index + 1}</span>
      <div className="rsc-edit-fields">
        <input
          className="rsc-in-title"
          value={d.title}
          maxLength={TITLE_MAX + 20}
          placeholder={t("rsc.set.titlePh")}
          aria-label={`${index + 1}. ${t("rsc.set.titlePh")}`}
          onChange={(e) => ed.update(d.id, { title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              detailRef.current?.focus();
            }
          }}
        />
        <textarea
          ref={detailRef}
          className="rsc-in-detail"
          rows={1}
          value={d.detail}
          maxLength={DETAIL_MAX + 40}
          placeholder={t("rsc.set.detailPh")}
          aria-label={`${index + 1}. ${t("rsc.set.detailPh")}`}
          onChange={(e) => ed.update(d.id, { detail: e.target.value })}
        />
      </div>
      <button type="button" className="rsc-ibtn" onClick={() => ed.remove(d.id)} aria-label={t("rsc.set.remove", { n: index + 1 })} title={t("rsc.set.remove", { n: index + 1 })}>
        <Trash2 size={16} />
      </button>
    </li>
  );
}

function useDrag() {
  const [from, setFrom] = useState(null);
  const [over, setOver] = useState(null);
  return { from, over, setOver, start: (i) => setFrom(i), end: () => { setFrom(null); setOver(null); } };
}

function SwitchCard({ server, ed, phone = false }) {
  const t = useT();
  const n = existingUnaffected(server);
  return (
    <section className={`rsc-switch${phone ? " is-phone" : ""}`}>
      <div className="rsc-switch-row">
        <span className="rsc-tile" aria-hidden="true"><ShieldCheck size={20} /></span>
        <div className="rsc-switch-copy">
          <div className="rsc-switch-title">{t(phone ? "rsc.set.switchTitlePhone" : "rsc.set.switchTitle")}</div>
          <div className="rsc-switch-sub">{t(phone ? "rsc.set.switchSubPhone" : "rsc.set.switchSub")}</div>
        </div>
        <Toggle on={ed.screening} onChange={ed.setScreening} disabled={!ed.ready || ed.busy} label={t("rsc.set.switchTitle")} testId="rsc-switch" />
      </div>
      {!phone ? (
        <div className="rsc-switch-foot">
          <span className="rsc-chip"><Lock size={12} aria-hidden="true" />{t("rsc.set.chipMsg")}</span>
          <span className="rsc-chip"><Lock size={12} aria-hidden="true" />{t("rsc.set.chipReact")}</span>
          <span className="rsc-chip"><Lock size={12} aria-hidden="true" />{t("rsc.set.chipVoice")}</span>
          <span className="rsc-unaffected">{n > 0 ? t("rsc.set.unaffected", { n }) : t("rsc.set.unaffectedNone")}</span>
        </div>
      ) : null}
      {!ed.ready ? <p className="rsc-note">{t("rsc.set.notReady")}</p> : null}
    </section>
  );
}

function AcceptanceCard({ acc, phone = false, onOpenList }) {
  const t = useT();
  const { locale } = useLocale();
  const [view, setView] = useState(null); // null | "accepted" | "pending"
  if (!acc.allowed) return null;
  const counts = acc.counts || { accepted: 0, pending: 0 };
  const total = counts.accepted + counts.pending;
  const pct = total ? Math.round((counts.accepted / total) * 100) : 0;
  const listOpen = view != null;
  const openList = (status) => {
    acc.setStatus(status);
    setView(status);
    onOpenList?.(status);
  };
  const list = (
    <ul className="rsc-people">
      {acc.items.slice(0, listOpen ? undefined : 3).map((it) => (
        <li key={it.user?.id}>
          <Avatar user={it.user} name={resolveDisplayName(it.user) || it.user?.username || ""} size={26} />
          <span className="rsc-people-name">{resolveDisplayName(it.user) || it.user?.username}</span>
          <span className="rsc-people-ago">{ago(t, acc.status === "accepted" ? it.acceptedAt : it.joinedAt)}</span>
        </li>
      ))}
    </ul>
  );
  if (phone) {
    return (
      <section className="rsc-ph-group">
        <div className="rsc-ph-sec">{t("rsc.set.statusHead")}</div>
        {listOpen ? (
          <div className="rsc-ph-list">
            <button type="button" className="rsc-ph-row" onClick={() => { setView(null); acc.setStatus("pending"); }}>
              <ChevronLeft size={18} aria-hidden="true" />
              <span className="rsc-grow">{t(view === "accepted" ? "rsc.set.whoAccepted" : "rsc.set.whoPending")}</span>
            </button>
            {acc.items.length ? list : <p className="rsc-empty">{t(view === "accepted" ? "rsc.set.noAccepted" : "rsc.set.noPending")}</p>}
            {acc.hasMore ? <button type="button" className="rsc-link" onClick={acc.more}>{t("rsc.set.more")}</button> : null}
          </div>
        ) : (
          <div className="rsc-ph-list">
            <button type="button" className="rsc-ph-row" onClick={() => openList("accepted")} data-testid="rsc-row-accepted">
              <UserCheck size={18} aria-hidden="true" />
              <span className="rsc-grow">{t("rsc.set.rowAccepted")}</span>
              <span className="rsc-ph-val">{formatNumber(counts.accepted, locale)}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" className="rsc-ph-row" onClick={() => openList("pending")} data-testid="rsc-row-pending">
              <Clock size={18} aria-hidden="true" />
              <span className="rsc-grow">{t("rsc.set.rowPending")}</span>
              <span className="rsc-ph-val is-warn">{formatNumber(counts.pending, locale)}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="rsc-side-card" data-testid="rsc-acceptance">
      <div className="rsc-sec">{t("rsc.set.statusHead")}</div>
      {listOpen ? (
        <>
          <button type="button" className="rsc-back" onClick={() => { setView(null); acc.setStatus("pending"); }}>
            <ChevronLeft size={15} aria-hidden="true" />
            {t("rsc.set.back")}
          </button>
          <div className="rsc-list-title">{t(view === "accepted" ? "rsc.set.whoAccepted" : "rsc.set.whoPending")}</div>
          {acc.items.length ? list : <p className="rsc-empty">{t(view === "accepted" ? "rsc.set.noAccepted" : "rsc.set.noPending")}</p>}
          {acc.hasMore ? <button type="button" className="rsc-link" onClick={acc.more}>{t("rsc.set.more")}</button> : null}
        </>
      ) : (
        <>
          <div className="rsc-big">
            <b>{formatNumber(counts.accepted, locale)}</b>
            <span>{t("rsc.set.acceptedWord")}</span>
          </div>
          <div className="rsc-bar" aria-hidden="true"><span style={{ transform: `scaleX(${pct / 100})` }} /></div>
          <button type="button" className="rsc-pending" onClick={() => openList("pending")}>
            {t("rsc.set.pendingCount", { n: counts.pending })}
          </button>
          {acc.status === "pending" && acc.items.length ? list : null}
          <button type="button" className="rsc-link is-row" onClick={() => openList("accepted")} data-testid="rsc-who-accepted">
            {t("rsc.set.whoAccepted")}
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}

function SaveChoice({ ed }) {
  const t = useT();
  const opts = [
    { id: false, title: "rsc.set.onlyNew", sub: "rsc.set.onlyNewSub" },
    { id: true, title: "rsc.set.everyone", sub: "rsc.set.everyoneSub" },
  ];
  return (
    <section className="rsc-side-card">
      <div className="rsc-sec" id="rsc-savechoice">{t("rsc.set.onSaveHead")}</div>
      <div role="radiogroup" aria-labelledby="rsc-savechoice" className="rsc-radios">
        {opts.map((o) => (
          <button
            key={String(o.id)}
            type="button"
            role="radio"
            aria-checked={ed.reaccept === o.id}
            className={`rsc-radio${ed.reaccept === o.id ? " is-on" : ""}`}
            onClick={() => ed.setReaccept(o.id)}
            disabled={!ed.ready || !ed.screening}
            data-testid={o.id ? "rsc-reaccept" : "rsc-onlynew"}
          >
            <span className="rsc-dot" aria-hidden="true" />
            <span>
              <span className="rsc-radio-title">{t(o.title)}</span>
              <span className="rsc-radio-sub">{t(o.sub)}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The form itself (desktop columns or the phone list). */
export function RulesSettingsBody({ server, ed, variant = "desk" }) {
  const t = useT();
  const drag = useDrag();
  const phone = variant === "phone";
  const acc = useAcceptance(server, { enabled: ed.screening || ed.saved.length > 0 });
  const [editing, setEditing] = useState(null);
  const addRule = () => {
    const id = ed.add();
    if (phone && id) setEditing(id);
    // Focus the new title on the next frame (an explicit action, never on open).
    requestAnimationFrame(() => {
      const rows = document.querySelectorAll(".rsc-edit-row .rsc-in-title");
      rows[rows.length - 1]?.focus?.();
    });
  };
  if (phone) {
    return (
      <div className="rsc-ph" data-testid="rsc-settings-phone">
        <SwitchCard server={server} ed={ed} phone />
        <p className="rsc-ph-foot">
          {existingUnaffected(server) > 0 ? t("rsc.set.unaffected", { n: existingUnaffected(server) }) : t("rsc.set.unaffectedNone")}
          {". "}
          {t("rsc.set.exemptNote")}
        </p>
        <div className="rsc-ph-sec">{t("rsc.set.listHead", { n: ed.drafts.length, max: MAX_RULES })}</div>
        <ol className="rsc-ph-list rsc-ph-rules">
          {ed.drafts.map((d, i) =>
            editing === d.id ? (
              <RuleRow key={d.id} d={d} index={i} count={ed.drafts.length} ed={ed} dragState={drag} />
            ) : (
              <li key={d.id}>
                <button type="button" className="rsc-ph-row is-rule" onClick={() => setEditing(d.id)} aria-label={t("rsc.set.edit", { n: i + 1 })}>
                  <span className="rsc-num" aria-hidden="true">{i + 1}</span>
                  <span className="rsc-grow rsc-ph-rule">
                    <span className="rsc-ph-rule-title">{d.title || t("rsc.set.titlePh")}</span>
                    {d.detail ? <span className="rsc-ph-rule-detail">{d.detail}</span> : null}
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            )
          )}
          <li>
            <button type="button" className="rsc-ph-row is-add" onClick={addRule} disabled={ed.drafts.length >= MAX_RULES} data-testid="rsc-add">
              <Plus size={18} aria-hidden="true" />
              <span className="rsc-grow">{t("rsc.set.add")}</span>
            </button>
          </li>
        </ol>
        {editing ? (
          <button type="button" className="rsc-textbtn" onClick={() => setEditing(null)}>{t("rsc.set.done")}</button>
        ) : null}
        {ed.screening || acc.counts ? <AcceptanceCard acc={acc} phone /> : null}
        {ed.screening ? <SaveChoice ed={ed} /> : null}
      </div>
    );
  }
  return (
    <div className="rsc-desk-body">
      <div className="rsc-desk-main">
        <SwitchCard server={server} ed={ed} />
        <div className="rsc-list-head">
          <span className="rsc-sec">{t("rsc.set.listHead", { n: ed.drafts.length, max: MAX_RULES })}</span>
          <button type="button" className="rsc-link is-add" onClick={addRule} disabled={ed.drafts.length >= MAX_RULES} data-testid="rsc-add">
            <Plus size={15} aria-hidden="true" />
            {t("rsc.set.add")}
          </button>
        </div>
        {ed.drafts.length ? (
          <ol className="rsc-edit-list">
            {ed.drafts.map((d, i) => (
              <RuleRow key={d.id} d={d} index={i} count={ed.drafts.length} ed={ed} dragState={drag} />
            ))}
          </ol>
        ) : (
          <p className="rsc-empty">{t("rsc.set.empty")}</p>
        )}
      </div>
      <aside className="rsc-desk-side">
        <AcceptanceCard acc={acc} />
        <SaveChoice ed={ed} />
      </aside>
    </div>
  );
}

/**
 * Server Settings › Kurallar inside the full-window Server Settings (server menu v2,
 * components/servers/settings/ServerSettingsDesk.jsx): the same form as the desk below,
 * without its own window and nav (the Server Settings desk owns those, and its pane title).
 */
export function RulesSettingsPane({ server, onServerUpdated }) {
  const t = useT();
  const ed = useRulesEditor(server, { onServerUpdated });
  const [preview, setPreview] = useState(false);
  const previewServer = useMemo(() => {
    const n = draftsForSave(ed.drafts);
    return { ...server, rules: n.ok ? n.rules : ed.saved, rulesText: null };
  }, [server, ed.drafts, ed.saved]);
  return (
    <div className="rsc-pane" data-testid="rsc-pane">
      <div className="rsc-pane-actions">
        {ed.screening ? <span className="rsc-nav-badge">{t("rsc.set.on")}</span> : null}
        <button type="button" className="rsc-btn is-ghost" onClick={() => setPreview(true)} disabled={!ed.drafts.length} data-testid="rsc-preview">
          <Eye size={16} aria-hidden="true" />
          {t("rsc.set.preview")}
        </button>
        <button type="button" className="rsc-btn" onClick={() => void ed.save()} disabled={ed.busy || !ed.dirty} data-testid="rsc-save">
          {ed.busy ? t("rsc.set.saving") : t("rsc.set.save")}
        </button>
      </div>
      {ed.error ? <p className="rsc-note is-bad">{ed.error}</p> : null}
      {ed.loaded ? <RulesSettingsBody server={server} ed={ed} /> : <div className="rsc-loading" aria-busy="true" />}
      {preview ? <RulesCard server={previewServer} view="preview" onClose={() => setPreview(false)} /> : null}
    </div>
  );
}

/** Settings nav of the desk (only sections this member can open). */
function deskNav(server) {
  const can = (perm) => Boolean(server?.isOwner) || serverHasPermission(server, perm);
  return [
    can("MANAGE_GUILD") && { key: "overview", icon: Settings, label: "rsc.nav.overview" },
    can("MANAGE_ROLES") && { key: "roles", icon: Shield, label: "rsc.nav.roles" },
    { key: "rules", icon: BookOpen, label: "rsc.nav.rules" },
    can("CREATE_INSTANT_INVITE") && { key: "invites", icon: Link2, label: "rsc.nav.invites" },
    { key: "expressions", icon: Smile, label: "rsc.nav.expressions" },
    can("BAN_MEMBERS") && { key: "bans", icon: Ban, label: "rsc.nav.moderation" },
    can("VIEW_AUDIT_LOG") && { key: "audit", icon: History, label: "rsc.nav.audit" },
  ].filter(Boolean);
}

/** Desktop window: Sunucu ayarları › Kurallar. */
export default function RulesSettingsDesk({ server, onClose, onNavigate, onServerUpdated }) {
  const t = useT();
  const ref = useRef(null);
  const ed = useRulesEditor(server, { onServerUpdated });
  const [preview, setPreview] = useState(false);
  const nav = useMemo(() => deskNav(server), [server]);

  const tryClose = useCallback(async () => {
    if (ed.busy) return;
    if (ed.dirty) {
      const ok = await confirmAction({
        title: t("rsc.set.unsaved"),
        message: "",
        confirmLabel: t("rsc.set.discard"),
        cancelLabel: t("rsc.set.cancel"),
        danger: true,
      });
      if (!ok) return;
    }
    onClose?.();
  }, [ed.busy, ed.dirty, onClose, t]);
  useEscapeClose(tryClose, { enabled: !preview && !ed.busy });
  useModalFocus(!preview, ref, { allowTextFocus: false, textFallback: false });

  const previewServer = useMemo(() => {
    const n = draftsForSave(ed.drafts);
    return { ...server, rules: n.ok ? n.rules : ed.saved, rulesText: null };
  }, [server, ed.drafts, ed.saved]);

  return (
    <OverlayPortal>
      <div className="rsc-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) void tryClose(); }}>
        <div ref={ref} className="rsc-desk" role="dialog" aria-modal="true" aria-labelledby="rsc-desk-title" data-testid="rsc-desk">
          <nav className="rsc-nav" aria-label={t("rsc.set.settingsSub")}>
            <div className="rsc-nav-id">
              <span className="rsc-mark is-sm" aria-hidden="true">
                {server?.iconUrl ? <img src={server.iconUrl} alt="" /> : String(serverDisplayName(server) || "").slice(0, 2).toLocaleUpperCase()}
              </span>
              <span className="rsc-nav-names">
                <b>{serverDisplayName(server)}</b>
                <span>{t("rsc.set.settingsSub")}</span>
              </span>
            </div>
            {nav.map((it) => {
              const Ic = it.icon;
              const on = it.key === "rules";
              return (
                <button
                  key={it.key}
                  type="button"
                  className={`rsc-nav-item${on ? " is-on" : ""}`}
                  aria-current={on ? "page" : undefined}
                  onClick={() => (on ? null : onNavigate?.(it.key))}
                >
                  <Ic size={17} aria-hidden="true" />
                  <span>{t(it.label)}</span>
                  {on && ed.screening ? <span className="rsc-nav-badge">{t("rsc.set.on")}</span> : null}
                </button>
              );
            })}
          </nav>
          <div className="rsc-desk-pane">
            <header className="rsc-desk-head">
              <h2 id="rsc-desk-title">{t("rsc.set.title")}</h2>
              <button type="button" className="rsc-btn is-ghost" onClick={() => setPreview(true)} disabled={!ed.drafts.length} data-testid="rsc-preview">
                <Eye size={16} aria-hidden="true" />
                {t("rsc.set.preview")}
              </button>
              <button type="button" className="rsc-btn" onClick={() => void ed.save()} disabled={ed.busy || !ed.dirty} data-testid="rsc-save">
                {ed.busy ? t("rsc.set.saving") : t("rsc.set.save")}
              </button>
              <button type="button" className="rsc-x" onClick={() => void tryClose()} aria-label={t("rsc.set.close")}>
                <X size={16} />
              </button>
            </header>
            {ed.error ? <p className="rsc-note is-bad">{ed.error}</p> : null}
            <div className="rsc-desk-scroll">
              <RulesSettingsBody server={server} ed={ed} />
            </div>
          </div>
        </div>
      </div>
      {preview ? <RulesCard server={previewServer} view="preview" onClose={() => setPreview(false)} /> : null}
    </OverlayPortal>
  );
}
