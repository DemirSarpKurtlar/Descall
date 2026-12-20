/**
 * Detail card of the connection bar (draft A): ping, loss, jitter, voice quality / path,
 * the relay note, the last 60 s of latency and "Bağlantıyı yenile". Desktop = popover
 * under the tile tag (330 px), phones = bottom sheet with a scrim. One at a time, opened
 * through connectionBarStore.openCard (NetChip). Esc / outside click / the X close it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, ArrowRightLeft, Copy, RefreshCw } from "../ui/Icon.jsx";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { focusablesIn } from "../../hooks/useModalFocus";
import { Avatar } from "../ui/Avatar";
import { useLocale, useT } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { copyText } from "../../lib/copyText";
import { trGenitive } from "../../lib/trSuffix.js";
import { isPhoneLayout, useNetCard, useNetView, connectionBarStore } from "../../hooks/useConnectionBar.js";
import { audioQualityKey, diagnosticsText, metricTone, sparkGeometry, toneFor } from "../../lib/connectionBar/model.js";
import { formatLoss, levelLabel } from "./ConnectionBar.jsx";
import "../../styles/connection-card.css";

const CARD_W = 330;

function genitive(name, locale) {
  if (!name) return "";
  if (locale === "tr") return trGenitive(name);
  if (locale === "en") return `${name}'s`;
  return name;
}

function Spark({ history, width, height, tone }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => setNow(Date.now()), [history]);
  const g = sparkGeometry(history, { width, height, now });
  return (
    <svg className={`cbar-spark-svg t-${tone}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {g ? (
        <>
          <line x1="0" x2={width} y1={g.base} y2={g.base} className="cbar-spark-base" />
          <polyline points={g.line} className="cbar-spark-line" />
          <polygon points={g.area} className="cbar-spark-area" />
        </>
      ) : (
        <line x1="0" x2={width} y1={height - 10} y2={height - 10} className="cbar-spark-base" />
      )}
    </svg>
  );
}

function Metric({ label, value, tone }) {
  return (
    <div>
      <small>{label}</small>
      <b className={`c-${tone}`}>{value}</b>
    </div>
  );
}

function CardBody({ card, view, phone, onClose }) {
  const t = useT();
  const { locale } = useLocale();
  const { toast } = useToast();
  const name = card.name || "";
  const tone = toneFor(view.state);
  const dash = "\u2013";
  const audio = audioQualityKey(view.audio);
  const fourth = !phone && audio
    ? { label: t("cbar.audioLabel"), value: t(audio.key), tone: audio.tone }
    : {
        label: t("cbar.pathLabel"),
        value: view.relay == null ? dash : t(view.relay ? "cbar.path.relay" : "cbar.path.direct"),
        tone: view.relay ? "fair" : view.relay === false ? "ok" : "muted",
      };
  const fair = view.state === "fair" || view.state === "poor";
  let foot = "";
  if (card.self) foot = t("cbar.foot.self");
  else if (view.source === "report" || view.source === "livekit") foot = t("cbar.foot.report", { name, nameGen: genitive(name, locale) });
  else if (view.state === "measuring") foot = t("cbar.foot.waiting");
  else {
    foot = t("cbar.foot.link", { name });
    if (fair && !phone) foot = `${foot} ${t("cbar.foot.blame", { name, nameGen: genitive(name, locale) })}`;
  }
  const canRefresh = connectionBarStore.canRefresh();
  const refresh = () => {
    connectionBarStore.refresh(card.self ? null : card.userId);
    onClose();
  };
  const copy = async () => {
    const text = diagnosticsText(view, {
      name,
      labels: {
        title: t("cbar.connection"),
        level: t("cbar.connection"),
        levelValue: levelLabel(view, t),
        ping: t("cbar.ping"),
        loss: t("cbar.loss"),
        jitter: t("cbar.jitter"),
        path: t("cbar.pathLabel"),
        pathValue: view.relay == null ? "" : t(view.relay ? "cbar.path.relay" : "cbar.path.direct"),
      },
    });
    const ok = await copyText(text);
    if (ok !== false) toast(t("cbar.copied"), "success");
  };
  const title = card.self ? t("cbar.cardTitleSelf") : t("cbar.cardTitle", { name });
  // DM call with a screen share: codec, size and frame rate of the stream this device sends /
  // receives (what the old CallQualityHud popup showed).
  const screen = card.self ? null : connectionBarStore.screenStats(card.userId);
  const avatar = phone ? 40 : 34;
  return (
    <>
      <div className="cbar-pop-h">
        <Avatar name={name || "?"} size={avatar} user={card.user} />
        <div>
          <b id="cbar-card-title">{title}</b>
          <small>{t("cbar.last60")}</small>
        </div>
        <span className={`cbar-lvl t-${tone}`}>{levelLabel(view, t)}</span>
      </div>
      <div className="cbar-kv">
        <Metric label={t("cbar.ping")} value={view.rtt != null ? t("cbar.ms", { ms: view.rtt }) : dash} tone={metricTone("rtt", view.rtt)} />
        <Metric label={t("cbar.loss")} value={view.loss != null ? formatLoss(view.loss, locale) : dash} tone={metricTone("loss", view.loss)} />
        <Metric label={t("cbar.jitter")} value={view.jitter != null ? t("cbar.ms", { ms: view.jitter }) : dash} tone={metricTone("jitter", view.jitter)} />
        <Metric label={fourth.label} value={fourth.value} tone={fourth.tone} />
      </div>
      {!phone && view.relay != null ? (
        <div className={`cbar-path${view.relay ? "" : " is-ok"}`}>
          {view.relay ? <ArrowRightLeft size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
          <div>
            <b>{t(view.relay ? "cbar.relayTitle" : "cbar.directTitle")}</b>
            <br />
            {t(view.relay ? "cbar.relayBody" : "cbar.directBody")}
          </div>
        </div>
      ) : null}
      {screen ? (
        <div className="cbar-screen" data-testid="cbar-screen">
          {screen.out ? (
            <div>
              <small>{t("Your screen")}</small>
              <b>{screen.out}</b>
            </div>
          ) : null}
          {screen.in ? (
            <div>
              <small>{t("Screen share")}</small>
              <b>{screen.in}</b>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="cbar-spark">
        <small>
          <span>{t("cbar.sparkLabel")}</span>
          <span>{t("cbar.sparkSpan")}</span>
        </small>
        <Spark history={view.history} width={phone ? 357 : 300} height={phone ? 54 : 46} tone={tone === "muted" ? "ok" : tone} />
      </div>
      <div className="cbar-foot">{foot}</div>
      {canRefresh || !phone ? (
        <div className="cbar-pop-a">
          {canRefresh ? (
            <button type="button" className={`cbar-btn${phone ? " is-lg" : ""}`} onClick={refresh}>
              <RefreshCw size={phone ? 17 : 15} aria-hidden="true" />
              {t("cbar.refresh")}
            </button>
          ) : null}
          {!phone ? (
            <button type="button" className="cbar-btn is-icon" onClick={copy} aria-label={t("cbar.copy")} title={t("cbar.copy")}>
              <Copy size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function placeCard(anchor, height) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!anchor) return { left: Math.max(8, (vw - CARD_W) / 2), top: Math.max(8, (vh - height) / 2) };
  let left = anchor.left;
  if (left + CARD_W > vw - 8) left = Math.max(8, anchor.right - CARD_W);
  left = Math.max(8, Math.min(left, vw - CARD_W - 8));
  let top = anchor.bottom + 27;
  let maxHeight = null;
  if (top + height > vh - 8) {
    const above = anchor.tagTop - height - 12;
    if (above >= 8) top = above;
    else {
      // Neither side fits: as low as it fits, never over the name tag that opened it
      // (the card then scrolls inside).
      top = Math.max(8, vh - height - 8, (anchor.tagBottom ?? anchor.bottom) + 8);
      if (top + height > vh - 8) maxHeight = Math.max(160, vh - top - 8);
    }
  }
  return { left, top, maxHeight };
}

export default function ConnectionCardHost() {
  const { card, close } = useNetCard();
  const view = useNetView(card?.userId, { self: Boolean(card?.self), seatNet: card?.seatNet || null });
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const phone = card ? isPhoneLayout() : false;

  useLayoutEffect(() => {
    if (!card || phone) {
      setPos(null);
      return;
    }
    const h = ref.current?.offsetHeight || 380;
    setPos(placeCard(card.anchor, h));
  }, [card, phone]);

  useEffect(() => {
    if (!card) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") close();
      // Phone sheet is modal: Tab / Shift+Tab stay inside it (the scrim keeps its tap-to-close).
      if (e.key === "Tab" && phone && ref.current) {
        const items = focusablesIn(ref.current);
        const active = document.activeElement;
        if (!items.length) {
          e.preventDefault();
          ref.current.focus({ preventScroll: true });
        } else if (e.shiftKey && (active === items[0] || active === ref.current || !ref.current.contains(active))) {
          e.preventDefault();
          items[items.length - 1].focus();
        } else if (!e.shiftKey && (active === items[items.length - 1] || !ref.current.contains(active))) {
          e.preventDefault();
          items[0].focus();
        }
      }
    };
    const onDown = (e) => {
      if (ref.current?.contains(e.target)) return;
      if (e.target?.closest?.(".cbar-chip, .cbar-selfbtn")) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    if (!phone) document.addEventListener("pointerdown", onDown, true);
    const onResize = () => close();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [card, phone, close]);

  useEffect(() => {
    if (card && ref.current) ref.current.focus({ preventScroll: true });
  }, [card]);

  if (!card || !view) return null;
  if (phone) {
    return (
      <OverlayPortal>
        <div className="cbar-scrim" onClick={close} aria-hidden="true" />
        <div ref={ref} className="cbar-sheet" role="dialog" aria-modal="true" aria-labelledby="cbar-card-title" tabIndex={-1}>
          <div className="cbar-grab" aria-hidden="true" />
          <CardBody card={card} view={view} phone onClose={close} />
        </div>
      </OverlayPortal>
    );
  }
  return (
    <OverlayPortal>
      <div
        ref={ref}
        className="cbar-pop"
        role="dialog"
        aria-labelledby="cbar-card-title"
        tabIndex={-1}
        style={pos ? { left: pos.left, top: pos.top, ...(pos.maxHeight ? { maxHeight: pos.maxHeight, overflowY: "auto" } : null) } : { left: -9999, top: 0 }}
      >
        <CardBody card={card} view={view} phone={false} onClose={close} />
      </div>
    </OverlayPortal>
  );
}
