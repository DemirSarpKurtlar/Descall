/**
 * Ayarlar > Güvenlik (tab id "security"), owner pick Settings v4 draft A.
 *   score card (0-100 from src/lib/securityScore.js, same checks as Hesabım) with one-click
 *   suggestions, four number tiles, Giriş bilgileri (e-mail change, password change with a code),
 *   İki adımlı doğrulama (authenticator + backup codes, e-mail sign-in code), Passkey'ler,
 *   Aktif oturumlar, and on the side Giriş uyarıları, Bağlı giriş hesapları, Güvenilir cihazlar,
 *   Uygulama kilidi (desktop only), then Engellenen kullanıcılar and Tehlikeli bölge.
 * Every existing function of the old page stays (flows moved to SecurityTabData / Flows).
 */
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock,
  Fingerprint,
  KeyRound,
  Layout,
  Link2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Monitor,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserX,
  Bell,
} from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import { SetupSheet, CodeSheet } from "../TwoFactorCard.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { scoreIfDone } from "../../../lib/securityScore";
import { orderSessions, lastSignIn, maskIp } from "../../../lib/sessionDevice";
import { idleDays } from "../../../lib/securityScore";
import { isGoogleSignInOffered } from "../../../lib/googleSignInOffer";
import { isNativeIOS } from "../../../lib/platform.js";
import { formatDate, formatList, formatRelativeTime } from "../../../i18n/format.js";
import { useAccountSecurity } from "./SecurityTabData.js";
import { Btn, Card, Note, Pill, Ring, Row, Seg, Switch } from "./SecurityTabKit.jsx";
import { DeleteDialog, EmailChangeFlow, PasswordFlow, ProviderRow } from "./SecurityTabFlows.jsx";
import { longDate, sessionIconKind, sessionPlace, sessionTitle, sessionWhen } from "./SecurityTabText.js";
import SecurityTabAppLock from "./SecurityTabAppLock.jsx";
import "../../../styles/settings-v4-security.css";

const KIND_ICON = { desktop: Monitor, phone: Smartphone, tablet: Smartphone, browser: Layout };
const SUGGEST_ICON = { regenCodes: KeyRound, closeSession: Clock, setupApp: Smartphone, verifyEmail: Mail, setPassword: KeyRound, addPasskey: Fingerprint, alertsOn: Bell, addMethod: Link2 };

/** Passkey center intent for the next open (add / a passkey), read by UserPanel's security case. */
let pendingPasskeyIntent = null;
export function takePasskeyIntent() {
  const v = pendingPasskeyIntent;
  pendingPasskeyIntent = null;
  return v;
}

function useNarrow(ref, limit) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w > 0 && w < limit;
}

export default function SecurityTab({ me, onOpenPasskeys, onDeleted, refreshMeFromServer }) {
  const { t, locale } = useLocale();
  const rootRef = useRef(null);
  const scoreRef = useRef(null);
  const loginRef = useRef(null);
  const linkedRef = useRef(null);
  const narrow = useNarrow(rootRef, 640);
  const sec = useAccountSecurity({ me, t, refreshMeFromServer, withBlocked: true });
  const { overview, score, sessions, passkeys } = sec;
  const [sheet, setSheet] = useState(null); // setup | regen | disable
  const [emailOpen, setEmailOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);

  const emailVerified = Boolean(me?.email && sec.email.verified);
  const twoFactor = overview?.twoFactor || {};
  const hasPassword = sec.hasPassword;
  const ordered = orderSessions(sessions);
  const staleIds = new Set(score.stale.map((s) => s.id));
  const googleLinkable = Boolean(overview?.providers?.google?.available) && isGoogleSignInOffered();
  const appleLinkable = isNativeIOS();
  const changed = () => {
    sec.loadOverview();
    refreshMeFromServer?.();
  };
  const openPasskeys = (intent) => {
    pendingPasskeyIntent = intent || null;
    onOpenPasskeys?.();
  };
  const startPassword = () => {
    if (sec.password.stage !== "code") sec.password.request();
    loginRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const startEmail = () => {
    if (emailVerified) sec.email.start();
    setEmailOpen(true);
    loginRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const runCheck = async () => {
    setChecking(true);
    setChecked(false);
    await Promise.all([sec.loadOverview(), sec.loadSessions(), Promise.resolve(sec.loadPasskeys())]);
    setChecking(false);
    setChecked(true);
    scoreRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    scoreRef.current?.focus?.({ preventScroll: true });
  };

  const suggestion = (s) => {
    switch (s.action) {
      case "regenCodes":
        return { title: t("s4acc.sec.sgRegen"), sub: t("s4acc.acc.recoveryLeft", { left: twoFactor.recoveryLeft || 0, total: 10 }), label: t("s4acc.acc.renew"), run: () => setSheet("regen"), tone: "w" };
      case "closeSession":
        return {
          title: t("s4acc.sec.sgStale"),
          sub: t("s4acc.sec.sgStaleSub", { device: sessionTitle(t, s.session), days: idleDays(s.session) }),
          label: t("s4acc.sec.close"),
          run: () => sec.handleRevokeSession(s.session.id),
          tone: "w",
        };
      case "setupApp":
        return { title: t("s4acc.sec.sgApp"), sub: t("s4acc.sec.sgAppSub"), label: t("s4acc.acc.turnOn"), run: () => setSheet("setup"), tone: "b" };
      case "verifyEmail":
        return { title: t("s4acc.sec.sgEmail"), sub: t("s4acc.sec.sgEmailSub"), label: t("Verify"), run: startEmail, tone: "w" };
      case "setPassword":
        return { title: t("s4acc.sec.sgPassword"), sub: t("s4acc.sec.sgPasswordSub"), label: t("s4acc.acc.setPassword"), run: startPassword, tone: "w" };
      case "addPasskey":
        return { title: t("s4acc.sec.sgPasskey"), sub: t("s4acc.sec.sgPasskeySub"), label: t("s4acc.sec.add"), run: () => openPasskeys({ add: true }), tone: "b" };
      case "alertsOn":
        return { title: t("s4acc.sec.sgAlerts"), sub: t("s4acc.sec.sgAlertsSub"), label: t("s4acc.acc.turnOn"), run: () => sec.alerts.save({ newDevice: true }), tone: "b" };
      case "addMethod":
        return { title: t("s4acc.sec.sgMethod"), sub: t("s4acc.sec.sgMethodSub"), label: t("s4acc.prov.link"), run: () => linkedRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), tone: "b" };
      default:
        return null;
    }
  };
  const shownSuggestions = score.suggestions.slice(0, 2);
  const after = scoreIfDone(score, shownSuggestions);
  const scoreTitle = t(`s4acc.sec.level.${score.level}`);

  /* number tiles */
  const methodNames = [
    hasPassword ? t("Password") : null,
    overview?.providers?.google?.linked ? "Google" : null,
    overview?.providers?.apple?.linked ? "Apple" : null,
    twoFactor.method === "totp" ? t("s4acc.sec.authApp") : twoFactor.method === "email" ? t("s4acc.sec.emailCodeShort") : null,
    passkeys.list.length ? t("s4acc.sec.passkeyWord") : null,
  ].filter(Boolean);
  const lastIn = lastSignIn(sessions);
  const lastSession = sessions.find((s) => s.createdAt === lastIn);
  const tiles = (
    <div className="s4s-tiles4">
      <div className="s4s-card s4s-kp" data-testid="s4s-tile-methods">
        <div className="s4s-kp-th"><span className="s4s-hi s4s-c-green" aria-hidden="true"><KeyRound size={15} /></span>{t("s4acc.sec.tileMethods")}{methodNames.length >= 3 ? <Pill tone="ok" icon={Check}>{t("s4acc.sec.strong")}</Pill> : null}</div>
        <div className="s4s-kp-big">{methodNames.length}<small>{t("s4acc.sec.active")}</small></div>
        <div className="s4s-kp-sub">{methodNames.length ? formatList(methodNames, locale) : t("s4acc.sec.none")}</div>
      </div>
      <div className="s4s-card s4s-kp" data-testid="s4s-tile-sessions">
        <div className="s4s-kp-th"><span className="s4s-hi s4s-c-blue" aria-hidden="true"><Monitor size={15} /></span>{t("Active sessions")}{score.stale.length ? <Pill tone="warn">{t("s4acc.sec.oldCount", { count: score.stale.length })}</Pill> : null}</div>
        <div className="s4s-kp-big">{sessions.length}<small>{t("s4acc.sec.device")}</small></div>
        <div className="s4s-kp-sub">{lastIn ? [t("s4acc.acc.lastSignIn", { when: formatRelativeTime(lastIn, locale) }), sessionPlace(lastSession, locale)].filter(Boolean).join(", ") : ""}</div>
      </div>
      <div className="s4s-card s4s-kp" data-testid="s4s-tile-passkeys">
        <div className="s4s-kp-th"><span className="s4s-hi s4s-c-indigo" aria-hidden="true"><Fingerprint size={15} /></span>{t("s4acc.sec.passkey")}</div>
        <div className="s4s-kp-big">{passkeys.list.length}<small>{t("s4acc.sec.saved")}</small></div>
        <div className="s4s-kp-sub">{passkeys.hidden ? t("s4acc.sec.passkeysOff") : passkeys.list.length ? formatList(passkeys.list.slice(0, 2).map((p) => p.name), locale) : t("s4acc.acc.passkeyNone")}</div>
      </div>
      <div className="s4s-card s4s-kp" data-testid="s4s-tile-codes">
        <div className="s4s-kp-th"><span className="s4s-hi s4s-c-orange" aria-hidden="true"><Lock size={15} /></span>{t("s4acc.sec.backupCodes")}</div>
        <div className="s4s-kp-big">{twoFactor.method === "totp" ? twoFactor.recoveryLeft || 0 : 0}<small>/ 10</small></div>
        {twoFactor.method === "totp" ? (
          <div className="s4s-dots" aria-hidden="true">
            {Array.from({ length: 10 }).map((_, i) => <i key={i} className={i < (twoFactor.recoveryLeft || 0) ? "" : "e"} />)}
          </div>
        ) : (
          <div className="s4s-kp-sub">{t("s4acc.acc.chkRecoveryNoneSub")}</div>
        )}
      </div>
    </div>
  );

  const scoreCard = (
    <section className="s4s-card s4s-score" ref={scoreRef} tabIndex={-1} aria-labelledby="s4s-score-h" data-testid="s4s-score">
      <div className="s4s-score-top">
        <Ring value={score.score} max={100} size={96} stroke={8} className="s4s-bigring" label={t("s4acc.sec.scoreLabel", { score: score.score })}>
          <strong>{score.score}</strong>
          <small>/ 100</small>
        </Ring>
        <div>
          <h2 id="s4s-score-h">{scoreTitle}</h2>
          <div className="s4s-score-st">
            {shownSuggestions.length ? t("s4acc.sec.scoreHint", { count: shownSuggestions.length, score: after }) : t("s4acc.sec.scoreAllDone")}
          </div>
        </div>
      </div>
      {shownSuggestions.length ? (
        <div className="s4s-sugg">
          {shownSuggestions.map((s) => {
            const v = suggestion(s);
            if (!v) return null;
            const I = SUGGEST_ICON[s.action] || Shield;
            return (
              <div className="s4s-sg" key={`${s.id}-${s.action}`} data-testid={`s4s-suggest-${s.action}`}>
                <span className={`s4s-si s4s-si-${v.tone}`} aria-hidden="true"><I size={15} /></span>
                <span className="s4s-tx"><b>{v.title}</b><small>{v.sub}</small></span>
                <Btn onClick={v.run}>{v.label}</Btn>
              </div>
            );
          })}
        </div>
      ) : null}
      {checked ? <p className="s4s-flow-msg" role="status">{t("s4acc.sec.checkDone")}</p> : null}
    </section>
  );

  /* Giriş bilgileri */
  const pwChanged = overview?.account?.passwordChangedAt;
  const loginCard = (
    <div ref={loginRef}>
      <Card title={t("s4acc.sec.loginTitle")} sub={t("s4acc.sec.loginSub")} icon={Mail} tone="brand" testId="s4s-login">
        <Row
          icon={Mail}
          title={<>{me?.email || t("Email address")} {me?.email ? (emailVerified ? <Pill tone="ok" icon={Check}>{t("Verified")}</Pill> : <Pill tone="warn">{t("s4acc.acc.unverified")}</Pill>) : null}</>}
          sub={emailVerified ? t("Verified, used for sign-in codes and account alerts.") : t("Verify your email to enable two-factor authentication.")}
          testId="s4s-email-row"
        >
          {!emailOpen ? (
            <Btn onClick={startEmail} data-testid="s4s-email-change">{me?.email ? t("s4acc.sec.changeEmail") : t("s4acc.acc.addEmail")}</Btn>
          ) : null}
        </Row>
        {emailOpen || (me?.email && !emailVerified) || !me?.email ? (
          <div className="s4s-flowwrap">
            <EmailChangeFlow sec={sec} me={me} t={t} />
            {emailOpen && sec.email.stage === "idle" && !sec.email.editing ? (
              <div className="s4s-flow-ft"><Btn kind="ghost" size="md" onClick={() => setEmailOpen(false)}>{t("Cancel")}</Btn></div>
            ) : null}
          </div>
        ) : null}
        <Row
          icon={KeyRound}
          title={hasPassword === false ? t("s4acc.sec.noPasswordTitle") : t("Password")}
          sub={
            hasPassword === false
              ? t("s4acc.acc.chkNoPasswordSub")
              : pwChanged
                ? t("s4acc.sec.pwChangedSub", { date: longDate(pwChanged, locale) })
                : t("s4acc.sec.pwSub")
          }
          testId="s4s-password-row"
        >
          {sec.password.stage === "code" ? (
            <Pill tone="brand">{t("s4acc.sec.codeSent")}</Pill>
          ) : !sec.password.noEmail && emailVerified ? (
            <Btn onClick={sec.password.request} disabled={sec.password.busy} data-testid="s4s-password-start">
              {sec.password.busy ? t("Sending…") : hasPassword === false ? t("s4acc.acc.setPassword") : t("s4acc.sec.changePassword")}
            </Btn>
          ) : null}
        </Row>
        {sec.password.stage === "code" ? (
          <div className="s4s-flowwrap"><PasswordFlow sec={sec} me={me} t={t} /></div>
        ) : sec.password.noEmail ? (
          <div className="s4s-flowwrap">
            <Note tone="err">{sec.password.notice}</Note>
            <a className="s4s-lnk" href={`mailto:${sec.password.supportEmail}`}>{sec.password.supportEmail}</a>
          </div>
        ) : sec.password.notice ? (
          <div className="s4s-flowwrap"><p className="s4s-flow-msg" role="status">{sec.password.notice}</p></div>
        ) : null}
      </Card>
    </div>
  );

  /* İki adımlı doğrulama */
  const totpOn = Boolean(twoFactor.totpEnabled);
  const e2 = sec.emailCode2fa;
  const twoStepCard = (
    <Card
      title={t("Two-Factor Authentication")}
      sub={t("s4acc.sec.twoStepSub")}
      icon={ShieldCheck}
      tone="green"
      testId="s4s-2fa"
      action={twoFactor.adminRequired ? <Pill tone="mut" icon={Shield}>{t("s4acc.sec.adminRequired")}</Pill> : null}
    >
      <Row
        icon={Smartphone}
        iconTone={totpOn ? "ok" : "soft"}
        title={<>{t("tfa.appTitle")} {totpOn ? <Pill tone="ok">{t("tfa.on")}</Pill> : <Pill tone="mut">{t("tfa.recommended")}</Pill>}</>}
        sub={
          totpOn
            ? t("s4acc.sec.appOnSub", { date: longDate(twoFactor.enabledAt, locale), count: twoFactor.recoveryLeft || 0 })
            : twoFactor.totpAvailable === false
              ? t("tfa.unavailable")
              : t("tfa.offSub")
        }
        testId="s4s-totp-row"
      >
        {totpOn ? (
          <>
            <Btn icon={RefreshCw} onClick={() => setSheet("regen")} data-testid="s4s-regen">{t("tfa.newCodes")}</Btn>
            {twoFactor.adminRequired ? null : <Btn kind="danger" onClick={() => setSheet("disable")}>{t("tfa.turnOff")}</Btn>}
          </>
        ) : (
          <Btn kind="pri" icon={KeyRound} disabled={twoFactor.totpAvailable === false} onClick={() => setSheet("setup")} data-testid="s4s-totp-setup">{t("tfa.setUp")}</Btn>
        )}
      </Row>
      <Row
        icon={Mail}
        title={t("tfa.emailTitle")}
        sub={
          totpOn
            ? t("s4acc.sec.emailCodeWhileApp")
            : emailVerified
              ? t("Get a sign-in code emailed to you on every new login.")
              : t("Verify your email above to unlock this.")
        }
        testId="s4s-email2fa-row"
      >
        <Switch checked={e2.on && !totpOn} disabled={totpOn || !emailVerified || e2.busy} onChange={e2.toggle} label={t("tfa.emailTitle")} testId="s4s-email2fa" />
      </Row>
      {e2.prompt ? (
        <div className="s4s-flowwrap">
          <div className="s4s-flow">
            {hasPassword !== false ? <p className="s4s-flow-h"><span>{t("Enter your password to turn off two-factor authentication.")}</span></p> : null}
            <div className="s4s-inline">
              {hasPassword === false ? (
                <input className="s4s-inp-plain" inputMode="numeric" maxLength={6} placeholder="123456" aria-label={t("Verification code")} value={e2.secret} onChange={(ev) => e2.setSecret(ev.target.value.replace(/\D/g, ""))} />
              ) : (
                <input className="s4s-inp-plain" type="password" placeholder={t("Password")} aria-label={t("Password")} autoComplete="current-password" value={e2.secret} onChange={(ev) => e2.setSecret(ev.target.value)} />
              )}
              <Btn kind="pri" size="md" onClick={e2.confirmOff} disabled={e2.busy || !e2.secret || (hasPassword === false && e2.secret.length !== 6)}>{t("Confirm")}</Btn>
              <Btn kind="ghost" size="md" onClick={e2.cancelOff}>{t("Cancel")}</Btn>
            </div>
          </div>
        </div>
      ) : null}
      {e2.notice ? <div className="s4s-flowwrap"><p className="s4s-flow-msg" role="alert">{e2.notice}</p></div> : null}
    </Card>
  );

  /* Passkey'ler */
  const passkeyCard = passkeys.hidden ? null : (
    <Card title={t("passkey.settings.title")} sub={t("s4acc.sec.passkeySub")} icon={Fingerprint} tone="indigo" testId="s4s-passkeys">
      {passkeys.list.slice(0, 3).map((p) => (
        <Row
          key={p.id}
          iconNode={<span className="s4s-dev" aria-hidden="true"><Fingerprint size={17} /></span>}
          title={p.name}
          sub={[
            p.createdAt ? t("s4acc.sec.addedOn", { date: longDate(p.createdAt, locale) }) : "",
            p.lastUsedAt ? t("s4acc.sec.lastUsed", { when: formatRelativeTime(p.lastUsedAt, locale) }) : "",
          ].filter(Boolean).join(" · ")}
          testId="s4s-passkey"
        >
          <button type="button" className="s4s-btn s4s-btn-ghost s4s-btn-sm s4s-btn-icon" aria-label={t("s4acc.sec.passkeyOptions", { name: p.name })} onClick={() => openPasskeys({ id: p.id })}>
            <MoreHorizontal size={16} />
          </button>
        </Row>
      ))}
      {!passkeys.list.length && passkeys.loaded ? <Row sub={t("s4acc.sec.passkeyEmpty")} /> : null}
      <div className="s4s-addrow">
        <Btn kind="pri" icon={Plus} onClick={() => openPasskeys({ add: true })} data-testid="s4s-passkey-add">{t("s4acc.sec.addPasskey")}</Btn>
        <Btn onClick={() => openPasskeys(null)} data-testid="passkey-entry">{t("s4acc.sec.openCenter")}<ChevronRight size={14} aria-hidden="true" /></Btn>
      </div>
    </Card>
  );

  /* Aktif oturumlar */
  const sessionsCard = (
    <Card
      title={t("Active sessions")}
      sub={t("s4acc.sec.sessionsSub")}
      icon={Monitor}
      tone="blue"
      testId="s4s-sessions"
      action={sessions.length > 1 ? <Btn kind="danger" icon={LogOut} onClick={sec.handleRevokeOthers} data-testid="s4s-revoke-others">{t("s4acc.sec.closeOthers")}</Btn> : null}
    >
      {sec.sessionNotice ? <div className="s4s-flowwrap"><p className="s4s-flow-msg" role="status">{sec.sessionNotice}</p></div> : null}
      {sec.sessionsLoading && !sessions.length ? (
        <Row sub={t("Loading…")} />
      ) : sec.sessionsFailed && !sessions.length ? (
        <div className="s4s-empty" role="alert"><span>{t("uset.security.sessionsFailed")}</span><Btn onClick={sec.loadSessions}>{t("uset.profile.retry")}</Btn></div>
      ) : !sessions.length ? (
        <Row sub={t("No active sessions found.")} />
      ) : (
        ordered.map((s) => {
          const I = KIND_ICON[sessionIconKind(s)] || Monitor;
          const stale = staleIds.has(s.id);
          const place = sessionPlace(s, locale);
          const meta = [place, s.ip && s.ip !== "unknown" ? maskIp(s.ip) : "", sessionWhen(t, s, locale) || (s.lastActiveAt ? formatDate(s.lastActiveAt, locale, { dateStyle: "medium" }) : "")].filter(Boolean);
          return (
            <div className="s4s-row s4s-ses" key={s.id} data-testid="s4s-session">
              <span className={`s4s-dev${s.current ? " is-cur" : stale ? " is-old" : ""}`} aria-hidden="true"><I size={17} /></span>
              <div className="s4s-rl">
                <b>
                  {sessionTitle(t, s)}
                  {s.current ? <Pill tone="brand">{t("This device")}</Pill> : null}
                  {s.method === "passkey" ? <Pill tone="mut">{t("passkey.settings.sessionMethod")}</Pill> : null}
                  {stale ? <Pill tone="warn">{t("s4acc.sec.idleFor", { count: idleDays(s) })}</Pill> : null}
                </b>
                <span className="s4s-meta">
                  {place ? <MapPin size={12} aria-hidden="true" /> : null}
                  {meta.map((m, i) => (
                    <span key={i} className="s4s-meta-i">{i ? <i className="s4s-sep" aria-hidden="true" /> : null}{m}</span>
                  ))}
                </span>
              </div>
              {!s.current ? (
                <div className="s4s-acts">
                  <Btn kind={stale ? "sec" : "ghost"} onClick={() => sec.handleRevokeSession(s.id)}>{t("End session")}</Btn>
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </Card>
  );

  /* Side column */
  const prefs = overview?.prefs;
  const alertsCard = overview?.ready ? (
    <Card title={t("s4acc.sec.alertsTitle")} icon={Bell} tone="red" className="s4s-side" testId="s4s-alerts">
      <Row title={t("s4acc.sec.alertNew")} sub={t("s4acc.sec.alertNewSub")}>
        <Switch checked={prefs.newDevice} onChange={(v) => sec.alerts.save({ newDevice: v })} label={t("s4acc.sec.alertNew")} testId="s4s-alert-new" />
      </Row>
      <Row title={t("s4acc.sec.alertFailed")} sub={t("s4acc.sec.alertFailedSub")}>
        <Switch checked={prefs.failedAttempts} onChange={(v) => sec.alerts.save({ failedAttempts: v })} label={t("s4acc.sec.alertFailed")} testId="s4s-alert-failed" />
      </Row>
      <Row title={t("s4acc.sec.alertChange")} sub={t("s4acc.sec.alertChangeSub")}>
        <Switch checked disabled label={t("s4acc.sec.alertChange")} testId="s4s-alert-change" />
      </Row>
      <div className="s4s-sidepad">
        <span className="s4s-kicker">{t("s4acc.sec.alertWhere")}</span>
        <Seg
          value={prefs.channel}
          onChange={(v) => sec.alerts.save({ channel: v })}
          label={t("s4acc.sec.alertWhere")}
          testId="s4s-alert-channel"
          options={[
            { value: "email", label: t("s4acc.sec.chEmail") },
            { value: "app", label: t("s4acc.sec.chApp") },
            { value: "both", label: t("s4acc.sec.chBoth") },
          ]}
        />
        {!emailVerified && prefs.channel !== "app" ? <p className="s4s-hint">{t("s4acc.sec.alertNeedsEmail")}</p> : null}
        {sec.alerts.error ? <p className="s4s-flow-msg is-err" role="alert">{sec.alerts.error}</p> : null}
      </div>
    </Card>
  ) : null;

  const linkedCard = (
    <div ref={linkedRef}>
      <Card title={t("s4acc.sec.linkedTitle")} icon={Link2} tone="teal" className="s4s-side" testId="s4s-linked">
        <ProviderRow provider="google" overview={overview} sec={sec} me={me} t={t} onChanged={changed} linkable={googleLinkable} Row={Row} />
        <ProviderRow provider="apple" overview={overview} sec={sec} me={me} t={t} onChanged={changed} linkable={appleLinkable} Row={Row} />
        <div className="s4s-sidepad"><p className="s4s-hint">{t("s4acc.acc.methodsNote")}</p></div>
      </Card>
    </div>
  );

  const trusted = overview?.trusted;
  const trustedCard = overview?.ready && trusted?.ready ? (
    <Card title={t("s4acc.sec.trustedTitle")} icon={ShieldCheck} tone="mint" className="s4s-side" testId="s4s-trusted">
      <Row
        title={t("s4acc.sec.trustThis")}
        sub={!twoFactor.method ? t("s4acc.sec.trustNeeds2fa") : trusted.currentAvailable ? t("s4acc.sec.trustThisSub") : t("s4acc.sec.trustNoDevice")}
      >
        <Switch
          checked={Boolean(trusted.current)}
          disabled={sec.trust.busy || !trusted.currentAvailable || (!trusted.current && !twoFactor.method)}
          onChange={sec.trust.toggle}
          label={t("s4acc.sec.trustThis")}
          testId="s4s-trust-this"
        />
      </Row>
      <Row
        title={t("s4acc.sec.trustedCount", { count: trusted.devices.length })}
        sub={trusted.devices.length ? formatList(trusted.devices.map((d) => (d.current ? t("s4acc.sec.thisComputer") : d.label)), locale) : t("s4acc.sec.trustedNone")}
      >
        {trusted.devices.length ? <Btn kind="ghost" onClick={sec.trust.clear} disabled={sec.trust.busy} data-testid="s4s-trust-clear">{t("s4acc.sec.clear")}</Btn> : null}
      </Row>
      {sec.trust.error ? <div className="s4s-sidepad"><p className="s4s-flow-msg is-err" role="alert">{sec.trust.error}</p></div> : null}
    </Card>
  ) : null;

  /* Engellenen kullanıcılar + Tehlikeli bölge */
  const blockedCard = (
    <Card
      title={<>{t("Blocked users")} {!sec.blockedLoading && !sec.blockedFailed ? <span className="s4s-count">{sec.blockedUsers.length}</span> : null}</>}
      sub={t("s4acc.sec.blockedSub")}
      icon={UserX}
      tone="gray"
      testId="s4s-blocked"
    >
      {sec.blockedLoading ? (
        <Row sub={t("Loading…")} />
      ) : sec.blockedFailed && !sec.blockedUsers.length ? (
        <div className="s4s-empty" role="alert"><span>{t("uset.security.blockedFailed")}</span><Btn onClick={sec.loadBlocked}>{t("uset.profile.retry")}</Btn></div>
      ) : !sec.blockedUsers.length ? (
        <Row sub={t("No blocked users")} />
      ) : (
        <div className="s4s-blk">
          {sec.blockedUsers.map((u) => (
            <div className="s4s-bu" key={u.id} data-testid="s4s-blocked-user">
              <div className="s4s-who">
                <Avatar name={u.username} size={36} user={u} />
                <div className="s4s-nm"><b>{u.displayName || u.username}</b><small>@{u.username}</small></div>
              </div>
              <Btn kind="ghost" icon={UserX} onClick={() => sec.handleUnblock(u.id)}>{t("Unblock")}</Btn>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
  const dangerCard = (
    <section className="s4s-card s4s-danger" aria-labelledby="s4s-dz-h" data-testid="s4s-danger">
      <h3 id="s4s-dz-h"><AlertTriangle size={16} aria-hidden="true" />{t("Danger zone")}</h3>
      <p>{t("Deleting your account signs you out everywhere right away. After 14 days your profile, email, friends and private data are permanently deleted. Messages you sent in shared chats stay as “Deleted user”. Signing in again within 14 days cancels the deletion.")}</p>
      <Btn kind="dangerfill" size="md" icon={Trash2} onClick={() => setDeleteOpen(true)} data-testid="s4s-delete">{t("Delete account")}</Btn>
    </section>
  );

  const side = [alertsCard, linkedCard, trustedCard, <SecurityTabAppLock key="lock" t={t} />];

  return (
    <div ref={rootRef} className={`s4s-root s4s-sec${narrow ? " is-narrow" : ""}`} data-testid="s4s-root">
      <div className="s4s-hdr">
        <p className="s4s-lead">{t("s4acc.sec.lead")}</p>
        <Btn size="md" icon={checking ? RefreshCw : ShieldCheck} onClick={runCheck} disabled={checking} data-testid="s4s-run-check">{t("s4acc.sec.runCheck")}</Btn>
      </div>
      {!emailVerified ? <Note icon={AlertTriangle} tone="warn">{t("Verify your email to protect this account and to turn on two-factor sign-in.")}</Note> : null}

      <div className="s4s-sum">
        {scoreCard}
        {tiles}
      </div>

      {narrow ? (
        <>
          <h4 className="s4s-group">{t("s4acc.sec.groupSignIn")}</h4>
          {loginCard}
          {twoStepCard}
          {passkeyCard}
          <h4 className="s4s-group">{t("s4acc.sec.groupDevices")}</h4>
          {sessionsCard}
          {trustedCard}
          <SecurityTabAppLock t={t} />
          <h4 className="s4s-group">{t("s4acc.sec.groupAlerts")}</h4>
          {alertsCard}
          {linkedCard}
          {blockedCard}
          {dangerCard}
        </>
      ) : (
        <>
          <div className="s4s-main2">
            <div className="s4s-col">
              {loginCard}
              {twoStepCard}
              {passkeyCard}
              {sessionsCard}
            </div>
            <div className="s4s-col">{side}</div>
          </div>
          <div className="s4s-bottom">
            {blockedCard}
            {dangerCard}
          </div>
        </>
      )}

      <SetupSheet open={sheet === "setup"} onClose={() => setSheet(null)} onDone={changed} t={t} />
      <CodeSheet open={sheet === "regen" || sheet === "disable"} mode={sheet === "disable" ? "disable" : "regen"} status={{ hasPassword }} onClose={() => setSheet(null)} onDone={changed} t={t} />
      <DeleteDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} onDeleted={onDeleted} sec={sec} me={me} t={t} />
    </div>
  );
}

