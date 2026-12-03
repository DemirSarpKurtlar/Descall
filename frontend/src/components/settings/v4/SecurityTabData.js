/**
 * Ayarlar v4 Hesabım + Güvenlik: the data and actions both tabs share (moved out of UserPanel).
 *
 *   overview   GET /api/auth/security/overview (alert choices, two-step state, linked sign-ins,
 *              trusted devices, password change time; ready:false before the migration)
 *   sessions   GET /api/auth/sessions          blocked  GET /api/friends/blocked (Güvenlik only)
 *   passkeys   the passkey center summary (hidden when the server has passkeys off)
 *   flows      e-mail change, password change with a code, the e-mail sign-in code switch,
 *              exactly as they worked in the old Güvenlik page.
 * The score comes from src/lib/securityScore.js so both tabs show the same numbers.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  setEmail as apiSetEmail,
  requestEmailReauth,
  resendEmailCode,
  verifyEmailCode,
  enable2fa,
  disable2fa,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  requestPasswordResetCode,
  confirmPasswordResetCode,
} from "../../../api/security";
import { getBlockedUsers } from "../../../api/friends";
import { setUserBlocked } from "../../../lib/blockedUsers";
import {
  getSecurityOverview,
  saveSecurityAlerts,
  setTrustedDevice,
  clearTrustedDevices,
} from "../../../api/accountSecurity";
import { loadCenter, normalizePasskeyError } from "../../../lib/passkeys/index.js";
import { securityScore } from "../../../lib/securityScore";
import { serverMessage } from "../../../i18n/serverText.js";

/** Error text of a failed request, translated when the server sent a template. */
export function errText(err, fallback) {
  return serverMessage(err, "error") || err?.message || fallback;
}

export function useAccountSecurity({ me, t, refreshMeFromServer, withBlocked = false }) {
  const [overview, setOverview] = useState(null);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsFailed, setSessionsFailed] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [blockedLoading, setBlockedLoading] = useState(withBlocked);
  const [blockedFailed, setBlockedFailed] = useState(false);
  const [passkeys, setPasskeys] = useState({ list: [], hidden: false, loaded: false });

  const loadOverview = useCallback(async () => {
    try {
      const o = await getSecurityOverview();
      setOverview(o);
      setOverviewFailed(false);
      return o;
    } catch {
      setOverviewFailed(true);
      return null;
    }
  }, []);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsFailed(false);
    try {
      const { sessions: list } = await getSessions();
      setSessions(list || []);
    } catch {
      setSessionsFailed(true);
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const loadBlocked = useCallback(async () => {
    setBlockedLoading(true);
    setBlockedFailed(false);
    try {
      const { blocked } = await getBlockedUsers();
      setBlockedUsers(blocked || []);
    } catch {
      setBlockedFailed(true);
    } finally {
      setBlockedLoading(false);
    }
  }, []);

  const loadPasskeys = useCallback(() => {
    loadCenter()
      .then((r) => setPasskeys({ list: r?.passkeys || [], hidden: false, loaded: true }))
      .catch((err) => {
        const e = normalizePasskeyError(err);
        const off = e.serverCode === "PASSKEYS_UNAVAILABLE" || e.serverCode === "PASSKEYS_DISABLED";
        setPasskeys((p) => ({ ...p, hidden: off, loaded: true }));
      });
  }, []);

  useEffect(() => {
    loadOverview();
    loadSessions();
    loadPasskeys();
    if (withBlocked) loadBlocked();
    const onPk = () => loadPasskeys();
    window.addEventListener("descall:passkeys-changed", onPk);
    return () => window.removeEventListener("descall:passkeys-changed", onPk);
  }, [loadOverview, loadSessions, loadPasskeys, loadBlocked, withBlocked]);

  /* ── e-mail address (same flow as the old Güvenlik page) ── */
  const [emailVerified, setEmailVerified] = useState(Boolean(me?.emailVerified));
  const [emailDraft, setEmailDraft] = useState(me?.email || "");
  const [emailCode, setEmailCode] = useState("");
  const [emailStage, setEmailStage] = useState(me?.email && !me?.emailVerified ? "code" : "idle");
  const [emailNotice, setEmailNotice] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailPassword, setEmailPassword] = useState("");
  const [emailEditing, setEmailEditing] = useState(false);
  const [emailReauthCode, setEmailReauthCode] = useState("");
  const [emailReauthHint, setEmailReauthHint] = useState("");
  const [twoFactorOn, setTwoFactorOn] = useState(Boolean(me?.twoFactorEnabled));
  useEffect(() => {
    setEmailDraft(me?.email || "");
    setEmailVerified(Boolean(me?.emailVerified));
    setTwoFactorOn(Boolean(me?.twoFactorEnabled));
  }, [me?.email, me?.emailVerified, me?.twoFactorEnabled]);

  const hasPassword = overview ? Boolean(overview.account?.hasPassword) : null;

  const startEmailChange = () => {
    setEmailEditing(true);
    setEmailDraft("");
    setEmailStage("idle");
    setEmailNotice("");
  };

  const handleSendEmailCode = async () => {
    setEmailBusy(true);
    setEmailNotice("");
    try {
      const extra = emailStage === "reauth" ? { reauthCode: emailReauthCode.trim() } : emailPassword ? { password: emailPassword } : {};
      await apiSetEmail(emailDraft.trim(), extra);
      setEmailStage("code");
      setEmailReauthCode("");
      setEmailPassword("");
      setEmailNotice(t("Verification code sent. Check your inbox."));
    } catch (err) {
      if (err?.code === "reauth_required") {
        try {
          const res = await requestEmailReauth();
          setEmailReauthHint(res?.emailHint || "");
          setEmailStage("reauth");
          setEmailNotice(t("Enter the code we sent to {email}", { email: res?.emailHint || me?.email || t("your email") }));
        } catch (reErr) {
          setEmailNotice(errText(reErr, t("Failed to send verification code.")));
        }
      } else {
        setEmailNotice(errText(err, t("Failed to send verification code.")));
      }
    } finally {
      setEmailBusy(false);
    }
  };

  const handleEditEmailAddress = () => {
    setEmailStage("idle");
    setEmailCode("");
    setEmailReauthCode("");
    setEmailNotice("");
  };

  const handleCancelEmailChange = () => {
    handleEditEmailAddress();
    setEmailEditing(false);
    setEmailDraft(me?.email || "");
    setEmailPassword("");
  };

  const handleResendEmailCode = async () => {
    setEmailBusy(true);
    setEmailNotice("");
    try {
      await resendEmailCode();
      setEmailNotice(t("Verification code sent. Check your inbox."));
    } catch (err) {
      setEmailNotice(errText(err, t("Failed to resend code.")));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    setEmailBusy(true);
    setEmailNotice("");
    try {
      await verifyEmailCode(emailCode.trim());
      setEmailVerified(true);
      setEmailStage("idle");
      setEmailEditing(false);
      setEmailCode("");
      setEmailNotice(t("Email verified!"));
      await refreshMeFromServer?.();
      loadOverview();
    } catch (err) {
      setEmailNotice(errText(err, t("Incorrect code.")));
    } finally {
      setEmailBusy(false);
    }
  };

  /* ── password change with an e-mailed code ── */
  const [pwStage, setPwStage] = useState("idle"); // idle | code | done
  const [pwCode, setPwCode] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNotice, setPwNotice] = useState("");
  const [pwHint, setPwHint] = useState("");
  const [pwSupportEmail, setPwSupportEmail] = useState("support@descall.com");
  const [pwNoEmail, setPwNoEmail] = useState(false);

  const handleRequestPasswordReset = async () => {
    setPwBusy(true);
    setPwNotice("");
    setPwNoEmail(false);
    try {
      const data = await requestPasswordResetCode();
      if (data?.status === "no_email") {
        setPwSupportEmail(data.supportEmail || "support@descall.com");
        setPwNoEmail(true);
        setPwNotice(serverMessage(data, "message") || t("This account has no email on file. Contact support@descall.com to recover access."));
        return;
      }
      setPwHint(data?.emailHint || "");
      setPwStage("code");
      setPwNotice(serverMessage(data, "message") || t("We sent a 6-digit code to your email."));
    } catch (err) {
      const body = err?.body || {};
      if (body.status === "no_email") {
        setPwSupportEmail(body.supportEmail || "support@descall.com");
        setPwNoEmail(true);
        setPwNotice(serverMessage(body, "message") || err.message);
        return;
      }
      setPwNotice(errText(err, t("Could not send reset code.")));
    } finally {
      setPwBusy(false);
    }
  };

  const cancelPassword = () => {
    setPwStage("idle");
    setPwCode("");
    setPwNew("");
    setPwCurrent("");
    setPwConfirm("");
    setPwNotice("");
  };

  const handleConfirmPasswordReset = async () => {
    if (pwNew !== pwConfirm) {
      setPwNotice(t("Passwords do not match."));
      return;
    }
    if (pwNew.length < 8) {
      setPwNotice(t("Password must be at least 8 characters."));
      return;
    }
    setPwBusy(true);
    setPwNotice("");
    try {
      await confirmPasswordResetCode(pwCode.trim(), pwNew, pwCurrent);
      setPwStage("done");
      setPwCode("");
      setPwNew("");
      setPwCurrent("");
      setPwConfirm("");
      setPwNotice(t("Password updated successfully."));
      loadOverview();
      loadSessions();
    } catch (err) {
      setPwNotice(errText(err, t("Could not reset password.")));
    } finally {
      setPwBusy(false);
    }
  };

  /* ── e-mail sign-in code (two-step without the app) ── */
  const [twoFaNotice, setTwoFaNotice] = useState("");
  const [disable2faPassword, setDisable2faPassword] = useState("");
  const [show2faPasswordPrompt, setShow2faPasswordPrompt] = useState(false);
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  const handleToggle2fa = async (checked) => {
    setTwoFaNotice("");
    if (checked) {
      setTwoFaBusy(true);
      try {
        await enable2fa();
        setTwoFactorOn(true);
        await refreshMeFromServer?.();
        loadOverview();
      } catch (err) {
        setTwoFaNotice(errText(err, t("Failed to enable two-factor authentication.")));
      } finally {
        setTwoFaBusy(false);
      }
      return;
    }
    setShow2faPasswordPrompt(true);
    if (hasPassword === false) {
      setTwoFaBusy(true);
      try {
        const res = await requestEmailReauth();
        setTwoFaNotice(t("authx.tfa.disableCodeLead", { email: res?.emailHint || me?.email || t("your email") }));
      } catch (err) {
        setTwoFaNotice(errText(err, t("Failed to send verification code.")));
      } finally {
        setTwoFaBusy(false);
      }
    }
  };

  const confirmDisable2fa = async () => {
    setTwoFaBusy(true);
    setTwoFaNotice("");
    try {
      if (hasPassword === false) await disable2fa(null, disable2faPassword.trim());
      else await disable2fa(disable2faPassword);
      setTwoFactorOn(false);
      setShow2faPasswordPrompt(false);
      setDisable2faPassword("");
      await refreshMeFromServer?.();
      loadOverview();
    } catch (err) {
      setTwoFaNotice(errText(err, hasPassword === false ? t("Incorrect code.") : t("Incorrect password.")));
    } finally {
      setTwoFaBusy(false);
    }
  };

  const cancelDisable2fa = () => {
    setShow2faPasswordPrompt(false);
    setDisable2faPassword("");
    setTwoFaNotice("");
  };

  /* ── sessions, blocked users ── */
  const handleRevokeSession = async (sessionId) => {
    setSessionNotice("");
    try {
      await revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      if (err?.status === 404) setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSessionNotice(errText(err, t("Failed to end session.")));
    }
  };

  const handleRevokeOthers = async () => {
    setSessionNotice("");
    try {
      const { sessions: list } = await revokeOtherSessions();
      setSessions(list || []);
      setSessionNotice(t("All other sessions were signed out."));
    } catch (err) {
      setSessionNotice(errText(err, t("Failed to end other sessions.")));
    }
  };

  const handleUnblock = async (userId) => {
    try {
      await setUserBlocked(userId, false);
      setBlockedUsers((prev) => prev.filter((u) => u.id !== userId));
    } catch {
      /* best effort, same as before */
    }
  };

  /* ── alerts, trusted devices ── */
  const [prefsBusy, setPrefsBusy] = useState(false);
  const [prefsError, setPrefsError] = useState("");
  const saveAlerts = async (patch) => {
    if (!overview?.ready) return;
    const before = overview.prefs;
    setOverview((o) => ({ ...o, prefs: { ...o.prefs, ...patch } }));
    setPrefsBusy(true);
    setPrefsError("");
    try {
      const res = await saveSecurityAlerts(patch);
      setOverview((o) => ({ ...o, prefs: res.prefs }));
    } catch (err) {
      setOverview((o) => ({ ...o, prefs: before }));
      setPrefsError(errText(err, t("Could not save. Try again.")));
    } finally {
      setPrefsBusy(false);
    }
  };

  const [trustBusy, setTrustBusy] = useState(false);
  const [trustError, setTrustError] = useState("");
  const toggleTrust = async (on) => {
    setTrustBusy(true);
    setTrustError("");
    try {
      await setTrustedDevice(on);
      await loadOverview();
    } catch (err) {
      setTrustError(errText(err, t("Could not save. Try again.")));
    } finally {
      setTrustBusy(false);
    }
  };
  const clearTrust = async () => {
    setTrustBusy(true);
    setTrustError("");
    try {
      await clearTrustedDevices();
      await loadOverview();
    } catch (err) {
      setTrustError(errText(err, t("Could not save. Try again.")));
    } finally {
      setTrustBusy(false);
    }
  };

  const score = useMemo(
    () =>
      securityScore({
        emailVerified: Boolean(me?.email && emailVerified),
        hasPassword: Boolean(overview?.account?.hasPassword),
        googleLinked: Boolean(overview?.providers?.google?.linked),
        appleLinked: Boolean(overview?.providers?.apple?.linked),
        twoFactorMethod: overview?.twoFactor?.method || null,
        recoveryLeft: overview?.twoFactor?.recoveryLeft || 0,
        passkeys: passkeys.list.length,
        passkeysAvailable: !passkeys.hidden,
        sessions,
        alerts: overview?.prefs,
        alertsReady: Boolean(overview?.ready),
      }),
    [me?.email, emailVerified, overview, passkeys, sessions]
  );

  return {
    overview,
    overviewFailed,
    loadOverview,
    score,
    hasPassword,
    sessions,
    sessionsLoading,
    sessionsFailed,
    sessionNotice,
    loadSessions,
    handleRevokeSession,
    handleRevokeOthers,
    blockedUsers,
    blockedLoading,
    blockedFailed,
    loadBlocked,
    handleUnblock,
    passkeys,
    loadPasskeys,
    email: {
      verified: emailVerified,
      draft: emailDraft,
      setDraft: setEmailDraft,
      code: emailCode,
      setCode: setEmailCode,
      stage: emailStage,
      notice: emailNotice,
      busy: emailBusy,
      password: emailPassword,
      setPassword: setEmailPassword,
      editing: emailEditing,
      reauthCode: emailReauthCode,
      setReauthCode: setEmailReauthCode,
      reauthHint: emailReauthHint,
      start: startEmailChange,
      send: handleSendEmailCode,
      editAddress: handleEditEmailAddress,
      cancel: handleCancelEmailChange,
      resend: handleResendEmailCode,
      verify: handleVerifyEmailCode,
    },
    password: {
      stage: pwStage,
      code: pwCode,
      setCode: setPwCode,
      next: pwNew,
      setNext: setPwNew,
      current: pwCurrent,
      setCurrent: setPwCurrent,
      confirm: pwConfirm,
      setConfirm: setPwConfirm,
      busy: pwBusy,
      notice: pwNotice,
      hint: pwHint,
      supportEmail: pwSupportEmail,
      noEmail: pwNoEmail,
      request: handleRequestPasswordReset,
      submit: handleConfirmPasswordReset,
      cancel: cancelPassword,
    },
    emailCode2fa: {
      on: twoFactorOn,
      notice: twoFaNotice,
      busy: twoFaBusy,
      prompt: show2faPasswordPrompt,
      secret: disable2faPassword,
      setSecret: setDisable2faPassword,
      toggle: handleToggle2fa,
      confirmOff: confirmDisable2fa,
      cancelOff: cancelDisable2fa,
    },
    alerts: { save: saveAlerts, busy: prefsBusy, error: prefsError },
    trust: { toggle: toggleTrust, clear: clearTrust, busy: trustBusy, error: trustError },
  };
}
