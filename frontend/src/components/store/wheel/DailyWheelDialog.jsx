/**
 * Günlük çark window (owner pick draft A "Olasılık çarkı", docs/design/daily-wheel/draft-a.*):
 * desktop = a 940 x 700 dialog over the app (wheel on the left, Olasılıklar / Geçmiş on the
 * right), phone = a full-screen sheet. The server decides the spin first (POST /spin); the
 * animation only lands on that result: 5 turns in 5.2 s, ease out, a 2 degree overshoot that
 * springs back, the pointer ticks back 16 degrees at every slice border, the won slice lights
 * up in its colour, the wheel dims and the result card pops. Reduce Motion: no spin, the slice
 * lights up within 200 ms and the card appears. Sounds are off by default (lib/dailyWheelSound),
 * haptics: a selection tick per border (max 30), success at the end (rare: heavy + success).
 * Portaled (OverlayPortal), .dwh-scrim is in the overlay.css lists, focus is trapped
 * (useModalFocus), Esc closes. Strings dwh.* (7 locales), styles styles/daily-wheel.css.
 */
import "../../../styles/daily-wheel.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crown, Info, Lock, Sparkle, Store, X, Clock } from "../../ui/Icon.jsx";
import OverlayPortal from "../../ui/OverlayPortal";
import useModalFocus from "../../../hooks/useModalFocus";
import { useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { BY_ID, HAPTIC_MAX, SPIN_MS, crossedBoundary, finalAngle, restAngle, spinAngle, todaysSpins } from "../../../lib/dailyWheel.js";
import { refreshDailyWheel, setNotifyReady, spinWheel, useDailyWheel, wearTry } from "../../../lib/dailyWheelStore.js";
import { getDailyWheelTryOptions } from "../../../api/dailyWheel.js";
import { wheelSound } from "../../../lib/dailyWheelSound.js";
import { hapticImpactRigid, hapticSelection, hapticSuccess } from "../../../lib/haptics.js";
import shop2Api from "../../../lib/shop2Api.js";
import { useItemName } from "../../shop2/Shop2Art.jsx";
import WheelDisc, { RewardGlyph } from "./WheelDisc.jsx";
import { Fair, FirstSpinRow, HistoryPanel, LeftLine, LockBox, NotifyRow, OddsList, PlusLine, Seg, TryPicker, useLeft, useSecondTick } from "./DailyWheelParts.jsx";

function reducedMotion() {
  try {
    return document.documentElement.classList.contains("reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function errorKey(err) {
  const code = err?.code || "";
  if (code === "wallet_frozen") return "dwh.err.frozen";
  if (code === "banned") return "dwh.err.banned";
  if (code === "plus_required") return "dwh.err.plus";
  if (code === "rate_limited" || err?.status === 429) return "dwh.err.rate";
  if (code === "not_ready") return "dwh.err.notReady";
  return "dwh.err.generic";
}

const SPARKS = 14;
function Sparks({ n = SPARKS, on }) {
  if (!on) return null;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const d = 150 + (i % 3) * 40;
    return (
      <i
        key={i}
        className="dwh-spark"
        aria-hidden="true"
        style={{ "--t": i % 2 ? "61,214,190" : "246,196,82", "--dx": `${Math.round(Math.cos(a) * d)}px`, "--dy": `${Math.round(Math.sin(a) * d)}px`, animationDelay: `${(i % 4) * 40}ms` }}
      />
    );
  });
}

export default function DailyWheelDialog({ open, phone = false, initialTab = "odds", onClose, onNavigate, me }) {
  const { t } = useLocale();
  const { toast } = useToast();
  const nameOf = useItemName();
  const left = useLeft();
  const { status } = useDailyWheel();
  const ref = useRef(null);
  const rotRef = useRef(null);
  const ptrRef = useRef(null);
  const angleRef = useRef(0);
  // Where the wheel rests (degrees): set before a spin starts, so the labels already read
  // upright for the landing while the wheel is still turning fast.
  const [restTurn, setRestTurn] = useState(0);
  const rafRef = useRef(0);
  const timers = useRef([]);
  const [tab, setTab] = useState(initialTab === "history" ? "history" : "odds");
  const [phase, setPhase] = useState("idle"); // idle | wait | spinning | result
  const [result, setResult] = useState(null);
  const [hi, setHi] = useState(null);
  const [done, setDone] = useState(false);
  const [cardOn, setCardOn] = useState(false);
  const [view, setView] = useState("wheel"); // wheel | try
  const [trySpin, setTrySpin] = useState(null);
  const [tryItems, setTryItems] = useState(null);
  const [tryBusy, setTryBusy] = useState(null);
  const [notifyBusy, setNotifyBusy] = useState(false);
  const now = useSecondTick(open);
  useModalFocus(open, ref, { allowTextFocus: false });

  const today = status?.today || null;
  const spinsToday = useMemo(() => todaysSpins(status, now), [status, now]);
  const latest = spinsToday[0] || null;
  const mode = !status?.ready ? "soon" : status.banned ? "blocked" : status.frozen ? "frozen" : today?.left > 0 ? (today.used > 0 ? "plus" : "ready") : "tomorrow";
  const showing = phase === "spinning" || phase === "result" || phase === "wait";
  // Draft: while the wheel turns and its card shows, the header line and the line under the button stay
  // as they were before the press; only the button text changes.
  const spinModeRef = useRef(null);
  if (!showing) spinModeRef.current = mode;
  const shownMode = showing && spinModeRef.current ? spinModeRef.current : mode;

  useEffect(() => {
    if (!open) return undefined;
    void refreshDailyWheel({ force: true });
    setTab(initialTab === "history" ? "history" : "odds");
    return undefined;
  }, [open, initialTab]);

  // Resting angle when nothing is spinning: today's last result under the pointer.
  useEffect(() => {
    if (!open || showing) return;
    const a = latest && mode === "tomorrow" ? restAngle(latest.reward) : 0;
    angleRef.current = a;
    setRestTurn(a);
    if (rotRef.current) rotRef.current.style.transform = `rotate(${a}deg)`;
  }, [open, showing, latest, mode]);

  const clearTimers = useCallback(() => {
    for (const id of timers.current) clearTimeout(id);
    timers.current = [];
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  }, []);
  useEffect(() => () => clearTimers(), [clearTimers]);

  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));

  const reset = useCallback(() => {
    clearTimers();
    setPhase("idle");
    setResult(null);
    setHi(null);
    setDone(false);
    setCardOn(false);
    setView("wheel");
  }, [clearTimers]);

  const close = useCallback(() => {
    reset();
    onClose?.();
  }, [onClose, reset]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (view === "try") setView("wheel");
        else close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, view]);

  const land = useCallback((id) => {
    setHi(id);
    setDone(true);
    const rare = BY_ID[id]?.kind === "rare";
    wheelSound(rare ? "rare" : "win");
    if (rare) hapticImpactRigid();
    hapticSuccess();
    later(() => {
      setCardOn(true);
      setPhase("result");
    }, 650);
  }, []);

  const animateTo = useCallback((id) => {
    const el = rotRef.current;
    const start = angleRef.current;
    if (reducedMotion() || !el) {
      const a = restAngle(id, 3);
      angleRef.current = a;
      setRestTurn(a);
      if (el) el.style.transform = `rotate(${a}deg)`;
      setHi(id);
      setDone(true);
      later(() => {
        setCardOn(true);
        setPhase("result");
      }, 200);
      return;
    }
    const base = start - (((start % 360) + 360) % 360);
    const target = base + finalAngle(id);
    setRestTurn(target);
    const delta = target - start;
    let prev = start;
    let ticks = 0;
    const t0 = performance.now();
    wheelSound("whoosh");
    const step = (ts) => {
      const p = Math.min(1, (ts - t0) / SPIN_MS);
      const ang = start + spinAngle(p, delta);
      el.style.transform = `rotate(${ang}deg)`;
      if (crossedBoundary(prev, ang)) {
        const ptr = ptrRef.current;
        if (ptr) {
          ptr.style.transform = "rotate(-16deg)";
          later(() => {
            if (ptrRef.current) ptrRef.current.style.transform = "";
          }, 70);
        }
        if (ticks < HAPTIC_MAX) {
          ticks += 1;
          hapticSelection();
        }
        wheelSound("tick");
      }
      prev = ang;
      angleRef.current = ang;
      if (p < 1) rafRef.current = requestAnimationFrame(step);
      else {
        rafRef.current = 0;
        land(id);
      }
    };
    rafRef.current = requestAnimationFrame(step);
  }, [land]);

  const doSpin = useCallback(async () => {
    if (phase !== "idle" || !today?.nextSeq) return;
    setPhase("wait");
    setCardOn(false);
    setHi(null);
    setDone(false);
    try {
      const out = await spinWheel(today.nextSeq);
      setResult({ spin: out.spin, item: out.item || null });
      setPhase("spinning");
      animateTo(out.spin.reward);
    } catch (err) {
      setPhase("idle");
      toast(t(errorKey(err)), "error");
    }
  }, [phase, today, animateTo, toast, t]);

  const openTry = useCallback(async (spin) => {
    setTrySpin(spin);
    setView("try");
    setTryItems(null);
    try {
      const out = await getDailyWheelTryOptions();
      setTryItems(out?.items || []);
    } catch {
      setTryItems([]);
    }
  }, []);

  const wear = useCallback(async (item) => {
    if (!trySpin) return;
    setTryBusy(item.id);
    try {
      await wearTry(trySpin.id, item.id);
      toast(t("dwh.toast.tryOn", { item: nameOf(item) }), "success");
      try {
        window.dispatchEvent(new CustomEvent("descall:shop-inventory-changed", { detail: { source: "wheel" } }));
      } catch {
        /* no window */
      }
      reset();
    } catch (err) {
      toast(t(err?.code === "already_owned" ? "dwh.err.owned" : errorKey(err)), "error");
    } finally {
      setTryBusy(null);
    }
  }, [trySpin, toast, t, nameOf, reset]);

  const equipRare = useCallback(async (item) => {
    try {
      await shop2Api.equip([item.id]);
      toast(t("dwh.toast.equipped", { item: nameOf(item) }), "success");
      try {
        window.dispatchEvent(new CustomEvent("descall:shop-inventory-changed", { detail: { source: "wheel" } }));
      } catch {
        /* no window */
      }
      reset();
    } catch (err) {
      toast(err?.message || t("dwh.err.generic"), "error");
    }
  }, [toast, t, nameOf, reset]);

  const toggleNotify = useCallback(async (on) => {
    setNotifyBusy(true);
    try {
      await setNotifyReady(on);
    } catch {
      toast(t("dwh.err.generic"), "error");
    } finally {
      setNotifyBusy(false);
    }
  }, [toast, t]);

  if (!open) return null;

  const resetsAt = today?.resetsAt || null;
  const plusLeftAfter = result && today?.left > 0;
  const r = result ? BY_ID[result.spin.reward] : null;
  const rareItem = result?.item || null;

  let resCard = null;
  if (result && r) {
    const s = result.spin;
    let title = t(`dwh.reward.${r.id}.label`);
    let text = "";
    let acts = null;
    let nx = (
      <div className="dwh-nx">
        <Clock size={13} />
        {plusLeftAfter ? t("dwh.res.nextPlus") : t("dwh.res.next", { time: left(resetsAt, now) })}
      </div>
    );
    const ok = <button type="button" className="dwh-btn" onClick={reset} data-wheel-ok="">{t("dwh.res.ok")}</button>;
    if (r.kind === "coin" || (r.kind === "rare" && (s.fallback || !rareItem))) {
      title = t("dwh.reward.coinN", { n: s.amount || r.amount });
      text = r.kind === "rare" ? t("dwh.res.rareFallback") : t("dwh.res.coinText");
      acts = ok;
    } else if (r.kind === "coupon") {
      text = t("dwh.res.cpnText");
      acts = (
        <>
          <button type="button" className="dwh-btn is-pri" onClick={() => { close(); onNavigate?.("/store"); }} data-wheel-use-store="">
            <Store size={16} />{t("dwh.res.useInStore")}
          </button>
          {ok}
        </>
      );
    } else if (r.kind === "try") {
      text = t("dwh.res.tryText");
      acts = (
        <>
          <button type="button" className="dwh-btn is-pri" onClick={() => openTry(s)} data-wheel-try-open=""><Sparkle size={15} />{t("dwh.try.pick")}</button>
          <button type="button" className="dwh-btn" onClick={reset}>{t("dwh.res.later")}</button>
        </>
      );
    } else if (r.kind === "shield") {
      text = t("dwh.res.shdText");
      acts = ok;
    } else if (r.kind === "rare") {
      title = nameOf(rareItem);
      text = t("dwh.res.rareText");
      acts = (
        <>
          <button type="button" className="dwh-btn is-pri" onClick={() => equipRare(rareItem)} data-wheel-equip=""><Sparkle size={15} />{t("dwh.res.equipNow")}</button>
          <button type="button" className="dwh-btn" onClick={reset}>{t("dwh.res.later")}</button>
        </>
      );
      nx = <div className="dwh-nx"><Info size={13} />{t("dwh.res.rareNote")}</div>;
    }
    resCard = (
      <>
        <div className={`dwh-res${cardOn ? " is-on" : ""}`} style={{ "--t": r.tone }} role="status" aria-live="polite" data-wheel-result={r.id}>
          <RewardGlyph id={r.id} size={72} />
          <div className="dwh-k">{r.kind === "rare" && !s.fallback && rareItem ? t("dwh.res.kickerRare") : t("dwh.res.kicker")}</div>
          <h4>{title}</h4>
          <p>{text}</p>
          <div className="dwh-acts">{acts}</div>
          {nx}
        </div>
        <Sparks n={phone ? 10 : SPARKS} on={cardOn} />
      </>
    );
  }

  const lockNode = mode === "tomorrow" && !showing && resetsAt ? <LockBox resetsAt={resetsAt} now={now} /> : null;
  const wheelSize = phone ? (mode === "tomorrow" && !showing ? 300 : 328) : 410;
  const dimWheel = (cardOn && phase === "result") || Boolean(lockNode);
  const restHi = mode === "tomorrow" && !showing ? null : hi;

  let btn;
  if (showing) {
    btn = (
      <button type="button" className={`dwh-btn is-pri is-lg dwh-spinbtn${shownMode === "plus" ? " is-plus" : ""}`} disabled data-wheel-spin="">
        {phase === "result" ? (plusLeftAfter ? <><Crown size={18} />{t("dwh.plusSpin")}</> : <><Lock size={16} />{t("dwh.tomorrow")}</>) : <><Sparkle size={18} />{t("dwh.spinning")}</>}
      </button>
    );
  } else if (mode === "ready") {
    btn = <button type="button" className="dwh-btn is-pri is-lg dwh-spinbtn" onClick={doSpin} data-wheel-spin=""><Sparkle size={18} />{t("dwh.spin")}</button>;
  } else if (mode === "plus") {
    btn = <button type="button" className="dwh-btn is-pri is-lg dwh-spinbtn is-plus" onClick={doSpin} data-wheel-spin=""><Crown size={18} />{t("dwh.plusSpin")}</button>;
  } else {
    btn = (
      <button type="button" className="dwh-btn is-lg dwh-spinbtn" disabled data-wheel-spin="">
        <Lock size={16} />{mode === "tomorrow" ? t("dwh.tomorrow") : mode === "soon" ? t("dwh.soon") : t("dwh.spin")}
      </button>
    );
  }

  const sub =
    shownMode === "tomorrow" && latest
      ? t("dwh.subUsed", { reward: latest.kind === "coin" || (latest.kind === "rare" && latest.fallback) ? t("dwh.reward.coinN", { n: latest.amount }) : t(`dwh.reward.${latest.reward}.label`) })
      : shownMode === "plus"
        ? t("dwh.subPlus", { used: today.used, allowed: today.allowed })
        : mode === "frozen"
          ? t("dwh.err.frozen")
          : t(phone ? "dwh.subPhone" : "dwh.sub");
  const plusPill = status?.plus || mode === "plus"
    ? <span className="dwh-pill is-plus"><Crown size={12} />{t("dwh.plusBadge")}</span>
    : !phone ? <span className="dwh-pill is-plus"><Crown size={12} />{t("dwh.plusPill")}</span> : null;

  const stage = (
    <div className={phone ? "dwh-ps-stage" : "dwh-stage"} data-wheel-stage="">
      <WheelDisc size={wheelSize} turn={restTurn} rotRef={rotRef} ptrRef={ptrRef} hi={restHi} dim={dimWheel} done={done} lock={lockNode} label={t("dwh.wheelAria")} />
      {btn}
      {!phone && (shownMode === "ready" || shownMode === "plus") ? <LeftLine status={status} frozenMode={showing ? shownMode : null} /> : null}
      {!phone && mode === "tomorrow" && !showing ? (
        <div className="dwh-stage-foot">
          <NotifyRow on={status?.settings?.notifyReady === true} onToggle={toggleNotify} busy={notifyBusy} />
          {!status?.plus ? <PlusLine k="dwh.plusLineToday" /> : null}
        </div>
      ) : null}
      {resCard}
    </div>
  );

  const fairText =
    result && r?.kind === "rare" && rareItem && !result.spin.fallback
      ? t("dwh.fairRare")
      : mode === "plus"
        ? t("dwh.fairPlus")
        : t("dwh.fairDesk");

  const tryView = (
    <div className="dwh-tryview">
      <div className="dwh-tryhead">
        <h4>{t("dwh.try.title")}</h4>
        <p>{t("dwh.try.sub")}</p>
      </div>
      <TryPicker items={tryItems} loading={tryItems == null} onWear={wear} busyId={tryBusy} me={me} />
      <button type="button" className="dwh-btn" onClick={() => setView("wheel")}>{t("dwh.try.back")}</button>
    </div>
  );

  const listPanel = tab === "history" ? <HistoryPanel status={status} onPickTry={openTry} now={now} /> : <OddsList />;

  return (
    <OverlayPortal>
      <div className={`dwh-root${phone ? " is-phone" : ""}`} data-testid="daily-wheel">
        <div className="dwh-scrim" onClick={phase === "spinning" || phase === "wait" ? undefined : close} aria-hidden="true" />
        <div ref={ref} className={phone ? "dwh-dlg dwh-psheet" : "dwh-dlg dwh-wdlg"} role="dialog" aria-modal="true" aria-labelledby="dwh-title" tabIndex={-1}>
          {phone ? (
            <>
              <div className="dwh-grab" aria-hidden="true" />
              <div className="dwh-ps-h">
                <h3 id="dwh-title">{t(tab === "history" ? "dwh.historyTitle" : "dwh.title")}</h3>
                {tab !== "history" && (status?.plus && mode === "plus") ? plusPill : null}
                <button type="button" className="dwh-xbtn" onClick={close} aria-label={t("dwh.close")}><X size={16} /></button>
              </div>
              {view === "try" ? tryView : (
                <>
                  {tab !== "history" ? <div className="dwh-ps-sub">{sub}</div> : null}
                  {tab !== "history" ? stage : null}
                  <div className={`dwh-ps-foot${tab === "history" ? " is-hist" : ""}`}>
                    {tab !== "history" && mode === "ready" && !status?.plus && !showing ? <PlusLine /> : null}
                    {tab !== "history" && mode === "plus" && latest && !showing ? <FirstSpinRow view={latest} now={now} /> : null}
                    {tab !== "history" && mode === "tomorrow" && !showing ? (
                      <>
                        <NotifyRow on={status?.settings?.notifyReady === true} onToggle={toggleNotify} busy={notifyBusy} />
                        {!status?.plus ? <PlusLine k="dwh.plusLineToday" /> : null}
                      </>
                    ) : null}
                    {tab !== "history" && (mode === "plus" || (cardOn && r?.kind === "rare")) ? <Fair text={fairText} /> : null}
                    {!(cardOn && r?.kind === "rare") ? (
                      <>
                        <Seg tab={tab} onTab={setTab} />
                        <div className="dwh-ps-list">{listPanel}</div>
                      </>
                    ) : null}
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <div className="dwh-wdlg-h">
                <div className="dwh-grow">
                  <h3 id="dwh-title">{t("dwh.title")}</h3>
                  <p>{sub}</p>
                </div>
                {plusPill}
                <button type="button" className="dwh-xbtn" onClick={close} aria-label={t("dwh.close")}><X size={16} /></button>
              </div>
              <div className="dwh-wdlg-b">
                {view === "try" ? tryView : stage}
                <div className="dwh-side">
                  <Seg tab={tab} onTab={setTab} />
                  <div className="dwh-side-list">{listPanel}</div>
                  {tab === "odds" ? <Fair text={fairText} /> : null}
                  {mode === "plus" && latest && tab === "odds" ? <FirstSpinRow view={latest} now={now} /> : null}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </OverlayPortal>
  );
}
