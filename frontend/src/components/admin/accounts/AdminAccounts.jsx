/**
 * Yönetici Paneli › Hesap yönetimi (Dec 2026, owner pick draft A "Arama ve iki sütun",
 * docs/design/account-manage/draft-a.*). Owner only (section "accounts", OWNER_ONLY on the
 * server, OWNER_ONLY_TABS here). Left: search + ready filters; right: the chosen account's
 * Kimlik and Giriş cards and what was done on it. Works on every account, the owner's own and
 * the other admins included:
 *   - username / display name / e-mail: saved at once (the owner's "admin" username is fixed);
 *   - temporary password: random or typed by the owner, shown once, 24 hours, the person picks
 *     a new one at the next sign-in; never for the owner's own account, which changes its
 *     password with the current one instead;
 *   - close every session (own account: every other device), reset two-step verification.
 * Every write goes through adminFetch (step-up code) and the admin audit on the server.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { copyText } from "../../../lib/copyText.js";
import { Avatar } from "../../ui/Avatar";
import GlassCheckbox from "../../ui/GlassCheckbox";
import { AlertTriangle, Check, Clock, Copy, Crown, Dices, Eye, EyeOff, History, Info, KeyRound, Lock, RefreshCw, Search, ShieldCheck, LogOut, User } from "../../ui/Icon.jsx";
import { agoWhen, shortWhen } from "../dossier/dossierFormat.js";
import { FILTERS, canEditUsername, canTempPassword, emptyForm, errorKey, formChanges, historyText, passwordProblem, rowChips } from "./accountsModel.js";
import "../../../styles/admin-accounts.css";

const enc = encodeURIComponent;
const FILTER_COUNT = { noEmail: "noEmail", unverified: "unverified", temp: "temp", admins: "admins" };

function useErrText() {
  const { t } = useLocale();
  return useCallback((e) => {
    const key = errorKey(e?.code);
    return key ? t(key) : e?.message || t("acm.errGeneric");
  }, [t]);
}

function Chip({ kind }) {
  const { t } = useLocale();
  return <span className={`acm-chip is-${kind}`}>{kind === "owner" ? <Crown size={12} aria-hidden="true" /> : kind === "admin" ? <ShieldCheck size={12} aria-hidden="true" /> : null}{t(`acm.chip_${kind}`)}</span>;
}

function AccountList({ selectedId, onSelect, reloadKey }) {
  const { t, locale } = useLocale();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    const my = ++seq.current;
    const timer = setTimeout(() => {
      adminFetch(`/accounts?filter=${enc(filter)}&q=${enc(q.trim())}`)
        .then((r) => { if (my === seq.current) { setData(r); setErr(""); } })
        .catch(() => { if (my === seq.current) setErr(t("acm.listError")); });
    }, q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [q, filter, reloadKey, t]);

  const counts = data?.counts || {};
  return (
    <section className="acm-card acm-list" aria-label={t("acm.listLabel")}>
      <label className="acm-search">
        <Search size={18} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("acm.searchPh")} spellCheck={false} autoCapitalize="none" autoComplete="off" data-testid="acm-search" />
      </label>
      <div className="acm-filters" role="tablist">
        {FILTERS.map((f) => {
          const n = FILTER_COUNT[f] ? counts[FILTER_COUNT[f]] : null;
          return (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={`acm-filter is-${f}${filter === f ? " is-on" : ""}`} onClick={() => setFilter(f)}>
              {t(`acm.f_${f}`)}{typeof n === "number" ? <span className="acm-filter-n">{n.toLocaleString(locale)}</span> : null}
            </button>
          );
        })}
      </div>
      {err ? <p className="acm-err" role="alert">{err}</p> : null}
      <ul className="acm-rows">
        {!data && !err ? <li className="acm-hint">{t("acm.loading")}</li> : null}
        {data && !data.items.length ? <li className="acm-hint">{t("acm.empty")}</li> : null}
        {(data?.items || []).map((it) => (
          <li key={it.id}>
            <button type="button" className={`acm-row${it.id === selectedId ? " is-on" : ""}`} onClick={() => onSelect(it.id)} data-testid="acm-row">
              <Avatar size={40} name={it.displayName || it.username} imageUrl={it.avatarUrl} animate="none" frame={false} />
              <span className="acm-row-id">
                <b>{it.displayName || it.username}</b>
                <small>@{it.username}</small>
              </span>
              <span className="acm-row-chips">{rowChips(it).map((c) => <Chip key={c} kind={c} />)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="acm-note"><Eye size={16} aria-hidden="true" /><span>{t("acm.listNote")}</span></p>
    </section>
  );
}

function IdentityCard({ account, onSaved }) {
  const { t } = useLocale();
  const errText = useErrText();
  const [form, setForm] = useState(() => emptyForm(account));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  useEffect(() => { setForm(emptyForm(account)); setErr(""); setOk(false); }, [account.id, account.username, account.email, account.displayName, account.emailVerified]);
  const changes = formChanges(account, form);
  const dirty = Object.keys(changes).length > 0;
  const save = async () => {
    if (!dirty || busy) return;
    setBusy(true); setErr(""); setOk(false);
    try {
      await adminFetch(`/accounts/${enc(account.id)}`, { method: "PATCH", body: JSON.stringify(changes) });
      setOk(true);
      onSaved?.();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const set = (k) => (e) => { setOk(false); setForm((f) => ({ ...f, [k]: e.target.value })); };
  return (
    <section className="acm-card">
      <h3 className="acm-h"><User size={18} aria-hidden="true" />{t("acm.identity")}</h3>
      <p className="acm-sub">{t("acm.identitySub")}</p>
      <label className="acm-field">
        <span>{t("acm.username")}</span>
        <span className="acm-input-wrap">
          <i aria-hidden="true">@</i>
          <input className="acm-input" value={form.username} onChange={set("username")} maxLength={24} disabled={!canEditUsername(account)} spellCheck={false} autoCapitalize="none" autoComplete="off" data-testid="acm-username" />
        </span>
        {!canEditUsername(account) ? <small className="acm-hint">{t("acm.ownerUsernameFixed")}</small> : null}
      </label>
      <label className="acm-field">
        <span>{t("acm.displayName")}</span>
        <input className="acm-input" value={form.displayName} onChange={set("displayName")} maxLength={32} autoComplete="off" />
      </label>
      <label className="acm-field">
        <span>{t("acm.email")}</span>
        <input className="acm-input" type="email" inputMode="email" value={form.email} onChange={set("email")} maxLength={254} placeholder={t("acm.emailPh")} spellCheck={false} autoCapitalize="none" autoComplete="off" />
      </label>
      <div className="acm-row-actions">
        {form.email.trim() ? (
          <label className="acm-check">
            <GlassCheckbox checked={form.emailVerified} onChange={(e) => { setOk(false); setForm((f) => ({ ...f, emailVerified: e.target.checked })); }} />
            <span>{t("acm.emailVerified")}</span>
          </label>
        ) : <span />}
        <button type="button" className="acm-btn is-primary" disabled={!dirty || busy} onClick={save} data-testid="acm-save">
          {busy ? t("acm.working") : ok ? <><Check size={16} aria-hidden="true" />{t("acm.saved")}</> : t("acm.save")}
        </button>
      </div>
      {err ? <p className="acm-err" role="alert">{err}</p> : null}
    </section>
  );
}

function TempPassword({ account, onDone }) {
  const { t, locale } = useLocale();
  const errText = useErrText();
  const [mode, setMode] = useState("random");
  const [typed, setTyped] = useState("");
  const [show, setShow] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setResult(null); setTyped(""); setAsking(false); setErr(""); setCopied(false); }, [account.id]);
  const tp = account.tempPassword || {};
  const problem = mode === "own" ? passwordProblem(typed) : "";
  const create = async () => {
    if (busy || problem) return;
    setBusy(true); setErr("");
    try {
      const body = mode === "own" ? { password: typed } : {};
      const r = await adminFetch(`/accounts/${enc(account.id)}/temp-password`, { method: "POST", body: JSON.stringify(body) });
      setResult({ password: r.password, expiresAt: r.expiresAt });
      setTyped(""); setAsking(false); setCopied(false);
      onDone?.();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!result) return;
    setCopied(Boolean(await copyText(result.password).catch(() => false)));
  };
  if (!tp.ready) return <p className="acm-warn"><AlertTriangle size={16} aria-hidden="true" />{t("acm.errNotReady")}</p>;
  return (
    <div className="acm-temp">
      {result ? (
        <>
          <div className="acm-secret" data-testid="acm-temp-result">
            <code translate="no">{result.password}</code>
            <button type="button" className="acm-btn" onClick={copy}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? t("acm.copied") : t("acm.copy")}</button>
          </div>
          <p className="acm-hint"><Clock size={14} aria-hidden="true" />{t("acm.tempUntil", { when: shortWhen(result.expiresAt, locale) })}</p>
        </>
      ) : tp.active && tp.expiresAt ? (
        <p className="acm-hint"><Clock size={14} aria-hidden="true" />{t("acm.tempActive", { when: shortWhen(tp.expiresAt, locale) })}</p>
      ) : null}
      <div className="acm-seg" role="radiogroup" aria-label={t("acm.tempMode")}>
        <button type="button" role="radio" aria-checked={mode === "random"} className={mode === "random" ? "is-on" : ""} onClick={() => { setMode("random"); setErr(""); }} data-testid="acm-mode-random"><Dices size={15} aria-hidden="true" />{t("acm.modeRandom")}</button>
        <button type="button" role="radio" aria-checked={mode === "own"} className={mode === "own" ? "is-on" : ""} onClick={() => { setMode("own"); setErr(""); }} data-testid="acm-mode-own"><KeyRound size={15} aria-hidden="true" />{t("acm.modeOwn")}</button>
      </div>
      {mode === "own" ? (
        <label className="acm-field">
          <span>{t("acm.ownPassword")}</span>
          <span className="acm-input-wrap">
            <input className="acm-input" type={show ? "text" : "password"} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={72} autoComplete="new-password" spellCheck={false} data-testid="acm-own-input" />
            <button type="button" className="acm-eye" onClick={() => setShow((v) => !v)} aria-label={show ? t("acm.hide") : t("acm.show")}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </span>
          {typed && problem ? <small className="acm-err">{t(problem)}</small> : <small className="acm-hint">{t("acm.ownPasswordHint")}</small>}
        </label>
      ) : null}
      {asking ? (
        <div className="acm-confirm" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{account.isAdmin ? t("acm.tempWarnAdmin") : account.hasPassword ? t("acm.tempWarn") : t("acm.tempWarnNoPw")}</span>
          <span className="acm-confirm-btns">
            <button type="button" className="acm-btn" onClick={() => setAsking(false)} disabled={busy}>{t("acm.cancel")}</button>
            <button type="button" className="acm-btn is-warn" onClick={create} disabled={busy} data-testid="acm-temp-confirm">{busy ? t("acm.working") : t("acm.tempConfirm")}</button>
          </span>
        </div>
      ) : (
        <button type="button" className="acm-btn is-wide" onClick={() => setAsking(true)} disabled={busy || Boolean(problem) || (mode === "own" && !typed)} data-testid="acm-temp-create">
          <KeyRound size={16} aria-hidden="true" />{tp.active || result ? t("acm.tempNew") : t("acm.tempCreate")}
        </button>
      )}
      {err ? <p className="acm-err" role="alert">{err}</p> : null}
    </div>
  );
}

function OwnPassword({ onDone }) {
  const { t } = useLocale();
  const errText = useErrText();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [closeOthers, setCloseOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  const problem = next ? passwordProblem(next) : "";
  const mismatch = again && again !== next;
  const ready = cur && next && !problem && again === next;
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setErr(""); setOk(false);
    try {
      await adminFetch("/accounts/me/password", { method: "POST", body: JSON.stringify({ current: cur, next, closeOthers }) });
      setCur(""); setNext(""); setAgain(""); setOk(true);
      onDone?.();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="acm-temp">
      <label className="acm-field"><span>{t("acm.currentPassword")}</span><input className="acm-input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" data-testid="acm-cur" /></label>
      <label className="acm-field"><span>{t("acm.newPassword")}</span><input className="acm-input" type="password" value={next} onChange={(e) => setNext(e.target.value)} maxLength={72} autoComplete="new-password" data-testid="acm-next" />{problem ? <small className="acm-err">{t(problem)}</small> : null}</label>
      <label className="acm-field"><span>{t("acm.newPasswordAgain")}</span><input className="acm-input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} maxLength={72} autoComplete="new-password" />{mismatch ? <small className="acm-err">{t("acm.pwMismatch")}</small> : null}</label>
      <label className="acm-check"><GlassCheckbox checked={closeOthers} onChange={(e) => setCloseOthers(e.target.checked)} /><span>{t("acm.closeOthers")}</span></label>
      <button type="button" className="acm-btn is-primary is-wide" disabled={!ready || busy} onClick={save} data-testid="acm-own-save">{busy ? t("acm.working") : ok ? <><Check size={16} aria-hidden="true" />{t("acm.pwChanged")}</> : t("acm.changePassword")}</button>
      {err ? <p className="acm-err" role="alert">{err}</p> : null}
    </div>
  );
}

function ConfirmAction({ icon: Icon, label, warn, confirmLabel, onRun, testId }) {
  const { t } = useLocale();
  const errText = useErrText();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const run = async () => {
    setBusy(true); setErr("");
    try {
      setDone(await onRun());
      setAsking(false);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="acm-action">
      {asking ? (
        <div className="acm-confirm" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{warn}</span>
          <span className="acm-confirm-btns">
            <button type="button" className="acm-btn" onClick={() => setAsking(false)} disabled={busy}>{t("acm.cancel")}</button>
            <button type="button" className="acm-btn is-warn" onClick={run} disabled={busy} data-testid={`${testId}-confirm`}>{busy ? t("acm.working") : confirmLabel}</button>
          </span>
        </div>
      ) : (
        <button type="button" className="acm-btn is-wide" onClick={() => { setDone(""); setAsking(true); }} data-testid={testId}><Icon size={16} aria-hidden="true" />{label}</button>
      )}
      {done ? <p className="acm-ok" role="status"><Check size={14} aria-hidden="true" />{done}</p> : null}
      {err ? <p className="acm-err" role="alert">{err}</p> : null}
    </div>
  );
}

function SignInCard({ account, onChanged }) {
  const { t } = useLocale();
  const temp = canTempPassword(account);
  return (
    <section className="acm-card">
      <h3 className="acm-h"><KeyRound size={18} aria-hidden="true" />{t("acm.signIn")}</h3>
      <p className="acm-sub">{account.isSelf ? t("acm.signInSubSelf") : t("acm.signInSub")}</p>
      {temp ? <TempPassword account={account} onDone={onChanged} /> : account.isSelf ? <OwnPassword onDone={onChanged} /> : <p className="acm-hint">{t("acm.ownerNoTemp")}</p>}
      <div className="acm-actions">
        <ConfirmAction
          icon={LogOut}
          testId="acm-revoke"
          label={account.isSelf ? t("acm.revokeOthers") : t("acm.revokeAll")}
          warn={account.isSelf ? t("acm.revokeOthersWarn") : t("acm.revokeAllWarn", { n: account.sessions })}
          confirmLabel={t("acm.revokeConfirm")}
          onRun={async () => {
            const r = await adminFetch(`/accounts/${enc(account.id)}/sessions/revoke-all`, { method: "POST", body: "{}" });
            onChanged?.();
            return t("acm.revoked", { n: r.removed ?? 0 });
          }}
        />
        {account.totp ? (
          <ConfirmAction
            icon={Lock}
            testId="acm-2fa"
            label={t("acm.reset2fa")}
            warn={t("acm.reset2faWarn")}
            confirmLabel={t("acm.reset2faConfirm")}
            onRun={async () => {
              await adminFetch(`/accounts/${enc(account.id)}/two-factor/reset`, { method: "POST", body: "{}" });
              onChanged?.();
              return t("acm.reset2faDone");
            }}
          />
        ) : <p className="acm-hint" data-testid="acm-no2fa"><Lock size={14} aria-hidden="true" />{t("acm.no2fa")}</p>}
      </div>
    </section>
  );
}

function HistoryCard({ account }) {
  const { t, locale } = useLocale();
  const items = account.history || [];
  return (
    <section className="acm-card acm-history">
      <h3 className="acm-h"><History size={18} aria-hidden="true" />{t("acm.history")}</h3>
      {items.length ? (
        <ul>
          {items.map((h, i) => {
            const { key, vars } = historyText(h);
            return (
              <li key={h.id || i} className={i === 0 ? "is-new" : ""}>
                <span>{t(key, vars)}</span>
                <time dateTime={h.at}>{agoWhen(h.at, locale)}</time>
              </li>
            );
          })}
        </ul>
      ) : <p className="acm-hint">{t("acm.historyEmpty")}</p>}
    </section>
  );
}

function AccountDetail({ id, onChanged }) {
  const { t, locale } = useLocale();
  const [account, setAccount] = useState(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let gone = false;
    setErr("");
    adminFetch(`/accounts/${enc(id)}`)
      .then((r) => { if (!gone) setAccount(r.account); })
      .catch(() => { if (!gone) setErr(t("acm.loadError")); });
    return () => { gone = true; };
  }, [id, tick, t]);
  const refresh = useCallback(() => { setTick((n) => n + 1); onChanged?.(); }, [onChanged]);
  if (err) return <p className="acm-err" role="alert">{err}</p>;
  if (!account || account.id !== id) return <p className="acm-hint">{t("acm.loading")}</p>;
  const chips = [];
  if (account.isSelf) chips.push(<Chip key="self" kind="self" />);
  if (account.isOwner) chips.push(<Chip key="owner" kind="owner" />);
  else if (account.isAdmin) chips.push(<Chip key="admin" kind="admin" />);
  if (!account.email) chips.push(<span key="ne" className="acm-chip is-noEmail"><AlertTriangle size={12} aria-hidden="true" />{t("acm.chip_noEmail")}</span>);
  return (
    <div className="acm-detail" data-testid="acm-detail">
      <header className="acm-card acm-hero">
        <Avatar size={64} name={account.displayName || account.username} imageUrl={account.avatarUrl} animate="none" frame={false} />
        <div className="acm-hero-id">
          <h2>{account.displayName || account.username}</h2>
          <p>
            @{account.username}
            {account.createdAt ? ` · ${t("acm.joined", { when: shortWhen(account.createdAt, locale) })}` : ""}
            {account.lastSeen ? ` · ${t("acm.lastSeen", { when: agoWhen(account.lastSeen, locale) })}` : ""}
          </p>
        </div>
        <div className="acm-hero-chips">
          {chips}
          <span className="acm-chip">{t("acm.sessions", { n: account.sessions })}</span>
        </div>
      </header>
      <div className="acm-grid">
        <IdentityCard account={account} onSaved={refresh} />
        <SignInCard account={account} onChanged={refresh} />
      </div>
      <HistoryCard account={account} />
    </div>
  );
}

export default function AdminAccounts({ initialUserId = null, meId = null }) {
  const { t } = useLocale();
  const [selected, setSelected] = useState(initialUserId || meId || null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => { if (initialUserId) setSelected(initialUserId); }, [initialUserId]);
  const onChanged = useCallback(() => setReloadKey((n) => n + 1), []);
  return (
    <div className="acm" data-testid="admin-accounts">
      <header className="acm-top">
        <div>
          <h1>{t("acm.title")}</h1>
          <p>{t("acm.lead")}</p>
        </div>
        <span className="acm-owner"><Crown size={15} aria-hidden="true" />{t("acm.ownerOnly")}</span>
      </header>
      <div className="acm-cols">
        <AccountList selectedId={selected} onSelect={setSelected} reloadKey={reloadKey} />
        {selected ? <AccountDetail id={selected} onChanged={onChanged} /> : (
          <section className="acm-card acm-pick"><Info size={18} aria-hidden="true" /><p>{t("acm.pick")}</p><button type="button" className="acm-btn" onClick={onChanged}><RefreshCw size={15} aria-hidden="true" />{t("acm.refresh")}</button></section>
        )}
      </div>
    </div>
  );
}
