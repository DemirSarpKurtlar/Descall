/**
 * Ayarlar > Hesabım (tab id "overview"), owner pick Settings v4 draft A.
 * Summary tiles (security 3/4, sessions, membership, status), Hesap bilgileri, Güvenlik kontrolü
 * with the new-device alert switch, Aktif oturumlar, Giriş yöntemleri, Hesap yönetimi (data
 * export, freeze, delete) and, on phones, Çıkış yap. Real data only: GET /api/auth/security/overview,
 * /api/auth/sessions, the passkey center; the score comes from src/lib/securityScore.js (same
 * checks as Güvenlik). Styles: styles/settings-v4-account.css (s4a-) + the shared s4s- kit.
 */
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  AtSign,
  Bell,
  Calendar,
  Check,
  ChevronRight,
  Copy,
  Download,
  Fingerprint,
  Hash,
  Info,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Pause,
  ShieldCheck,
  Smartphone,
  Trash2,
  Layout,
} from "../../ui/Icon.jsx";
import Modal from "../../ui/Modal.jsx";
import DataExportCard from "../DataExportCard.jsx";
import { SetupSheet, CodeSheet } from "../TwoFactorCard.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { copyText } from "../../../lib/copyText";
import { coreLevel } from "../../../lib/securityScore";
import { orderSessions, lastSignIn } from "../../../lib/sessionDevice";
import { isGoogleSignInOffered } from "../../../lib/googleSignInOffer";
import { isNativeIOS } from "../../../lib/platform.js";
import { formatRelativeTime } from "../../../i18n/format.js";
import { useAccountSecurity } from "./SecurityTabData.js";
import { Btn, Card, Note, Pill, Ring, Row, Switch } from "./SecurityTabKit.jsx";
import { DeleteDialog, EmailChangeFlow, FreezeDialog, PasswordFlow, ProviderRow, StatusDot, StatusMenu, statusLabel } from "./SecurityTabFlows.jsx";
import { longDate, membershipText, sessionIconKind, sessionSub, sessionTitle } from "./SecurityTabText.js";
import "../../../styles/settings-v4-security.css";
import "../../../styles/settings-v4-account.css";

const KIND_ICON = { desktop: Monitor, phone: Smartphone, tablet: Smartphone, browser: Layout };

/** Width of the pane (0 before the first layout). */
function usePaneWidth(ref) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setW(Math.round(el.getBoundingClientRect().width));
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

export default function AccountTab({
  me,
  myStatus = "online",
  onStatusChange,
  usernameLocked = false,
  usernameFlash = "",
  onChangeUsername,
  profileError = "",
  isMobile = false,
  onLogoutClick,
  onAccountClosed,
  openTab,
  refreshMeFromServer,
}) {
  const { t, locale } = useLocale();
  const rootRef = useRef(null);
  const paneWidth = usePaneWidth(rootRef);
  // Phone layout (draft A phone): management as rows; the status tile only where it fits.
  const narrow = paneWidth > 0 && paneWidth < 600;
  const phone = paneWidth > 0 && paneWidth < 480;
  const sec = useAccountSecurity({ me, t, refreshMeFromServer });
  const { overview, score, sessions } = sec;
  const [copied, setCopied] = useState(false);
  const [modal, setModal] = useState(null); // email | password | export
  const [sheet, setSheet] = useState(null); // setup | regen
  const [freezeOpen, setFreezeOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const status = ["online", "idle", "dnd", "invisible"].includes(myStatus) ? myStatus : "online";
  const custom = String(me?.customStatus || me?.custom_status || "").trim();
  const ring = score.core;
  const level = coreLevel(ring.passed, ring.total);
  const missing = ring.total - ring.passed;
  const emailVerified = Boolean(me?.email && sec.email.verified);
  const twoFactor = overview?.twoFactor || {};
  const hasPassword = sec.hasPassword;
  const ordered = orderSessions(sessions);
  const lastIn = lastSignIn(sessions);
  const googleLinkable = Boolean(overview?.providers?.google?.available) && isGoogleSignInOffered();
  const appleLinkable = isNativeIOS();

  const copyId = async () => {
    if (!me?.id || !(await copyText(String(me.id)))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const openEmail = () => {
    if (emailVerified) sec.email.start();
    setModal("email");
  };
  const openPassword = () => {
    setModal("password");
    if (sec.password.stage !== "code") sec.password.request();
  };
  const changed = () => {
    sec.loadOverview();
    refreshMeFromServer?.();
  };

  const kpiSecurity = (
    <div className="s4s-card s4a-kpi s4a-kpi-sec" data-testid="s4a-kpi-security">
      <Ring value={ring.passed} max={ring.total} size={64} label={t("s4acc.acc.ringLabel", { passed: ring.passed, total: ring.total })}>
        <b className="s4a-ring-n">{ring.passed}/{ring.total}</b>
      </Ring>
      <div className="s4a-kpi-txt">
        <span className="s4a-kpi-s">{t("s4acc.acc.kpiSecurity")}</span>
        <span className="s4a-kpi-v">{t(`s4acc.acc.level.${level}`)}</span>
        <button type="button" className="s4s-lnk s4a-kpi-lnk" onClick={() => openTab?.("security")} data-testid="s4a-kpi-security-link">
          {missing > 0 ? t("s4acc.acc.stepsLeft", { count: missing }) : t("s4acc.acc.openSecurity")}
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
  // No join date (older payload): the "since" line is left out instead of "since Invalid Date" / "since ".
  const memberSince = me?.createdAt || me?.created_at || overview?.account?.createdAt || null;
  const memberSinceDate = memberSince && Number.isFinite(Date.parse(memberSince)) ? longDate(memberSince, locale) : "";
  const kpi = (icon, tone, title, value, sub, testId) => {
    const I = icon;
    return (
      <div className="s4s-card s4a-kpi" data-testid={testId}>
        <div className="s4a-kpi-t">
          <span className={`s4s-hi s4s-c-${tone}`} aria-hidden="true"><I size={16} /></span>
          {title}
        </div>
        <div>
          <div className="s4a-kpi-v">{value}</div>
          {sub ? <div className="s4a-kpi-s">{sub}</div> : null}
        </div>
      </div>
    );
  };

  /* ── Hesap bilgileri ── */
  const details = (
    <Card title={t("s4acc.acc.details")} className="s4a-card" testId="s4a-details">
      <div className="s4s-rows">
        <Row icon={AtSign} title={`@${me?.username || ""}`} sub={t("Username")} className="s4a-lab-first" testId="s4a-username">
          {usernameFlash ? <Pill tone="ok" icon={Check}>{t("Updated")}</Pill> : null}
          {usernameLocked ? (
            <Pill tone="mut" icon={Lock} title={t("This account's username is tied to admin access and can't be changed.")}>{t("Locked")}</Pill>
          ) : (
            <Btn onClick={onChangeUsername}>{t("Change")}</Btn>
          )}
        </Row>
        <Row
          icon={Mail}
          title={me?.email || t("Not set")}
          sub={narrow && me?.email ? `${t("Email")} · ${emailVerified ? t("Verified") : t("s4acc.acc.unverified")}` : t("Email")}
          className="s4a-lab-first"
          testId="s4a-email"
        >
          {me?.email && !narrow ? (
            emailVerified ? <Pill tone="ok" icon={Check}>{t("Verified")}</Pill> : <Pill tone="warn">{t("s4acc.acc.unverified")}</Pill>
          ) : null}
          <Btn onClick={openEmail} data-testid="s4a-email-change">{me?.email ? t("Change") : t("s4acc.acc.addEmail")}</Btn>
        </Row>
        <Row icon={Hash} title={<span className="s4a-mono" title={me?.id || ""}>{me?.id || ""}</span>} sub={t("User ID")} className="s4a-lab-first" testId="s4a-id">
          <Btn icon={copied ? Check : Copy} onClick={copyId} aria-label={t("Copy ID")} data-testid="s4a-copy-id">{copied ? t("Copied") : t("Copy")}</Btn>
        </Row>
        <Row
          icon={Activity}
          title={<span className="s4a-st"><StatusDot status={status} />{statusLabel(t, status)}</span>}
          sub={t("Status")}
          className="s4a-lab-first"
          testId="s4a-status"
        >
          <StatusMenu status={status} onChange={onStatusChange} t={t} />
        </Row>
      </div>
      {usernameLocked ? <Note icon={Info}>{t("s4acc.acc.lockedNote")}</Note> : null}
    </Card>
  );

  /* ── Güvenlik kontrolü ── */
  const checks = Object.fromEntries(score.checks.map((c) => [c.id, c]));
  const recoveryLow = twoFactor.method === "totp" && checks.recovery?.level === "low";
  const pwChanged = overview?.account?.passwordChangedAt;
  const checkTile = (ok) => (ok ? "ok" : "warn");
  const checkup = (
    <Card
      title={t("s4acc.acc.checkup")}
      className="s4a-card"
      testId="s4a-checkup"
      action={<Pill tone="brand">{t("s4acc.acc.doneCount", { passed: ring.passed, total: ring.total })}</Pill>}
    >
      <div className="s4a-bar" role="progressbar" aria-valuenow={Math.round((ring.passed / ring.total) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t("s4acc.acc.checkup")}>
        <i style={{ width: `${(ring.passed / ring.total) * 100}%` }} />
      </div>
      <div className="s4s-rows">
        <Row
          icon={checks.email?.ok ? Check : AlertTriangle}
          iconTone={checkTile(checks.email?.ok)}
          title={checks.email?.ok ? t("s4acc.acc.chkEmailOk") : t("s4acc.acc.chkEmailNo")}
          sub={checks.email?.ok ? longDate(overview?.account?.emailVerifiedAt, locale) : t("s4acc.acc.chkEmailNoSub")}
          testId="s4a-chk-email"
        >
          {!checks.email?.ok ? <Btn kind="pri" onClick={openEmail}>{me?.email ? t("Verify") : t("s4acc.acc.addEmail")}</Btn> : null}
        </Row>
        <Row
          icon={checks.signIn?.ok ? Check : AlertTriangle}
          iconTone={checkTile(checks.signIn?.ok)}
          title={hasPassword === false ? t("s4acc.acc.chkNoPassword") : t("s4acc.acc.chkPassword")}
          sub={
            hasPassword === false
              ? t("s4acc.acc.chkNoPasswordSub")
              : pwChanged
                ? t("s4acc.acc.lastChanged", { when: formatRelativeTime(pwChanged, locale) })
                : t("s4acc.acc.chkPasswordSub")
          }
          testId="s4a-chk-password"
        >
          {emailVerified ? <Btn onClick={openPassword} data-testid="s4a-password-change">{hasPassword === false ? t("s4acc.acc.setPassword") : t("Change")}</Btn> : null}
        </Row>
        <Row
          icon={checks.twoStep?.ok ? Check : AlertTriangle}
          iconTone={checkTile(checks.twoStep?.ok)}
          title={t("s4acc.acc.chkTwoStep")}
          sub={twoFactor.method === "totp" ? t("s4acc.acc.twoStepApp") : twoFactor.method === "email" ? t("s4acc.acc.twoStepEmail") : t("s4acc.acc.twoStepOff")}
          testId="s4a-chk-2fa"
        >
          {!checks.twoStep?.ok ? <Btn kind="pri" onClick={() => setSheet("setup")}>{t("s4acc.acc.turnOn")}</Btn> : null}
        </Row>
        <Row
          icon={twoFactor.method === "totp" && !recoveryLow ? Check : KeyRound}
          iconTone={twoFactor.method === "totp" && !recoveryLow ? "ok" : "warn"}
          title={twoFactor.method !== "totp" ? t("s4acc.acc.chkRecoveryNone") : recoveryLow ? t("s4acc.acc.chkRecoveryLow") : t("s4acc.acc.chkRecovery")}
          sub={twoFactor.method !== "totp" ? t("s4acc.acc.chkRecoveryNoneSub") : t("s4acc.acc.recoveryLeft", { left: twoFactor.recoveryLeft || 0, total: 10 })}
          testId="s4a-chk-recovery"
        >
          {twoFactor.method === "totp" ? (
            recoveryLow ? <Btn kind="pri" onClick={() => setSheet("regen")} data-testid="s4a-regen">{t("s4acc.acc.renew")}</Btn> : null
          ) : twoFactor.totpAvailable !== false ? (
            <Btn onClick={() => setSheet("setup")}>{t("s4acc.acc.setUp")}</Btn>
          ) : null}
        </Row>
      </div>
      {overview?.ready ? (
        <>
          <div className="s4a-split" />
          <Row icon={Bell} title={t("s4acc.acc.newDeviceAlert")} sub={t(`s4acc.acc.newDeviceAlertSub.${overview.prefs.channel}`)} testId="s4a-alert-row">
            <Switch checked={overview.prefs.newDevice} onChange={(v) => sec.alerts.save({ newDevice: v })} label={t("s4acc.acc.newDeviceAlert")} testId="s4a-alert-switch" />
          </Row>
          {sec.alerts.error ? <Note tone="err" role="alert">{sec.alerts.error}</Note> : null}
        </>
      ) : null}
    </Card>
  );

  /* ── Aktif oturumlar ── */
  const shown = ordered.slice(0, 3);
  const sessionsCard = (
    <Card
      title={t("Active sessions")}
      className="s4a-card"
      testId="s4a-sessions"
      action={<button type="button" className="s4s-lnk" onClick={() => openTab?.("security")} data-testid="s4a-sessions-all">{t("s4acc.acc.seeAll")}</button>}
    >
      <div className="s4s-rows">
        {sec.sessionsLoading && !sessions.length ? (
          <p className="s4s-empty">{t("Loading…")}</p>
        ) : sec.sessionsFailed && !sessions.length ? (
          <div className="s4s-empty" role="alert">
            <span>{t("uset.security.sessionsFailed")}</span>
            <Btn onClick={sec.loadSessions}>{t("uset.profile.retry")}</Btn>
          </div>
        ) : (
          shown.map((s) => {
            const I = KIND_ICON[sessionIconKind(s)] || Monitor;
            return (
              <Row key={s.id} icon={I} iconTone={s.current ? "brand" : "soft"} title={sessionTitle(t, s)} sub={sessionSub(t, s, locale).join(" · ")} testId="s4a-session">
                {s.current ? <Pill tone="brand">{t("This device")}</Pill> : <Btn onClick={() => sec.handleRevokeSession(s.id)}>{t("s4acc.acc.signOut")}</Btn>}
              </Row>
            );
          })
        )}
      </div>
      {sec.sessionNotice ? <Note role="status">{sec.sessionNotice}</Note> : null}
      {sessions.length > 1 ? (
        <div className="s4a-cardfoot">
          <Btn size="md" icon={LogOut} onClick={sec.handleRevokeOthers} className={narrow ? "s4a-wide" : ""} data-testid="s4a-revoke-others">{t("s4acc.acc.signOutOthers")}</Btn>
        </div>
      ) : null}
    </Card>
  );

  /* ── Giriş yöntemleri ── */
  const methods = (
    <Card title={t("s4acc.acc.methods")} className="s4a-card" testId="s4a-methods">
      <div className="s4s-rows">
        <Row icon={KeyRound} title={t("Password")} sub={hasPassword === false ? t("s4acc.acc.noPassword") : t("s4acc.acc.passwordSub")} testId="s4a-method-password">
          {hasPassword === false ? (
            emailVerified ? <Btn onClick={openPassword}>{t("s4acc.acc.setPassword")}</Btn> : null
          ) : hasPassword ? (
            <Pill tone="ok">{t("s4acc.acc.on")}</Pill>
          ) : null}
        </Row>
        <ProviderRow provider="google" overview={overview} sec={sec} me={me} t={t} onChanged={changed} linkable={googleLinkable} Row={Row} />
        <ProviderRow provider="apple" overview={overview} sec={sec} me={me} t={t} onChanged={changed} linkable={appleLinkable} Row={Row} />
        {!sec.passkeys.hidden ? (
          <Row
            icon={Fingerprint}
            title={t("s4acc.acc.passkeys")}
            sub={sec.passkeys.list.length ? t("s4acc.acc.passkeyCount", { count: sec.passkeys.list.length }) : t("s4acc.acc.passkeyNone")}
            testId="s4a-method-passkey"
          >
            <Btn onClick={() => { openTab?.("security"); window.dispatchEvent(new CustomEvent("descall:open-passkeys")); }}>{t("s4acc.acc.manage")}</Btn>
          </Row>
        ) : null}
      </div>
      <Note icon={Info}>{t("s4acc.acc.methodsNote")}</Note>
    </Card>
  );

  /* ── Hesap yönetimi ── */
  const mg = [
    { id: "export", icon: Download, tone: "teal", title: t("s4acc.acc.exportTitle"), body: t("s4acc.acc.exportBody"), sub: t("s4acc.acc.exportSub"), action: t("s4acc.acc.exportAction"), run: () => setModal("export") },
    overview?.ready
      ? { id: "freeze", icon: Pause, tone: "indigo", title: t("s4acc.acc.freezeTitle"), body: t("s4acc.acc.freezeBody"), sub: t("s4acc.acc.freezeSub"), action: t("s4acc.acc.freezeAction"), run: () => setFreezeOpen(true) }
      : null,
    { id: "delete", icon: Trash2, tone: "danger", title: t("Delete account"), body: t("s4acc.acc.deleteBody"), sub: t("s4acc.acc.deleteSub"), action: t("Delete account"), run: () => setDeleteOpen(true), danger: true },
  ].filter(Boolean);
  const manage = narrow ? (
    <Card title={t("s4acc.acc.manageTitle")} className="s4a-card" testId="s4a-manage">
      <div className="s4s-rows">
        {mg.map((m) => (
          <button key={m.id} type="button" className={`s4s-row s4a-mg-row${m.danger ? " is-danger" : ""}`} onClick={m.run} data-testid={`s4a-mg-${m.id}`}>
            <span className={`s4s-ri s4s-c-${m.tone}`} aria-hidden="true"><m.icon size={16} /></span>
            <span className="s4s-rl"><b>{m.title}</b><small>{m.sub}</small></span>
            <ChevronRight size={16} aria-hidden="true" className="s4a-chev" />
          </button>
        ))}
      </div>
    </Card>
  ) : (
    <Card title={t("s4acc.acc.manageTitle")} className="s4a-card" testId="s4a-manage">
      <div className={`s4a-mgmt s4a-mgmt-${mg.length}`}>
        {mg.map((m) => (
          <div key={m.id} className="s4a-mg">
            <span className={`s4s-hi s4s-c-${m.tone}`} aria-hidden="true"><m.icon size={17} /></span>
            <h4>{m.title}</h4>
            <p>{m.body}</p>
            <Btn size="md" kind={m.danger ? "danger" : "sec"} onClick={m.run} data-testid={`s4a-mg-${m.id}`}>{m.action}</Btn>
          </div>
        ))}
      </div>
    </Card>
  );

  return (
    <div ref={rootRef} className={`s4s-root s4a-root${narrow ? " is-narrow" : ""}`} data-testid="s4a-root">
      <p className="s4s-lead">{t("s4acc.acc.lead")}</p>
      {profileError ? <Note icon={AlertTriangle} tone="err" role="alert">{profileError}</Note> : null}

      <div className="s4a-kpis">
        {kpiSecurity}
        {kpi(Monitor, "blue", t("s4acc.acc.kpiSessions"), t("s4acc.acc.devices", { count: sessions.length }), lastIn ? t("s4acc.acc.lastSignIn", { when: formatRelativeTime(lastIn, locale) }) : "", "s4a-kpi-sessions")}
        {kpi(Calendar, "purple", t("s4acc.acc.kpiMember"), membershipText(t, memberSince), memberSinceDate ? t("s4acc.acc.since", { date: memberSinceDate }) : null, "s4a-kpi-member")}
        {phone ? null : kpi(ShieldCheck, "green", t("Status"), <span className="s4a-st"><StatusDot status={status} size={10} />{statusLabel(t, status)}</span>, custom || t("s4acc.acc.noCustomStatus"), "s4a-kpi-status")}
      </div>

      <div className="s4a-grid2">
        {details}
        {checkup}
      </div>
      <div className="s4a-grid2">
        {sessionsCard}
        {methods}
      </div>
      {manage}

      {isMobile ? (
        <button type="button" className="s4a-logout" onClick={onLogoutClick} data-testid="s4a-logout">
          <LogOut size={17} aria-hidden="true" />
          {t("Log Out")}
        </button>
      ) : null}

      <Modal open={modal === "email"} onClose={() => { sec.email.cancel(); setModal(null); }} title={t("Email address")} className="s4s-modal">
        <div className="s4s-dlg">
          <EmailChangeFlow sec={sec} me={me} t={t} />
        </div>
      </Modal>
      <Modal open={modal === "password"} onClose={() => { sec.password.cancel(); setModal(null); }} title={hasPassword === false ? t("s4acc.acc.setPassword") : t("s4acc.sec.changePassword")} className="s4s-modal">
        <div className="s4s-dlg">
          {sec.password.noEmail ? (
            <Note tone="err">{sec.password.notice}</Note>
          ) : sec.password.stage === "code" ? (
            <PasswordFlow sec={sec} me={me} t={t} />
          ) : sec.password.stage === "done" ? (
            <Note icon={Check} role="status">{sec.password.notice}</Note>
          ) : (
            <Note role="status">{sec.password.busy ? t("Sending…") : sec.password.notice}</Note>
          )}
        </div>
      </Modal>
      <Modal open={modal === "export"} onClose={() => setModal(null)} title={t("s4acc.acc.exportTitle")} className="s4s-modal">
        <div className="s4s-dlg s4a-export">
          <DataExportCard username={me?.username} startOpen />
        </div>
      </Modal>
      <SetupSheet open={sheet === "setup"} onClose={() => setSheet(null)} onDone={changed} t={t} />
      <CodeSheet open={sheet === "regen"} mode="regen" status={{ hasPassword }} onClose={() => setSheet(null)} onDone={changed} t={t} />
      <FreezeDialog open={freezeOpen} onClose={() => setFreezeOpen(false)} onFrozen={() => onAccountClosed?.()} sec={sec} me={me} t={t} />
      <DeleteDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} onDeleted={() => onAccountClosed?.()} sec={sec} me={me} t={t} />
    </div>
  );
}
