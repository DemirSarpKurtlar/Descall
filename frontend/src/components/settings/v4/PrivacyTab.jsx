/**
 * Ayarlar › Gizlilik (Settings v4, owner pick draft B "Canlı önizleme").
 * Left: the settings, with jump pills (desktop). Right (top on phones): "Başkaları ne görüyor",
 * a live preview for a friend / a server member / anyone else, computed by previewFor() in
 * backend/lib/privacyRules.mjs, the same rules the server applies.
 *
 * Data:
 *   activity (hooks/useActivity.js)  audience, kinds, "never share" list, Descall time,
 *                                    the device's live activity (POST /api/activity/settings)
 *   /api/read-receipts               "Görüldü bilgisi"
 *   /api/privacy                     "Yazıyor göstergesi", "Hata raporlarını gönder"
 *   site/analyticsGate               "Ürün analitiğini paylaş" (per device consent)
 *   /api/me/data-export              "Verilerimi indir" (PrivacyTabExport)
 *   /api/friends/blocked             "Engellenen kullanıcılar" (managed in Güvenlik)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authedRequest } from "../../../api/authedHttp";
import { getBlockedUsers } from "../../../api/friends";
import { readReceiptsSetting, storeReceiptsSetting } from "../../../lib/readReceipts";
import { errorReportsEnabled, storePrivacyPrefs, typingIndicatorEnabled } from "../../../lib/privacyPrefs";
import { analyticsBlockedByAge, getCookieConsent, isAnalyticsAllowed, setCookieConsent } from "../../../site/analyticsGate";
import { audienceOf, periodStarts, previewFor, privacyValue, usageTotals } from "../../../../backend/lib/privacyRules.mjs";
import { SECTIONS, activeSection, blockedSummary } from "../../../lib/privacyTab";
import { formatList } from "../../../i18n/format.js";
import { useLocale } from "../../../context/LocaleContext";
import LegalContentModal from "../../legal/LazyLegalContentModal";
import { Avatar } from "../../ui/Avatar";
import {
  Activity,
  BarChart3,
  Bug,
  Check,
  ChevronRight,
  CircleSlash,
  Clock,
  Database,
  FileText,
  Gamepad2,
  Globe,
  LayoutGrid,
  MessageSquare,
  Monitor,
  Scale,
  Shield,
} from "../../ui/Icon.jsx";
import { S4gRow, S4gSectionLabel, S4gSeg, S4gSwitch } from "./PrivacyTabParts";
import PrivacyTabPreview from "./PrivacyTabPreview";
import PrivacyTabExport from "./PrivacyTabExport";
import PrivacyTabInterests from "./PrivacyTabInterests";
import PrivacyTabApps from "./PrivacyTabApps";
import { StorySettingsCard, StoryWhoSees, useStorySettings } from "../../stories/StorySettings.jsx";
import BirthdaySettingsCard from "../../birthdays/BirthdaySettings.jsx";
import "../../../styles/settings-v4-privacy.css";

const PILL_ICON = { activity: Activity, messages: MessageSquare, analytics: BarChart3, data: Database, legal: Scale };
const SECTION_KEY = { activity: "s4g.sec.activity", messages: "s4g.sec.messages", analytics: "s4g.sec.analytics", data: "s4g.sec.data", legal: "s4g.sec.legal" };
const PILL_KEY = { activity: "s4g.pill.activity", messages: "s4g.pill.messages", analytics: "s4g.pill.analytics", data: "s4g.pill.data", legal: "s4g.pill.legal" };

/** The scrolling ancestor of the tab (the settings detail pane). */
function scrollerOf(el) {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

/**
 * Güvenlik › Engellenen kullanıcılar: switch tabs, then bring the list into view. The anchor
 * (`#blocked-users`) belongs to the Güvenlik tab; if it is missing the tab just opens.
 */
export function openBlockedUsers(openTab, { tries = 20, every = 50 } = {}) {
  openTab?.("security");
  let n = 0;
  const step = () => {
    const el = typeof document !== "undefined" ? document.getElementById("blocked-users") : null;
    if (el) {
      try {
        el.scrollIntoView({ block: "start", behavior: "smooth" });
      } catch {
        el.scrollIntoView?.();
      }
      return;
    }
    n += 1;
    if (n < tries) setTimeout(step, every);
  };
  setTimeout(step, every);
}

function useSaveState() {
  const [err, setErr] = useState({});
  const fail = useCallback((key, code) => setErr((e) => ({ ...e, [key]: code || "failed" })), []);
  const clear = useCallback((key) => setErr((e) => {
    if (!e[key]) return e;
    const next = { ...e };
    delete next[key];
    return next;
  }), []);
  return [err, fail, clear];
}

export default function PrivacyTab({ me, myStatus = "online", activity = {}, avatarUrl, isAdmin = false, openTab, isMobile = false }) {
  const { t, locale } = useLocale();
  const rootRef = useRef(null);
  const [err, fail, clear] = useSaveState();
  // Hikâyeler (draft B): its own card + "Başkaları ne görüyor" rows; nothing before the backend is ready.
  const story = useStorySettings();
  const errText = (key) => (err[key] === "not_ready" ? t("s4g.err.notReady") : err[key] ? t("s4g.err.save") : "");

  // ─── Product analytics (per device consent) ──────────────────────────────
  const [choice, setChoice] = useState(() => getCookieConsent()?.choice || "");
  const under16 = analyticsBlockedByAge();
  const applyConsent = (next) => {
    setCookieConsent(next);
    setChoice(next);
    import("../../../site/analytics")
      .then((m) => {
        if (isAnalyticsAllowed()) m.initAnalytics();
        else m.shutdownAnalytics();
      })
      .catch(() => {});
  };

  // ─── Görüldü bilgisi ─────────────────────────────────────────────────────
  const [receipts, setReceipts] = useState(readReceiptsSetting);
  useEffect(() => {
    let alive = true;
    authedRequest("/api/read-receipts")
      .then((r) => {
        if (!alive || typeof r?.enabled !== "boolean") return;
        setReceipts(r.enabled);
        storeReceiptsSetting(r.enabled);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const changeReceipts = async (next) => {
    setReceipts(next);
    clear("seen");
    storeReceiptsSetting(next);
    try {
      await authedRequest("/api/read-receipts", { method: "PUT", body: { enabled: next } });
    } catch (e) {
      setReceipts(!next);
      storeReceiptsSetting(!next);
      fail("seen", e?.status === 503 ? "not_ready" : "failed");
    }
  };

  // ─── Yazıyor göstergesi + Hata raporları (/api/privacy) ─────────────────
  const [prefs, setPrefs] = useState(() => ({ typingIndicator: typingIndicatorEnabled(), errorReports: errorReportsEnabled(), ready: null }));
  useEffect(() => {
    let alive = true;
    authedRequest("/api/privacy")
      .then((r) => {
        if (!alive || !r) return;
        setPrefs({ typingIndicator: r.typingIndicator !== false, errorReports: r.errorReports !== false, ready: r.ready !== false });
        if (r.ready !== false) storePrivacyPrefs(r);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const changePref = async (key, next) => {
    const before = prefs[key];
    setPrefs((p) => ({ ...p, [key]: next }));
    storePrivacyPrefs({ [key]: next });
    clear(key);
    try {
      const r = await authedRequest("/api/privacy", { method: "PUT", body: { [key]: next } });
      if (r && typeof r[key] === "boolean") setPrefs((p) => ({ ...p, [key]: r[key] }));
    } catch (e) {
      setPrefs((p) => ({ ...p, [key]: before, ...(e?.status === 503 ? { ready: false } : {}) }));
      storePrivacyPrefs({ [key]: before });
      fail(key, e?.status === 503 ? "not_ready" : "failed");
    }
  };

  // ─── Activity settings (useActivity) ─────────────────────────────────────
  const settings = activity?.settings || {};
  const ready = activity?.settingsReady || null;
  const scanner = Boolean(activity?.isElectron);
  const audience = audienceOf(settings.privacy);
  const saveActivity = async (key, patch) => {
    clear(key);
    const out = await activity?.updateSettings?.(patch);
    if (out && out.ok === false) fail(key, out.error === "not_ready" ? "not_ready" : "failed");
  };

  // ─── Preview ─────────────────────────────────────────────────────────────
  const [viewer, setViewer] = useState("friend");
  const history = activity?.history;
  const usage = useMemo(() => usageTotals(history || [], periodStarts(new Date())), [history]);
  const raw = activity?.manualOverride ? activity?.currentActivity : activity?.detectedActivity || activity?.currentActivity || null;
  const startedAt = raw && activity?.currentActivity && activity.currentActivity.appName === raw.appName ? activity.currentActivity.startedAt : null;
  const preview = useMemo(() => {
    const p = previewFor({
      viewer,
      settings,
      readReceipts: receipts,
      typingIndicator: prefs.typingIndicator,
      activity: raw,
      invisible: myStatus === "invisible",
      usage,
      scanner,
    });
    return { ...p, rawActivity: raw };
  }, [viewer, settings, receipts, prefs.typingIndicator, raw, myStatus, usage, scanner]);

  // ─── Blocked users (shortcut to Güvenlik) ────────────────────────────────
  const [blocked, setBlocked] = useState(null);
  useEffect(() => {
    let alive = true;
    getBlockedUsers()
      .then((r) => { if (alive) setBlocked(Array.isArray(r?.blocked) ? r.blocked : []); })
      .catch(() => { if (alive) setBlocked(null); });
    return () => { alive = false; };
  }, []);
  const blockedLine = useMemo(() => {
    if (!blocked) return "";
    const s = blockedSummary(blocked);
    if (!s.total) return t("s4g.blocked.none");
    const names = formatList(s.shown, locale);
    return s.more ? t("s4g.blocked.more", { names, n: s.more }) : names;
  }, [blocked, t, locale]);

  // ─── Legal ───────────────────────────────────────────────────────────────
  const [legal, setLegal] = useState(null);

  // ─── Jump pills (desktop) ────────────────────────────────────────────────
  const [section, setSection] = useState("activity");
  const jump = (id) => {
    const el = rootRef.current?.querySelector(`[data-s4g-sec="${id}"]`);
    if (!el) return;
    setSection(id);
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  };
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const scroller = scrollerOf(root);
      if (!scroller) return;
      const box = scroller.getBoundingClientRect();
      const tops = [...root.querySelectorAll("[data-s4g-sec]")].map((n) => ({
        id: n.getAttribute("data-s4g-sec"),
        top: n.getBoundingClientRect().top - box.top,
      }));
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const id = activeSection(tops, { offset: Math.min(160, box.height * 0.3), atEnd });
      if (id) setSection(id);
    };
    const onScroll = (e) => {
      if (!(e.target instanceof Element) || !e.target.contains(root)) return;
      if (!frame) frame = requestAnimationFrame(update);
    };
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const analyticsState = choice === "accepted" ? t("Accepted") : choice === "rejected" ? t("Rejected") : t("Not chosen yet");
  const serversNotReady = ready?.audienceServers === false;
  const appsNotReady = ready?.hiddenApps === false;
  const prefsNotReady = prefs.ready === false;

  return (
    <div className={`s4g${isMobile ? " is-phone" : ""}`} ref={rootRef} data-testid="s4g-privacy">
      <div className="s4g-hdr">
        <p className="s4g-lead">{t("s4g.lead")}</p>
        <nav className="s4g-anchors" aria-label={t("s4g.pill.label")}>
          {SECTIONS.map((id) => {
            const Icon = PILL_ICON[id];
            return (
              <button
                key={id}
                type="button"
                className={section === id ? "is-on" : ""}
                aria-current={section === id ? "true" : undefined}
                onClick={() => jump(id)}
              >
                <Icon size={14} aria-hidden="true" />
                {t(PILL_KEY[id])}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="s4g-two">
        <div className="s4g-lc">
          {/* ── Hikâyeler ── */}
          <StorySettingsCard story={story} phone={isMobile} />

          {/* ── Doğum günü (lib/birthdays) ── */}
          <BirthdaySettingsCard />

          {/* ── Aktivite durumu ── */}
          <section className="s4g-blk s4g-o-activity" data-s4g-sec="activity" aria-labelledby="s4g-h-activity">
            <S4gSectionLabel id="s4g-h-activity">{t(SECTION_KEY.activity)}</S4gSectionLabel>
            <div className="s4g-card">
              <div className="s4g-row s4g-aud" data-testid="s4g-audience">
                <div className="s4g-rl">
                  <b id="s4g-aud-title">{t("s4g.aud.title")}</b>
                  <small>{errText("audience") || (serversNotReady ? t("s4g.aud.serversLater") : t("s4g.aud.desc"))}</small>
                </div>
                <S4gSeg
                  label={t("s4g.aud.title")}
                  value={audience}
                  onChange={(a) => saveActivity("audience", { privacy: privacyValue(a) })}
                  options={[
                    { value: "friends", label: t("s4g.aud.friends"), title: t("s4g.aud.friendsDesc") },
                    { value: "servers", label: t("s4g.aud.servers"), title: t("s4g.aud.serversDesc"), disabled: serversNotReady },
                    { value: "nobody", label: t("s4g.aud.nobody"), title: t("s4g.aud.nobodyDesc") },
                  ]}
                />
              </div>
              {scanner ? (
                <>
                  <S4gRow icon={Gamepad2} title={t("Game activity")} desc={errText("game") || t("s4g.game.desc")} testId="s4g-game">
                    <S4gSwitch on={settings.show_game_activity !== false} onChange={(v) => saveActivity("game", { show_game_activity: v })} label={t("Game activity")} />
                  </S4gRow>
                  <S4gRow icon={LayoutGrid} title={t("App activity")} desc={errText("app") || t("s4g.app.desc")} testId="s4g-app">
                    <S4gSwitch on={settings.show_app_activity !== false} onChange={(v) => saveActivity("app", { show_app_activity: v })} label={t("App activity")} />
                  </S4gRow>
                  <S4gRow icon={Globe} title={t("Browser activity")} desc={errText("browser") || t("s4g.browser.desc")} testId="s4g-browser">
                    <S4gSwitch on={settings.show_browser === true} onChange={(v) => saveActivity("browser", { show_browser: v })} label={t("Browser activity")} />
                  </S4gRow>
                </>
              ) : null}
              <S4gRow icon={Clock} title={t("Descall usage time")} desc={errText("usage") || t("s4g.usage.desc")} testId="s4g-usage">
                <S4gSwitch on={settings.show_descall_time !== false} onChange={(v) => saveActivity("usage", { show_descall_time: v })} label={t("Descall usage time")} />
              </S4gRow>
              {scanner ? (
                <PrivacyTabApps
                  hiddenApps={settings.hidden_apps || []}
                  runningApps={activity?.runningApps || []}
                  history={history || []}
                  disabled={appsNotReady}
                  notReady={appsNotReady}
                  onChange={(list) => saveActivity("apps", { hidden_apps: list })}
                />
              ) : (
                <S4gRow icon={Monitor} desc={t("Install the Descall desktop app to share game and app activity automatically.")} className="is-note" testId="s4g-desktop-note" />
              )}
              {err.apps ? <p className="s4g-msg is-err s4g-in-card" role="alert">{errText("apps")}</p> : null}
            </div>
          </section>

          {/* ── Mesajlar ── */}
          <section className="s4g-blk s4g-o-messages" data-s4g-sec="messages" aria-labelledby="s4g-h-messages">
            <S4gSectionLabel id="s4g-h-messages">{t(SECTION_KEY.messages)}</S4gSectionLabel>
            <div className="s4g-card">
              <S4gRow icon={Check} title={t("msg4.seen.setting")} desc={errText("seen") || t("msg4.seen.settingDesc")} testId="read-receipts-row">
                <S4gSwitch on={receipts} onChange={changeReceipts} label={t("msg4.seen.setting")} />
              </S4gRow>
              <S4gRow
                icon={MessageSquare}
                title={t("s4g.typing.title")}
                desc={errText("typingIndicator") || (prefsNotReady ? t("s4g.err.notReady") : t("s4g.typing.desc"))}
                testId="s4g-typing"
              >
                <S4gSwitch on={prefs.typingIndicator} disabled={prefsNotReady} onChange={(v) => changePref("typingIndicator", v)} label={t("s4g.typing.title")} />
              </S4gRow>
            </div>
          </section>

          {/* ── Ürün analitiği ── */}
          <section className="s4g-blk s4g-o-analytics" data-s4g-sec="analytics" aria-labelledby="s4g-h-analytics">
            <S4gSectionLabel id="s4g-h-analytics">{t(SECTION_KEY.analytics)}</S4gSectionLabel>
            <div className="s4g-card">
              <S4gRow
                icon={BarChart3}
                title={t("Share product analytics")}
                testId="s4g-analytics"
                desc={
                  under16 ? (
                    t("Analytics are off because this account is under 16.")
                  ) : (
                    <>
                      <span className={`s4g-st${choice === "accepted" ? " is-ok" : ""}`}>
                        {choice === "accepted" ? <Check size={12} aria-hidden="true" /> : null}
                        {analyticsState}
                      </span>
                      {" · "}
                      {t("Analytics stay off until you accept. You can change this anytime.")}
                    </>
                  )
                }
              >
                {under16 ? null : (
                  <S4gSwitch on={choice === "accepted"} onChange={(on) => applyConsent(on ? "accepted" : "rejected")} label={t("Share product analytics")} />
                )}
              </S4gRow>
              <S4gRow
                icon={Bug}
                title={t("s4g.errors.title")}
                desc={errText("errorReports") || (prefsNotReady ? t("s4g.err.notReady") : t("s4g.errors.desc"))}
                testId="s4g-errors"
              >
                <S4gSwitch on={prefs.errorReports} disabled={prefsNotReady} onChange={(v) => changePref("errorReports", v)} label={t("s4g.errors.title")} />
              </S4gRow>
            </div>
          </section>

          {/* ── Verilerin ── */}
          <section className="s4g-blk s4g-o-data" data-s4g-sec="data" aria-labelledby="s4g-h-data">
            <S4gSectionLabel id="s4g-h-data">{t(SECTION_KEY.data)}</S4gSectionLabel>
            <PrivacyTabInterests />
            <PrivacyTabExport username={me?.username} />
          </section>

          {/* ── Yasal ── */}
          <section className="s4g-blk s4g-o-legal" data-s4g-sec="legal" aria-labelledby="s4g-h-legal">
            <S4gSectionLabel id="s4g-h-legal">{t(SECTION_KEY.legal)}</S4gSectionLabel>
            <div className="s4g-legal">
              <button type="button" className="s4g-card s4g-lg" onClick={() => setLegal("privacy")} data-testid="s4g-legal-privacy">
                <span className="s4g-ri" aria-hidden="true"><Shield size={16} /></span>
                <span className="s4g-lt">
                  <b>{t("Privacy Policy")}</b>
                  <small>{t("s4g.legal.privacyDesc")}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button type="button" className="s4g-card s4g-lg" onClick={() => setLegal("terms")} data-testid="s4g-legal-terms">
                <span className="s4g-ri" aria-hidden="true"><FileText size={16} /></span>
                <span className="s4g-lt">
                  <b>{t("s4g.legal.terms")}</b>
                  <small>{t("s4g.legal.termsDesc")}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>

        <aside className="s4g-rc" aria-label={t("s4g.pv.title")}>
          <div className="s4g-o-preview">
            <PrivacyTabPreview
              me={me}
              avatarUrl={avatarUrl}
              isAdmin={isAdmin}
              status={myStatus}
              preview={preview}
              viewer={viewer}
              onViewer={setViewer}
              startedAt={startedAt}
            />
          </div>
          <StoryWhoSees story={story} me={me} />
          <section className="s4g-card s4g-blk2 s4g-o-blocked" aria-labelledby="s4g-bl-title" data-testid="s4g-blocked">
            <div className="s4g-row">
              <span className="s4g-ri" aria-hidden="true"><CircleSlash size={16} /></span>
              <div className="s4g-rl">
                <b id="s4g-bl-title">{t("Blocked users")}</b>
                <small>{t("s4g.blocked.desc")}</small>
              </div>
              <div className="s4g-ctl">
                <button type="button" className="s4g-btn is-ghost is-sm" onClick={() => openBlockedUsers(openTab)} data-testid="s4g-blocked-manage">
                  {t("s4g.blocked.manage")}
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
            {blocked ? (
              <div className="s4g-bl-line">
                {blocked.length ? (
                  <span className="s4g-stack3" aria-hidden="true">
                    {blocked.slice(0, 3).map((u) => (
                      <Avatar key={u.id} name={u.displayName || u.username} size={26} user={u} frame={false} />
                    ))}
                  </span>
                ) : null}
                <span>{blockedLine}</span>
              </div>
            ) : null}
          </section>
        </aside>
      </div>

      <LegalContentModal open={Boolean(legal)} type={legal || "privacy"} onClose={() => setLegal(null)} />
    </div>
  );
}
