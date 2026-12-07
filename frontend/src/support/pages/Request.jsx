// Destek talebi: an account (signed in through descall.com) or a verified e-mail (guest:
// address -> Turnstile -> 6-digit code) writes a request. Requests are feedback rows on the
// server; the team answers there and by e-mail (guests) or in the app (accounts).
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { Link, useRouter } from "../router.jsx";
import { tx, activeLocale } from "../i18n.js";
import { pathFor, TOPICS } from "../routes.mjs";
import { api, ApiError } from "../api.js";
import { useSession, appSigninUrl } from "../session.jsx";
import { useApi, forget } from "../useApi.js";
import { mountTurnstile } from "../turnstile.js";
import { describeDevice } from "../device.mjs";
import { CATEGORY_ICON, ErrorNote, Loading, errorText } from "../ui.jsx";

const LIMITS = { subjectMin: 4, subjectMax: 120, descriptionMin: 20, descriptionMax: 4000, shotsMax: 3 };
const SHOT_TYPES = ["image/png", "image/jpeg", "image/webp"];

/* ---------------- guest sign-in (e-mail + code) ---------------- */

function Stepper({ step }) {
  const steps = ["email", "verify", "request"];
  const at = steps.indexOf(step);
  return (
    <ol className="sup-stepper">
      {steps.map((s, i) => (
        <li key={s} className={`sup-stp ${i < at ? "done" : i === at ? "cur" : ""}`} aria-current={i === at ? "step" : undefined}>
          <i aria-hidden="true">{i < at ? <Icon name="CheckCircle" size={14} /> : i + 1}</i>
          {tx(`guest.step.${s}`)}
        </li>
      ))}
    </ol>
  );
}

function CodeBoxes({ value, onChange, disabled, invalid }) {
  const refs = useRef([]);
  const digits = value.padEnd(6, " ").slice(0, 6).split("");
  const set = (i, ch) => {
    const arr = value.padEnd(6, " ").split("");
    arr[i] = ch;
    onChange(arr.join("").replace(/\s+$/, "").replace(/ /g, ""));
  };
  const onInput = (i, e) => {
    const v = e.target.value.replace(/\D/g, "");
    if (v.length > 1) {
      onChange(v.slice(0, 6));
      refs.current[Math.min(v.length, 5)]?.focus();
      return;
    }
    set(i, v);
    if (v && i < 5) refs.current[i + 1]?.focus();
  };
  const onKey = (i, e) => {
    if (e.key === "Backspace" && !digits[i].trim() && i > 0) refs.current[i - 1]?.focus();
    if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
  };
  return (
    <div className="sup-code" role="group" aria-label={tx("guest.code")}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          pattern="[0-9]*"
          maxLength={i === 0 ? 6 : 1}
          value={d.trim()}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-label={tx("guest.digit", { n: i + 1 })}
          onChange={(e) => onInput(i, e)}
          onKeyDown={(e) => onKey(i, e)}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

function GuestFlow({ onDone }) {
  const config = useApi("/config");
  const ts = config.data?.turnstile || null;
  const needsHuman = Boolean(ts?.enabled && ts?.siteKey && ts?.actions?.support_guest);
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [human, setHuman] = useState({ token: null, unavailable: null });
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [wait, setWait] = useState(0);
  const box = useRef(null);
  const codeRef = useRef(null);

  useEffect(() => {
    if (step !== "email" || !needsHuman || !box.current) return undefined;
    setHuman({ token: null, unavailable: null });
    return mountTurnstile(box.current, {
      siteKey: ts.siteKey,
      language: activeLocale().toLowerCase(),
      theme: document.documentElement.getAttribute("data-theme"),
      onToken: (token) => setHuman({ token, unavailable: null }),
      onExpire: () => setHuman({ token: null, unavailable: null }),
      onError: (reason) => setHuman({ token: null, unavailable: reason }),
    });
  }, [step, needsHuman, ts?.siteKey]);

  useEffect(() => {
    if (!wait) return undefined;
    const t = setTimeout(() => setWait((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  useEffect(() => {
    if (step === "verify") codeRef.current?.querySelector("input")?.focus();
  }, [step]);

  const sendCode = async (e) => {
    e?.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(new ApiError("EMAIL_INVALID", 400));
      return;
    }
    if (needsHuman && !human.token && !human.unavailable) {
      setError(new ApiError("HUMAN", 400));
      return;
    }
    setBusy(true);
    try {
      const out = await api("/guest/code", {
        method: "POST",
        body: {
          email: email.trim(),
          turnstileClient: 1,
          ...(human.token ? { turnstileToken: human.token } : { turnstileUnavailable: human.unavailable || (needsHuman ? "none" : "disabled") }),
        },
      });
      setChallenge(out);
      setCode("");
      setWait(45);
      setStep("verify");
    } catch (err) {
      setError(err?.code === "turnstile_required" || err?.code === "turnstile_failed" ? new ApiError("HUMAN", 400) : err);
      setHuman({ token: null, unavailable: null });
      try {
        globalThis.turnstile?.reset?.();
      } catch {
        /* widget gone */
      }
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e?.preventDefault();
    if (code.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      const out = await api("/guest/verify", { method: "POST", body: { challenge: challenge.challenge, code } });
      onDone(out.token, out.me);
    } catch (err) {
      setError(err);
      if (["CHALLENGE_USED", "CHALLENGE_INVALID", "TOO_MANY_TRIES"].includes(err?.code)) setCode("");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (step === "verify" && code.length === 6 && !busy) verify();
  }, [code]);

  const left = error?.data?.left;
  return (
    <section className="sup-guest-wrap" aria-labelledby="sup-guest-t">
      <Stepper step={step} />
      <div className="sup-card sup-guest">
        {step === "email" ? (
          <form onSubmit={sendCode} noValidate>
            <span className="sup-ict"><Icon name="EnvelopeSimple" size={24} /></span>
            <h3 id="sup-guest-t">{tx("guest.emailTitle")}</h3>
            <p className="sup-mut">{tx("guest.emailText")}</p>
            <div className="sup-fld">
              <label className="sup-fl" htmlFor="sup-email">{tx("guest.email")}</label>
              <input id="sup-email" className="sup-inp" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tx("guest.emailPh")} required maxLength={254} />
            </div>
            {needsHuman ? (
              <div className="sup-bot" aria-live="polite">
                <Icon name={human.token ? "CheckCircle" : "ShieldCheck"} size={22} />
                <div>
                  <b>{human.token ? tx("guest.humanDone") : tx("guest.human")}</b>
                  {human.unavailable ? <span className="sup-mut sup-sm">{tx("guest.humanFailed")}</span> : null}
                </div>
                <div ref={box} className="sup-ts" />
              </div>
            ) : null}
            <ErrorNote error={error} />
            <button type="submit" className="sup-btn sup-btn-lg sup-btn-full" disabled={busy}>
              {busy ? <Icon name="CircleNotch" size={18} className="sup-spin" /> : <Icon name="PaperPlaneRight" size={18} />}
              {tx("guest.sendCode")}
            </button>
          </form>
        ) : (
          <form onSubmit={verify} noValidate>
            <span className="sup-ict"><Icon name="LockKey" size={24} /></span>
            <h3 id="sup-guest-t">{tx("guest.codeTitle")}</h3>
            <p className="sup-mut">{tx("guest.codeText", { email: challenge?.email || email })}</p>
            <div ref={codeRef}>
              <CodeBoxes value={code} onChange={setCode} disabled={busy} invalid={Boolean(error)} />
            </div>
            {error ? (
              <p className="sup-err" role="alert">
                {errorText(error)}
                {Number.isInteger(left) && left > 0 ? ` ${tx("guest.left", { n: left })}` : ""}
              </p>
            ) : null}
            <button type="submit" className="sup-btn sup-btn-lg sup-btn-full" disabled={busy || code.length !== 6}>
              {busy ? <Icon name="CircleNotch" size={18} className="sup-spin" /> : <Icon name="CheckCircle" size={18} />}
              {tx("guest.verify")}
            </button>
            <div className="sup-resend">
              {wait ? (
                <span className="sup-mut">{tx("guest.resendIn", { s: wait })}</span>
              ) : (
                <button type="button" className="sup-lnk" onClick={() => { setStep("email"); setError(null); }}>
                  <Icon name="ArrowClockwise" size={14} />
                  {tx("guest.resend")}
                </button>
              )}
              <span className="sup-sp" />
              <button type="button" className="sup-lnk" onClick={() => { setStep("email"); setError(null); setWait(0); }}>
                {tx("guest.changeEmail")}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/* ---------------- the request form ---------------- */

async function uploadShot(file) {
  const form = new FormData();
  form.append("file", file);
  return api("/upload", { method: "POST", auth: true, form });
}

function Suggestions({ subject }) {
  const locale = activeLocale();
  const [items, setItems] = useState([]);
  useEffect(() => {
    const q = subject.trim();
    if (q.length < 4) {
      setItems([]);
      return undefined;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api(`/search?q=${encodeURIComponent(q.slice(0, 80))}`, { signal: ctrl.signal })
        .then((out) => setItems((out?.items || []).slice(0, 3)))
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [subject]);
  if (!items.length) return null;
  return (
    <div className="sup-suggest" aria-live="polite">
      <Icon name="Sparkle" size={18} />
      <span>{tx("req.suggest")}</span>
      {items.map((a) => (
        <Link key={a.slug} to={pathFor(locale, "article", a.slug)} target="_blank" rel="noopener">
          {a.title}
          <Icon name="ArrowSquareOut" size={12} />
        </Link>
      ))}
    </div>
  );
}

function RequestForm({ me, onSent }) {
  const { query } = useRouter();
  const initialTopic = TOPICS.includes(query.get("topic")) ? query.get("topic") : "";
  const [topic, setTopic] = useState(initialTopic);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [shots, setShots] = useState([]);
  const [uploading, setUploading] = useState(0);
  const [withDevice, setWithDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const file = useRef(null);
  const device = useMemo(() => describeDevice(navigator.userAgent, { touch: navigator.maxTouchPoints > 1 }), []);

  const addFiles = async (list) => {
    setError(null);
    const room = LIMITS.shotsMax - shots.length - uploading;
    const files = [...list].slice(0, Math.max(0, room));
    if (list.length > room) setError(new ApiError("too_many_shots", 400));
    for (const f of files) {
      if (!SHOT_TYPES.includes(f.type) || f.size > 5 * 1024 * 1024) {
        setError(new ApiError("bad_file", 400));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const out = await uploadShot(f);
        if (out?.url) setShots((s) => [...s, { url: out.url, name: f.name }]);
      } catch (err) {
        setError(err);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const s = subject.trim();
    const d = description.trim();
    if (!topic) return setError(new ApiError("bad_topic", 400));
    if (s.length < LIMITS.subjectMin) return setError(new ApiError("subject_short", 400));
    if (d.length < LIMITS.descriptionMin) return setError(new ApiError("description_short", 400));
    setBusy(true);
    try {
      const out = await api("/requests", {
        method: "POST",
        auth: true,
        body: { topic, subject: s, description: d, attachments: shots.map((x) => x.url), device: withDevice ? device : { include: false } },
      });
      forget("/requests");
      onSent(out.item);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const name = me.kind === "user" ? me.displayName || me.username : me.email;
  return (
    <form className="sup-card sup-form" onSubmit={submit} noValidate>
      <div className="sup-form-h">
        <h2>{tx("req.formTitle")}</h2>
      </div>
      <div className="sup-acct">
        <span className="sup-av" aria-hidden="true">
          {me.kind === "user" && me.avatarUrl ? <img src={me.avatarUrl} alt="" width="42" height="42" /> : <Icon name={me.kind === "user" ? "UsersThree" : "EnvelopeSimple"} size={20} />}
        </span>
        <div>
          <span className="sup-mut sup-sm">{me.kind === "user" ? tx("req.signedInAs") : tx("req.guestAs")}</span>
          <b>{name}</b>
        </div>
        <span className="sup-chip sup-chip-ok">
          <Icon name="CheckCircle" size={14} />
          {me.kind === "user" ? "Descall" : tx("req.verified")}
        </span>
      </div>
      {me.kind === "user" ? <p className="sup-help">{tx("req.signedInHint")}</p> : null}

      <div className="sup-fld">
        <label className="sup-fl" htmlFor="sup-topic">{tx("req.topic")}</label>
        <div className="sup-select">
          <select id="sup-topic" className="sup-inp" value={topic} onChange={(e) => setTopic(e.target.value)} required>
            <option value="" disabled>{tx("req.topicPick")}</option>
            {TOPICS.map((t) => <option key={t} value={t}>{tx(`cat.${t}`)}</option>)}
          </select>
          <Icon name={CATEGORY_ICON[topic] || "CaretDown"} size={18} />
        </div>
      </div>

      <div className="sup-fld">
        <label className="sup-fl" htmlFor="sup-subject">{tx("req.subject")}</label>
        <input id="sup-subject" className="sup-inp" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={tx("req.subjectPh")} maxLength={LIMITS.subjectMax} required />
      </div>
      <Suggestions subject={subject} />

      <div className="sup-fld">
        <label className="sup-fl" htmlFor="sup-desc">{tx("req.description")}</label>
        <div className="sup-ta-wrap">
          <textarea id="sup-desc" className="sup-inp sup-ta" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={tx("req.descriptionPh")} maxLength={LIMITS.descriptionMax} rows={6} required aria-describedby="sup-desc-cnt" />
          <span className="sup-cnt" id="sup-desc-cnt">{tx("req.chars", { n: description.length, max: LIMITS.descriptionMax })}</span>
        </div>
      </div>

      <div className="sup-fld">
        <span className="sup-fl" id="sup-shots-l">{tx("req.shots")}</span>
        <div className="sup-thumbs" role="group" aria-labelledby="sup-shots-l">
          {shots.map((s, i) => (
            <div key={s.url} className="sup-thumb">
              <img src={s.url} alt="" />
              <button type="button" className="sup-x" onClick={() => setShots((list) => list.filter((_, j) => j !== i))} aria-label={`${tx("req.removeShot")} ${i + 1}`}>
                <Icon name="X" size={14} />
              </button>
            </div>
          ))}
          {Array.from({ length: uploading }).map((_, i) => (
            <div key={`u${i}`} className="sup-thumb sup-thumb-busy" role="status">
              <Icon name="CircleNotch" size={22} className="sup-spin" />
              <span className="sup-vh">{tx("req.uploading")}</span>
            </div>
          ))}
          {shots.length + uploading < LIMITS.shotsMax ? (
            <button type="button" className="sup-add" onClick={() => file.current?.click()}>
              <Icon name="ImageSquare" size={22} />
              {tx("req.addShot")}
            </button>
          ) : null}
          <input ref={file} type="file" accept={SHOT_TYPES.join(",")} multiple hidden onChange={(e) => { addFiles(e.target.files || []); e.target.value = ""; }} />
        </div>
        <span className="sup-help">{tx("req.shotsHelp")}</span>
      </div>

      <div className="sup-dev">
        <div className="sup-dev-h">
          <Icon name="DesktopTower" size={18} />
          <span className="sup-dev-t" id="sup-dev-t">{tx("req.device")}</span>
          <button
            type="button"
            role="switch"
            className="sup-sw"
            aria-checked={withDevice}
            aria-labelledby="sup-dev-t"
            onClick={() => setWithDevice((v) => !v)}
          />
        </div>
        <p className="sup-help">{tx("req.deviceHelp")}</p>
        {withDevice ? (
          <div className="sup-dev-c">
            {[device.os, device.browser].filter(Boolean).map((c) => <span key={c} className="sup-chip">{c}</span>)}
            <span className="sup-chip">{tx(`dev.${device.kind}`)}</span>
          </div>
        ) : null}
      </div>

      <ErrorNote error={error} />
      <div className="sup-form-f">
        <span className="sup-help">{tx("req.privacy")}</span>
        <button type="submit" className="sup-btn sup-btn-lg" disabled={busy || uploading > 0}>
          {busy ? <Icon name="CircleNotch" size={18} className="sup-spin" /> : <Icon name="PaperPlaneRight" size={18} />}
          {busy ? tx("req.sending") : tx("req.send")}
        </button>
      </div>
    </form>
  );
}

function Sent({ item }) {
  const locale = activeLocale();
  return (
    <div className="sup-card sup-empty sup-sent" role="status">
      <span className="sup-ict sup-ict-big sup-ict-ok"><Icon name="CheckCircle" size={30} /></span>
      <h2>{tx("req.sent", { ref: item.ref })}</h2>
      <p className="sup-mut">{tx("req.sentText")}</p>
      <Link to={pathFor(locale, "request-detail", item.id)} className="sup-btn">
        {tx("req.sentOpen")}
        <Icon name="ArrowRight" size={16} />
      </Link>
    </div>
  );
}

export function SignInChoice({ onGuest }) {
  const locale = activeLocale();
  const [guest, setGuest] = useState(false);
  if (guest) return <GuestFlow onDone={onGuest} />;
  return (
    <div className="sup-guest-g">
      <div className="sup-card sup-guest">
        <span className="sup-ict"><Icon name="SignIn" size={24} /></span>
        <h3>{tx("req.signInTitle")}</h3>
        <p className="sup-mut">{tx("req.signInText")}</p>
        <a className="sup-btn sup-btn-lg sup-btn-full" href={appSigninUrl(locale)}>
          <Icon name="SignIn" size={18} />
          {tx("req.signInButton")}
        </a>
      </div>
      <div className="sup-card sup-guest">
        <span className="sup-ict"><Icon name="EnvelopeSimple" size={24} /></span>
        <h3>{tx("req.guestTitle")}</h3>
        <p className="sup-mut">{tx("req.guestText")}</p>
        <button type="button" className="sup-ghost sup-ghost-lg sup-btn-full" onClick={() => setGuest(true)}>
          <Icon name="EnvelopeSimple" size={18} />
          {tx("req.guestButton")}
        </button>
      </div>
    </div>
  );
}

function Tips() {
  return (
    <aside className="sup-card sup-side-cta sup-tips">
      <span className="sup-eyebrow">
        <Icon name="Info" size={14} />
        {tx("req.tipsTitle")}
      </span>
      <ul>
        <li>{tx("req.tip1")}</li>
        <li>{tx("req.tip2")}</li>
        <li>{tx("req.tip3")}</li>
      </ul>
    </aside>
  );
}

export default function RequestPage() {
  const { me, checked, signIn } = useSession();
  const [sent, setSent] = useState(null);
  return (
    <div className="sup-wrap">
      <div className="sup-ttl">
        <h1>{tx("req.title")}</h1>
        <p className="sup-sub sup-sub-l">{tx("req.sub")}</p>
      </div>
      <div className="sup-form-g">
        <div>
          {!checked ? <Loading /> : sent ? <Sent item={sent} /> : me ? <RequestForm me={me} onSent={setSent} /> : <SignInChoice onGuest={signIn} />}
        </div>
        <Tips />
      </div>
    </div>
  );
}
