/**
 * Doğrudan ses linki landing (descall.com/v/<code>, owner pick draft A "Davet kartı",
 * docs/design/voice-link/): an invite-like card with the server, the voice channel, who is in
 * voice right now (names and photos only), a mic test (asked only after a tap) and one button
 * that joins the server and the channel. A signed-in member never sees the card: the app goes
 * straight into the channel. The code waits in the pending slot "voice" across sign-in.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Ban, Clock, Loader2, Lock, LogIn, Mic, Radio, Users, Volume2 } from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import { DescallMark } from "../../social/AdminBadge.jsx";
import { ServerIcon } from "../ServerIcon";
import { useT, useLocale } from "../../../context/LocaleContext";
import { previewVoiceLink, joinVoiceLink } from "../../../api/voiceLinks.js";
import { savePendingLanding, clearPendingLanding } from "../../../lib/serverInviteRoute.js";
import { trAblative } from "../../../lib/trSuffix.js";
import { APP_STORE_URL } from "../../../site/appStoreLink.js";
import {
  METER_BARS,
  errorKindOf,
  errorRow,
  expiryLabel,
  landingPlan,
  meterLit,
  openForLabel,
  voicePlan,
} from "../../../lib/voiceLink.js";
import "../../../styles/voice-link.css";

const ROW_ICONS = { lock: Lock, users: Users, clock: Clock, ban: Ban };

function usePhone() {
  const q = "(max-width: 600px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.(q).matches));
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return undefined;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return phone;
}

function isNativeApp() {
  try {
    return Boolean(window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

function isDesktopShell() {
  try {
    return Boolean(window.electronAPI);
  } catch {
    return false;
  }
}

/** Mic test: getUserMedia only inside startMicTest (the row's tap), meter from an analyser. */
function useMicCheck() {
  const [state, setState] = useState({ on: false, lit: 0, label: "", denied: false });
  const live = useRef(null);
  const stopMicTest = useCallback(() => {
    const cur = live.current;
    live.current = null;
    if (!cur) return;
    clearInterval(cur.timer);
    cur.stream.getTracks().forEach((tr) => tr.stop());
    cur.ctx.close?.().catch?.(() => {});
    setState((s) => ({ ...s, on: false, lit: 0 }));
  }, []);
  const startMicTest = useCallback(async () => {
    if (live.current) {
      stopMicTest();
      return;
    }
    // The AudioContext is made inside the tap (before any await) so it may start: made after
    // the permission prompt it stays suspended and the meter reads silence.
    const Ctx = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    try {
      ctx = Ctx ? new Ctx() : null;
      ctx?.resume?.().catch?.(() => {});
    } catch {
      ctx = null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!ctx) throw new Error("no audio context");
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
        const lit = meterLit(Math.sqrt(sum / buf.length));
        setState((s) => (s.lit === lit ? s : { ...s, lit }));
      }, 80);
      live.current = { stream, ctx, timer };
      const label = stream.getAudioTracks()[0]?.label || "";
      setState({ on: true, lit: 0, label, denied: false });
    } catch {
      ctx?.close?.().catch?.(() => {});
      setState((s) => ({ ...s, on: false, denied: true }));
    }
  }, [stopMicTest]);
  useEffect(() => () => stopMicTest(), [stopMicTest]);
  return { ...state, startMicTest, stopMicTest };
}

function ErrorRowView({ kind, vars }) {
  const t = useT();
  const row = errorRow(kind);
  if (!row) return null;
  const Icon = ROW_ICONS[row.icon] || Clock;
  return (
    <div className={`vlk-err is-${row.tone}`} role="alert" data-testid={`vlk-err-${kind}`}>
      <span className="vlk-err-i">
        <Icon size={16} aria-hidden="true" />
      </span>
      <div>
        <b>{t(row.title, vars)}</b>
        <small>{vars?.sub ?? t(row.sub, vars)}</small>
      </div>
    </div>
  );
}

function LiveBox({ voice }) {
  const t = useT();
  const count = Number(voice?.count) || 0;
  const members = Array.isArray(voice?.members) ? voice.members.slice(0, 4) : [];
  const time = openForLabel(voice?.openSince);
  const speaking = voice?.speakingName ? t("vlk.speaking", { name: voice.speakingName }) : "";
  const timeText = time ? t(time.key, time.vars) : "";
  const line = speaking && timeText ? t("vlk.liveLine", { a: speaking, b: timeText }) : speaking || timeText;
  if (count <= 0) {
    return (
      <div className="vlk-live is-empty" data-testid="vlk-live">
        <span className="vlk-live-t">
          <b>{t("vlk.emptyLive")}</b>
          <small>{t("vlk.emptyLiveSub")}</small>
        </span>
      </div>
    );
  }
  return (
    <div className="vlk-live" data-testid="vlk-live">
      <span className="vlk-stack" aria-hidden="true">
        {members.map((m, i) => (
          <span key={i} className={`vlk-av${m.speaking ? " is-speaking" : ""}`}>
            <Avatar name={m.name} size={32} user={{ username: m.name, displayName: m.name, avatarUrl: m.avatarUrl }} />
          </span>
        ))}
      </span>
      <span className="vlk-live-t">
        <b>
          <i className="vlk-dot" aria-hidden="true" />
          {t("vlk.live", { n: count })}
        </b>
        {line ? <small>{line}</small> : null}
      </span>
    </div>
  );
}

export default function VoiceLinkLanding({
  code,
  me,
  autoJoin = false,
  onJoined,
  onNeedAuth,
  onPlainInvite,
  onDismiss,
}) {
  const t = useT();
  const { locale } = useLocale();
  const reduce = useReducedMotion();
  const phone = usePhone();
  const mic = useMicCheck();
  const [preview, setPreview] = useState(null);
  const [loadErr, setLoadErr] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [refused, setRefused] = useState(null); // { kind, res }
  const [joinErr, setJoinErr] = useState(null);
  const [micMuted, setMicMuted] = useState(true);
  const autoRan = useRef(false);
  const signedIn = Boolean(me?.id);

  useEffect(() => {
    let alive = true;
    setLoadErr(null);
    previewVoiceLink(code)
      .then((data) => {
        if (!alive) return;
        setPreview(data);
        if (typeof data?.link?.silent === "boolean") setMicMuted(data.link.silent);
      })
      .catch((err) => {
        if (!alive) return;
        const body = err?.body || {};
        if (body.code === "NOT_VOICE_LINK" && body.inviteCode) {
          onPlainInvite?.(body.inviteCode);
          return;
        }
        setLoadErr({ kind: errorKindOf(err), inviter: body?.inviter?.name || "", message: err?.message || "" });
      });
    return () => {
      alive = false;
    };
  }, [code, attempt, onPlainInvite]);

  const finish = useCallback(
    (res, extra = {}) => {
      mic.stopMicTest();
      clearPendingLanding("voice");
      if (reduce) {
        onJoined?.(res, { micMuted, ...extra });
        return;
      }
      setLeaving(true);
      setTimeout(() => onJoined?.(res, { micMuted, ...extra }), 280);
    },
    [mic, onJoined, micMuted, reduce]
  );

  const join = useCallback(async () => {
    if (joining) return;
    setJoining(true);
    setJoinErr(null);
    try {
      const res = await joinVoiceLink(code);
      const plan = voicePlan(res?.voice, {});
      if (plan.kind === "refused") {
        setRefused({ kind: plan.reason, res });
        return;
      }
      finish(res);
    } catch (err) {
      setJoinErr({ kind: errorKindOf(err), inviter: err?.body?.inviter?.name || "", message: err?.message || "" });
    } finally {
      setJoining(false);
    }
  }, [code, joining, finish]);

  const plan = preview ? landingPlan(preview, { signedIn }) : null;

  useEffect(() => {
    if (!preview || autoRan.current) return;
    if (plan?.kind === "direct" || (autoJoin && signedIn && plan?.kind === "card")) {
      autoRan.current = true;
      join();
    }
  }, [preview, plan?.kind, autoJoin, signedIn, join]);

  const needAuth = (mode) => {
    savePendingLanding("voice", code);
    mic.stopMicTest();
    onNeedAuth?.(mode);
  };

  const openApp = () => {
    savePendingLanding("voice", code);
    const started = Date.now();
    window.location.href = `descall://v/${encodeURIComponent(code)}`;
    setTimeout(() => {
      if (document.visibilityState === "visible" && Date.now() - started < 2500) window.location.href = APP_STORE_URL;
    }, 1600);
  };

  const server = preview?.server || null;
  const channel = preview?.channel || null;
  const link = preview?.link || null;
  const inviterName = link?.inviter?.name || "";
  const nameAbl = (n) => (locale === "tr" ? trAblative(n) : n);

  const deadKind = loadErr?.kind || (joinErr && ["expired", "banned", "invalid"].includes(joinErr.kind) ? joinErr.kind : null);
  const deadInviter = loadErr?.inviter || joinErr?.inviter || inviterName;
  const errVars = (kind) => {
    if (kind === "expired") {
      return deadInviter
        ? { name: deadInviter, nameAbl: nameAbl(deadInviter) }
        : { sub: t("vlk.errExpiredSubAnon") };
    }
    if (kind === "no_access") {
      return channel?.name ? { channel: channel.name } : { sub: t("vlk.errNoAccessSubHidden") };
    }
    if (kind === "full") {
      const seated = Number(preview?.voice?.count) || 0;
      const max = Number(channel?.userLimit) || seated;
      return { n: seated, max };
    }
    return {};
  };

  const expiry = link?.expiresAt ? Math.max(0, Math.round((Date.parse(link.expiresAt) - Date.now()) / 1000)) : 0;
  const expiryText = (() => {
    if (!expiry) return "";
    const l = expiryLabel(expiry);
    return t(l.key, l.vars);
  })();

  const phoneWeb = phone && !isNativeApp() && !isDesktopShell();
  const showSiteTop = !phone;
  const ChannelIcon = channel?.type === "stage" ? Radio : Volume2;
  const memberLine = server
    ? [server.name, t("vlk.members", { n: Number(server.memberCount) || 0 }), channel ? t(channel.type === "stage" ? "vlk.stageChannel" : "vlk.voiceChannel") : null]
        .filter(Boolean)
        .join(" · ")
    : "";

  let body;
  if (!preview && !loadErr) {
    body = (
      <div className="vlk-card is-loading" role="status" aria-busy="true" aria-label={t("vlk.loading")}>
        <div className="vlk-banner" />
        <div className="vlk-tile vlk-skel" />
        <div className="vlk-in">
          <span className="vlk-skel-line" style={{ width: "46%" }} />
          <span className="vlk-skel-line is-h" style={{ width: "38%" }} />
          <span className="vlk-skel-line" style={{ width: "60%" }} />
          <span className="vlk-skel-box" />
        </div>
      </div>
    );
  } else if (deadKind) {
    body = (
      <div className="vlk-card is-dead" data-testid="vlk-card">
        <div className="vlk-in is-dead">
          <ErrorRowView kind={deadKind} vars={errVars(deadKind)} />
          <div className="vlk-btns">
            <button type="button" className="vlk-btn is-sec is-lg" onClick={onDismiss}>
              {t("vlk.home")}
            </button>
          </div>
        </div>
      </div>
    );
  } else if (plan?.kind === "direct" && !refused && !joinErr) {
    body = (
      <div className="vlk-card is-direct" role="status" data-testid="vlk-direct">
        <div className="vlk-in is-direct">
          <Loader2 size={22} className="spin" aria-hidden="true" />
          <b>{t("vlk.directJoining", { channel: channel?.name || "" })}</b>
        </div>
      </div>
    );
  } else {
    const otherErr = loadErr?.kind || joinErr?.kind;
    const generic = otherErr === "rate" ? t("vlk.errRate") : otherErr === "network" ? t("vlk.errNetwork") : otherErr ? joinErr?.message || t("vlk.errOther") : "";
    body = (
      <motion.div
        className={`vlk-card${phone ? " is-phone" : ""}`}
        data-testid="vlk-card"
        initial={false}
        animate={leaving ? { scale: 0.9, opacity: 0, y: 8 } : { scale: 1, opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 38 }}
      >
        <div className="vlk-banner" style={server?.bannerUrl ? { backgroundImage: `url("${server.bannerUrl}")` } : undefined} />
        <ServerIcon server={server} iconUrl={server?.iconUrl} name={server?.name} className="vlk-tile" fallbackClassName="vlk-tile-fb" />
        <div className="vlk-in">
          <div className="vlk-eyebrow">{inviterName ? t("vlk.eyebrow", { name: inviterName }) : t("vlk.eyebrowAnon")}</div>
          <h1 className="vlk-h">
            <ChannelIcon size={phone ? 18 : 20} aria-hidden="true" />
            <span>{channel?.name || t("vlk.hiddenChannel")}</span>
          </h1>
          <div className="vlk-subline">{memberLine}</div>
          {preview?.voice ? <LiveBox voice={preview.voice} /> : null}
          {!phone && !refused ? (
            <div className="vlk-mic">
              <button
                type="button"
                className={`vlk-mic-r${mic.on ? " is-on" : ""}`}
                onClick={mic.startMicTest}
                aria-pressed={mic.on}
                title={mic.on ? t("vlk.micStop") : t("vlk.micTest")}
                data-testid="vlk-mic-test"
              >
                <Mic size={15} aria-hidden="true" />
                <span className="vlk-mic-l">{mic.denied ? t("vlk.micDenied") : mic.label || t("vlk.mic")}</span>
                <span className="vlk-meter" aria-hidden="true">
                  {Array.from({ length: METER_BARS }, (_, i) => (
                    <i key={i} className={i < mic.lit ? "on" : ""} />
                  ))}
                </span>
                <span className="a11y-sr">{mic.on ? t("vlk.micStop") : t("vlk.micTest")}</span>
              </button>
              <div className="vlk-mic-r is-plain">
                <span className="vlk-mic-l">{t("vlk.micMuted")}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={micMuted}
                  aria-label={t("vlk.micMuted")}
                  className={`vlk-tog${micMuted ? " is-on" : ""}`}
                  onClick={() => setMicMuted((v) => !v)}
                >
                  <i />
                </button>
              </div>
            </div>
          ) : null}
          {refused ? <ErrorRowView kind={refused.kind} vars={errVars(refused.kind)} /> : null}
          {generic ? (
            <div className="vlk-err is-red" role="alert">
              <span className="vlk-err-i">
                <Clock size={16} aria-hidden="true" />
              </span>
              <div>
                <b>{t("vlk.errOther")}</b>
                <small>{generic}</small>
              </div>
            </div>
          ) : null}
          <div className="vlk-btns">
            {refused ? (
              <>
                {refused.kind === "full" ? (
                  <button type="button" className="vlk-btn is-pri is-lg" onClick={() => { setRefused(null); join(); }}>
                    {t("vlk.retry")}
                  </button>
                ) : null}
                <button type="button" className={`vlk-btn is-lg ${refused.kind === "full" ? "is-sec" : "is-pri"}`} onClick={() => finish(refused.res, { quiet: true })}>
                  {t("vlk.goServer")}
                </button>
              </>
            ) : signedIn ? (
              <button type="button" className="vlk-btn is-pri is-lg" onClick={join} disabled={joining} data-testid="vlk-join">
                {joining ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                {joining ? t("vlk.joining") : t("vlk.joinServer")}
              </button>
            ) : phoneWeb ? (
              <>
                <button type="button" className="vlk-btn is-pri is-lg" onClick={openApp} data-testid="vlk-open-app">
                  {t("vlk.openApp")}
                </button>
                <button type="button" className="vlk-btn is-sec is-lg" onClick={() => needAuth("login")}>
                  {t("vlk.login")}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="vlk-btn is-pri is-lg" onClick={() => needAuth("login")} data-testid="vlk-login">
                  <LogIn size={18} aria-hidden="true" />
                  {t("vlk.loginJoin")}
                </button>
                <button type="button" className="vlk-btn is-sec is-lg" onClick={() => needAuth("register")}>
                  {t("vlk.registerJoin")}
                </button>
              </>
            )}
          </div>
          <p className="vlk-fine">
            {phoneWeb && !signedIn
              ? expiryText
                ? t("vlk.finePhone", { expiry: expiryText })
                : t("vlk.finePhoneNever")
              : t("vlk.fine", { server: server?.name || "" })}
          </p>
        </div>
      </motion.div>
    );
  }

  return (
    <div className={`vlk-page${phone ? " is-phone" : ""}`} data-testid="voice-link-landing">
      {showSiteTop ? (
        <header className="vlk-site-top">
          <span className="vlk-brand">
            <span className="vlk-mark" aria-hidden="true">
              <DescallMark size={16} />
            </span>
            Descall
          </span>
          {!signedIn ? (
            <span className="vlk-site-btns">
              <button type="button" className="vlk-btn is-sec" onClick={() => needAuth("login")}>
                {t("vlk.login")}
              </button>
              <button type="button" className="vlk-btn is-pri" onClick={() => needAuth("register")}>
                {t("vlk.register")}
              </button>
            </span>
          ) : null}
        </header>
      ) : null}
      <main className="vlk-stage">{body}</main>
      {loadErr && !deadKind ? (
        <button type="button" className="vlk-btn is-sec vlk-retry" onClick={() => setAttempt((n) => n + 1)}>
          {t("vlk.retry")}
        </button>
      ) : null}
    </div>
  );
}
