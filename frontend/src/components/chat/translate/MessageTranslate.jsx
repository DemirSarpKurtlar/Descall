/**
 * Message translation in place (owner pick draft A "Yerinde çeviri",
 * docs/design/message-translate/). The bubble turns into the reader's app language; a line
 * under it reads "RU · Rusçadan çevrildi · Orijinali göster". Entry points: the desktop hover
 * toolbar, the right-click menu and the iPhone long-press menu (MessageList). Rules and the
 * session store live in lib/messageTranslate.js; the server does the work and only ids go out.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { displayName } from "../../../i18n/format.js";
import { getTranslateStatus, translateMessageRequest } from "../../../api/translate.js";
import { baseLang } from "../../../lib/langDetect.js";
import {
  PREFS_EVENT,
  PREFS_KEY,
  createAutoQueue,
  ensureAvailable,
  getEntry,
  markerCode,
  offerButton,
  offerMenu,
  readPrefs,
  requestBody,
  requestTranslation,
  subscribe,
  subscribeAvailable,
  toggleOriginal,
  trAblativeWord,
  trDativeWord,
  translatableText,
  translateAvailable,
  viewOf,
  wantsAuto,
} from "../../../lib/messageTranslate.js";
import { AlertCircle, Loader2, Translate } from "../../ui/Icon.jsx";
import MessageContent from "../MessageContent";
import "../../servers/l10n/serverL10n.css";
import "../../../styles/message-translate.css";

/* ---------------- shared subscriptions ---------------- */

let prefsSnap = readPrefs();
const prefsListeners = new Set();
function refreshPrefs() {
  prefsSnap = readPrefs();
  for (const fn of prefsListeners) fn();
}
if (typeof window !== "undefined") {
  window.addEventListener(PREFS_EVENT, refreshPrefs);
  window.addEventListener("storage", (e) => {
    if (e.key === PREFS_KEY) refreshPrefs();
  });
}
function subscribePrefs(fn) {
  prefsListeners.add(fn);
  return () => prefsListeners.delete(fn);
}
const getPrefs = () => prefsSnap;

/** Settings prefs (this device), re-rendering on change. */
export function useTranslatePrefs() {
  return useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
}

/** Whether translation is on for this account (GET /api/translate/status, shared, 10 min). */
export function useTranslateAvailable() {
  useEffect(() => {
    ensureAvailable(getTranslateStatus);
  }, []);
  return useSyncExternalStore(subscribeAvailable, translateAvailable, translateAvailable);
}

const autoQueue = createAutoQueue({
  run: (job) => requestTranslation({ key: job.key, text: job.text, body: job.body, fetcher: translateMessageRequest }),
});

/* ---------------- labels ---------------- */

function langName(code, ui) {
  const b = baseLang(code);
  return b ? displayName(b, ui, "language") : "";
}

/** Every form a string may need ({from}, {fromAbl}, {to}, {toDat}). */
export function nameVars(source, ui) {
  const from = langName(source, ui);
  const to = langName(ui, ui);
  return { from, to, fromAbl: trAblativeWord(from), toDat: trDativeWord(to) };
}

/* ---------------- hook ---------------- */

/**
 * Translation state of one bubble. `bubbleRef` is used only for the optional automatic
 * translation (messages that come into view).
 */
export function useMessageTranslation({ message, isOwn, conversationType, conversationId, serverId, currentUserId, bubbleRef }) {
  const { locale } = useLocale();
  const enabled = useTranslateAvailable();
  const prefs = useTranslatePrefs();
  const text = translatableText(message);
  const key = text && message?.id ? `${conversationType}:${message.id}:${locale}` : "";
  const entry = useSyncExternalStore(
    subscribe,
    () => (key ? getEntry(key) : null),
    () => null
  );
  const [tick, setTick] = useState(0);
  const view = useMemo(() => viewOf(entry, text), [entry, text, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const offer = useMemo(() => offerButton({ message, isOwn, readerLocale: locale, prefs, enabled }), [message, isOwn, locale, prefs, enabled]);
  const menu = offerMenu({ message, isOwn, enabled });

  const body = useMemo(() => {
    const b = requestBody({ conversationType, conversationId, serverId, myId: currentUserId, messageId: message?.id });
    return b ? { ...b, target: locale } : null;
  }, [conversationType, conversationId, serverId, currentUserId, message?.id, locale]);

  const start = useCallback(() => {
    if (!key || !body) return;
    requestTranslation({ key, text, body, fetcher: translateMessageRequest });
  }, [key, body, text]);

  const toggle = useCallback(() => {
    if (key) toggleOriginal(key);
  }, [key]);

  /** Toolbar / menu action: translate, or flip between translation and original. */
  const act = useCallback(() => {
    if (view.mode === "translated" || view.mode === "original") toggle();
    else if (view.mode !== "loading" && view.mode !== "limited") start();
  }, [view.mode, toggle, start]);

  // "Biraz bekle · N sn" counts down once a second while it is shown.
  useEffect(() => {
    if (view.mode !== "limited") return undefined;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [view.mode]);

  // Optional automatic translation (Settings, off by default): only once the bubble is on screen.
  const auto = Boolean(key && body && !entry && wantsAuto({ message, isOwn, readerLocale: locale, prefs, enabled }));
  useEffect(() => {
    if (!auto) return undefined;
    const el = bubbleRef?.current;
    const job = { key, text, body };
    if (!el || typeof IntersectionObserver === "undefined") {
      autoQueue.push(job);
      return () => autoQueue.drop(key);
    }
    const io = new IntersectionObserver((rows) => {
      if (rows.some((r) => r.isIntersecting)) {
        autoQueue.push(job);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      autoQueue.drop(key);
    };
  }, [auto, key, text, body, bubbleRef]);

  const vars = nameVars(view.source || offer.lang, locale);
  const known = Boolean(offer.lang || view.source);
  return {
    enabled,
    key,
    view,
    offer,
    menu,
    act,
    start,
    toggle,
    vars,
    known,
    active: view.mode === "translated",
    canAct: view.mode !== "loading" && view.mode !== "limited",
  };
}

/* ---------------- pieces ---------------- */

function SourceMark({ source, subtle = false, title }) {
  const code = markerCode(source);
  return (
    <span role="img" className={`sl10n-mark mtr-mark${subtle ? " is-subtle" : ""}`} title={title} aria-label={title} data-testid="mtr-marker" data-lang={code || "?"}>
      <Translate size={11} weight="bold" aria-hidden="true" />
      {code ? <span>{code}</span> : null}
    </span>
  );
}

function Sep() {
  return <span className="mtr-sep" aria-hidden="true">·</span>;
}

/** The translated text, or the original with the status line under it. */
export function TranslatedMessageBody({ tr, fallback, highlight = "", emojiServerId = null, trailing = null }) {
  const { t } = useLocale();
  const view = tr?.view;
  if (!view || view.mode === "idle") return fallback;
  const v = tr.vars;
  const fromLine = v.from ? t("mtr.translatedFrom", v) : t("mtr.translated");

  if (view.mode === "translated") {
    return (
      <div className="mtr-msg" data-testid="mtr-body" data-mode="translated">
        <MessageContent text={view.text} highlight={highlight} trailing={trailing} emojiServerId={emojiServerId} />
        <div className="sl10n-msg-foot mtr-foot">
          <SourceMark source={view.source} title={fromLine} />
          <span className="mtr-note">{fromLine}</span>
          <Sep />
          <button type="button" className="sl10n-toggle mtr-link" data-testid="mtr-toggle" aria-pressed="false" onClick={(e) => { e.stopPropagation(); tr.toggle(); }}>
            {t("mtr.showOriginal")}
          </button>
        </div>
        {view.truncated ? <div className="mtr-trunc">{t("mtr.truncated")}</div> : null}
      </div>
    );
  }

  if (view.mode === "original") {
    return (
      <div className="mtr-msg" data-testid="mtr-body" data-mode="original">
        {fallback}
        <div className="sl10n-msg-foot mtr-foot">
          <SourceMark source={view.source} subtle title={fromLine} />
          {v.from ? <span className="mtr-note">{t("mtr.originalIn", v)}</span> : null}
          {v.from ? <Sep /> : null}
          <button type="button" className="sl10n-toggle mtr-link" data-testid="mtr-toggle" aria-pressed="true" onClick={(e) => { e.stopPropagation(); tr.toggle(); }}>
            {t("mtr.showTranslation")}
          </button>
        </div>
      </div>
    );
  }

  if (view.mode === "same") {
    return (
      <div className="mtr-msg" data-testid="mtr-body" data-mode="same">
        {fallback}
        <div className="sl10n-msg-foot mtr-foot" role="status">
          <span className="mtr-note">{t("mtr.same")}</span>
        </div>
      </div>
    );
  }

  if (view.mode === "loading") {
    return (
      <div className="mtr-msg is-loading" data-testid="mtr-body" data-mode="loading" aria-busy="true">
        <div className="mtr-dim">{fallback}</div>
        <div className="sl10n-msg-foot mtr-foot" role="status">
          <Loader2 size={12} className="mtr-spin" aria-hidden="true" />
          <span className="mtr-note">{v.to ? t("mtr.loading", v) : t("mtr.loadingShort")}</span>
        </div>
      </div>
    );
  }

  if (view.mode === "limited") {
    return (
      <div className="mtr-msg" data-testid="mtr-body" data-mode="limited">
        {fallback}
        <div className="sl10n-msg-foot mtr-foot is-warn" role="status">
          <AlertCircle size={12} aria-hidden="true" />
          <span className="mtr-note">{t("mtr.limited", { n: view.seconds })}</span>
        </div>
      </div>
    );
  }

  if (view.mode === "stale") {
    return (
      <div className="mtr-msg" data-testid="mtr-body" data-mode="stale">
        {fallback}
        <div className="sl10n-msg-foot mtr-foot">
          <SourceMark source={tr.view.source} subtle title={t("mtr.stale")} />
          <span className="mtr-note">{t("mtr.stale")}</span>
          <Sep />
          <button type="button" className="sl10n-toggle mtr-link" data-testid="mtr-retranslate" onClick={(e) => { e.stopPropagation(); tr.start(); }}>
            {t("mtr.retranslate")}
          </button>
        </div>
      </div>
    );
  }

  // error
  const code = view.code;
  const message =
    code === "TRANSLATE_OFF" ? t("mtr.off")
      : code === "TRANSLATE_BUDGET" ? t("mtr.budget")
        : code === "NOT_TRANSLATABLE" ? t("mtr.notTranslatable")
          : t("mtr.failed");
  const retry = code !== "TRANSLATE_OFF" && code !== "NOT_TRANSLATABLE" && code !== "TRANSLATE_BUDGET";
  return (
    <div className="mtr-msg" data-testid="mtr-body" data-mode="error">
      {fallback}
      <div className="sl10n-msg-foot mtr-foot is-warn" role="status">
        <AlertCircle size={12} aria-hidden="true" />
        <span className="mtr-note">{message}</span>
        {retry ? <Sep /> : null}
        {retry ? (
          <button type="button" className="sl10n-toggle mtr-link" data-testid="mtr-retry" onClick={(e) => { e.stopPropagation(); tr.start(); }}>
            {t("mtr.retry")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Hover toolbar button (desktop): "Çevir", tooltip "Türkçeye çevir / İngilizce yazılmış". */
export function TranslateToolbarButton({ tr, className = "hover-bar-btn" }) {
  const { t } = useLocale();
  const [tip, setTip] = useState(false);
  if (!tr?.enabled) return null;
  const mode = tr.view.mode;
  const toggling = mode === "translated" || mode === "original";
  if (mode === "same" || (!tr.offer.show && !toggling)) return null;
  const title = toggling
    ? (mode === "translated" ? t("mtr.showOriginal") : t("mtr.showTranslation"))
    : t("mtr.tipTitle", tr.vars);
  const sub = toggling ? "" : tr.vars.from ? t("mtr.tipFrom", tr.vars) : t("mtr.tipUnknown");
  return (
    <button
      type="button"
      className={`${className} mtr-tool${mode === "translated" ? " active is-on" : ""}`}
      aria-label={sub ? `${title}. ${sub}` : title}
      aria-pressed={toggling ? mode === "translated" : undefined}
      disabled={!tr.canAct}
      data-testid="mtr-tool"
      onMouseEnter={() => setTip(true)}
      onMouseLeave={() => setTip(false)}
      onFocus={() => setTip(true)}
      onBlur={() => setTip(false)}
      onClick={(ev) => {
        ev.stopPropagation();
        setTip(false);
        tr.act();
      }}
    >
      <Translate size={16} />
      {tip ? (
        <span className="mtr-tip" role="tooltip">
          <b>{title}</b>
          {sub ? <span>{sub}</span> : null}
        </span>
      ) : null}
    </button>
  );
}

/** Label + "Almanca → Türkçe" for the right-click / long-press menus. */
export function translateMenuLabels(tr, t) {
  const mode = tr?.view?.mode;
  if (mode === "translated") return { label: t("mtr.showOriginal"), sub: "" };
  if (mode === "original") return { label: t("mtr.showTranslation"), sub: "" };
  if (mode === "stale") return { label: t("mtr.retranslate"), sub: "" };
  const sub = tr?.vars?.from ? t("mtr.menuSub", tr.vars) : t("mtr.menuSubAuto", tr?.vars || {});
  return { label: t("mtr.action"), sub };
}

/** Whether the menus should list the item. */
export function showInMenu(tr) {
  if (!tr?.enabled) return false;
  const mode = tr.view.mode;
  return tr.menu && mode !== "loading" && mode !== "limited" && mode !== "same";
}
