import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle, ChevronRight, RefreshCw } from "../ui/Icon.jsx";
import { adminFetch } from "../../api/adminHttp";
import { isRetryableAdminError } from "../../api/adminHttpRetry";
import { Avatar } from "../ui/Avatar";
import { useLocale } from "../../context/LocaleContext";
import { APP_TIMEZONE, formatAppDateTime, formatTimeAgo } from "../../lib/datetime";
import { formatNumber, formatTime } from "../../i18n/format.js";
import { composeOverviewFromLegacy, mergeOverviewWithDb, overviewHasPeople, isOnlineNow } from "../../lib/adminOverviewFallback";
import { SkeletonLine } from "../ui/Skeleton";
import AdminErrorCard from "./AdminErrorCard.jsx";
import { QueueSlaCard } from "./QueueSla.jsx";
import { PRIORITIES } from "./feedback3/fbModel.js";
import {
  auditTargetLabel,
  auditVerb,
  buildTodo,
  pendingCount,
  presenceSegments,
  signedDelta,
  signupTrend,
} from "./adminOverviewModel.js";
import "../../styles/admin-overview.css";
import { uptimeLabel } from "./system/systemModel.js";
import AdminFunCorner from "./fun/AdminFunCorner.jsx";
import { readOverviewCache, writeOverviewCache } from "./adminOverviewCache.js";
import { FUN_TAB_KEY } from "./fun/funModel.js";

/**
 * Yönetici Paneli › Genel Bakış (3.1, onaylı taslak 30 Eki 2026): the six KPI
 * boxes, recently active, newly joined, a to-do list and recent admin actions.
 * Data: GET /api/admin/overview (+ member-pulse); legacy fallback and the
 * localStorage cache keep the last numbers on screen when the API is slow.
 */

function presenceLabel(status, t) {
  const s = String(status || "online");
  if (s === "idle") return t("Idle");
  if (s === "dnd") return t("Do Not Disturb");
  if (s === "invisible") return t("Invisible");
  if (s === "offline") return t("Offline");
  return t("Online Now");
}

function sourceLabel(key, t) {
  if (!key) return "";
  const map = {
    google_ads: t("admin.googleAds"),
    google_organic: t("admin.googleOrganic"),
    discord: t("admin.discord"),
    reddit: t("admin.reddit"),
    youtube: t("admin.youtube"),
    instagram: t("admin.instagram"),
    twitter: t("admin.twitter"),
    referral: t("admin.referral"),
    direct: t("admin.direct"),
    other: t("admin.other"),
  };
  return map[key] || key;
}

/** One short line of chips for a new signup: platform, referrer and first page, country, sign-in, invite, answer. */
function originBits(origin, t) {
  if (!origin) return [];
  const bits = [];
  if (origin.platform) {
    const label = t(`adminx.signupSource.platforms.${origin.platform}`);
    bits.push({ key: "pl", text: origin.appGuessed ? `${label} (${t("sgx.origin.guessed")})` : label, tone: origin.app ? "app" : "" });
  }
  if (origin.referrer || origin.landing) {
    const where = [origin.referrer, origin.landing].filter(Boolean).join(" \u2192 ");
    bits.push({ key: "ref", text: where, title: origin.landing ? `${t("sgx.origin.landing")}: ${origin.landing}` : undefined });
  }
  if (origin.term) bits.push({ key: "term", text: `${t("sgx.origin.searchTerm")} ${origin.term}` });
  if (origin.campaign) bits.push({ key: "cmp", text: `${t("sgx.origin.campaign")} ${origin.campaign}` });
  if (origin.invite) bits.push({ key: "inv", text: t(`sgx.origin.invite.${origin.invite}`), tone: "invite" });
  if (origin.method) bits.push({ key: "m", text: t(`sgx.origin.method.${["email", "google", "apple"].includes(origin.method) ? origin.method : "other"}`) });
  if (origin.country) bits.push({ key: "cc", text: origin.country });
  if (origin.heard) bits.push({ key: "h", text: `${t("sgx.origin.heardPrefix")} ${t(`sgx.heard.option.${origin.heard}`)}`, tone: "heard" });
  return bits;
}

function personName(user) {
  return user.displayName || user.username || "\u2014";
}

function clock(value, locale) {
  if (!value) return "";
  return formatTime(value, locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: APP_TIMEZONE });
}

const FUN_SEEN_KEY = "descall:afun-seen";

function readPref(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}


function overviewErrorMessage(err, t, hasData) {
  const msg = String(err?.message || "");
  if (err?.status === 404 || msg === "Not found") return t("admin.overviewLoadError");
  if (isRetryableAdminError(err) || err?.code === "transient") {
    // The transport string says saved numbers are still on screen. Use it
    // only when a previous payload is actually visible.
    return hasData ? (msg || t("admin.overviewGatewayError")) : t("admin.overviewGatewayError");
  }
  return msg || t("admin.overviewLoadError");
}

async function loadLegacyOverview() {
  const [pulse, stats, inbox, system, audit, feedback, sanctions] = await Promise.all([
    adminFetch("/member-pulse?limit=20").catch(() => null),
    adminFetch("/stats").catch(() => null),
    adminFetch("/reports/summary").catch(() => null),
    adminFetch("/system").catch(() => null),
    adminFetch("/audit?limit=8").catch(() => null),
    adminFetch("/feedback/stats").catch(() => null),
    adminFetch("/moderation/active").catch(() => null),
  ]);
  if (!pulse && !stats) return null;
  return composeOverviewFromLegacy({ pulse, stats, inbox, system, audit, feedback, sanctions });
}

const CAN_ALL = () => true;

export default function AdminOverview({ onOpenPerson, onGoto, can = CAN_ALL, refreshKey = 0 }) {
  const { t, locale } = useLocale();
  const cached = useMemo(() => readOverviewCache(), []);
  const [data, setData] = useState(cached?.data || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState(cached?.at || null);
  const dataRef = useRef(cached?.data || null);
  dataRef.current = data;
  const [activeFilter, setActiveFilter] = useState("all");
  // Özet / Eğlence Köşesi (UI preference per device; "Yeni" until the fun tab was opened once).
  const [view, setView] = useState(() => (readPref(FUN_TAB_KEY, "summary") === "fun" ? "fun" : "summary"));
  const [funSeen, setFunSeen] = useState(() => readPref(FUN_SEEN_KEY, "") === "1");
  const pickView = (next) => {
    setView(next);
    writePref(FUN_TAB_KEY, next);
    if (next === "fun" && !funSeen) {
      setFunSeen(true);
      writePref(FUN_SEEN_KEY, "1");
    }
  };

  const load = useCallback(async () => {
    try {
      const [overview, pulse] = await Promise.all([
        adminFetch("/overview").catch((err) => err),
        // Kullanicilar section only: a 403 here is an "access denied" audit entry (polish admin-b-06).
        can("directory") ? adminFetch("/member-pulse?limit=20").catch(() => null) : null,
      ]);
      const overviewOk = Boolean(overview?.live);
      const overviewErr = overviewOk ? null : overview;
      const payload = mergeOverviewWithDb(overviewOk ? overview : null, null, pulse);
      if (payload && (overviewOk || overviewHasPeople(payload) || Number(payload?.product?.signupsToday) || Number(payload?.live?.connected))) {
        setData(payload);
        setUpdatedAt(new Date());
        writeOverviewCache(payload);
        setError("");
        return;
      }
      if (overviewErr && typeof overviewErr === "object" && overviewErr.message) {
        const fallback = await loadLegacyOverview();
        if (fallback) {
          const merged = mergeOverviewWithDb(fallback, null, pulse);
          setData(merged);
          setUpdatedAt(new Date());
          writeOverviewCache(merged);
          setError("");
          return;
        }
        setError(overviewErrorMessage(overviewErr, t, Boolean(dataRef.current)));
        return;
      }
      setError(t("admin.overviewLoadError"));
    } catch (err) {
      setError(overviewErrorMessage(err, t, Boolean(dataRef.current)));
    } finally {
      setLoading(false);
    }
  }, [t, can]);

  useEffect(() => {
    load().catch(() => {});
    const id = setInterval(() => load().catch(() => {}), 20000);
    return () => clearInterval(id);
  }, [load]);

  // Live presence (AdminPanel throttles it to one tick per 10 s).
  const firstTick = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === firstTick.current) return;
    load().catch(() => {});
  }, [refreshKey, load]);

  const health = data?.health || { level: "ok", alerts: [] };
  const healthLevel = ["ok", "watch", "high", "critical"].includes(health.level) ? health.level : "watch";
  const live = data?.live || { connected: 0, visible: 0, invisible: 0, statusCounts: null };
  const product = data?.product || { signupsToday: 0, sparkline: [], newFeedback: 0 };
  const safety = data?.safety || { openReports: 0, bans: 0, timeouts: 0 };
  const system = data?.system || { uptime: { label: "\u2014" }, rssMb: 0 };
  const recentlyActive = data?.recentlyActive || [];
  const newlyJoined = data?.newlyJoined || [];
  const onlineInActive = recentlyActive.filter((row) => isOnlineNow(row)).length;
  const visibleActive = useMemo(
    () => (activeFilter === "online" ? recentlyActive.filter((row) => isOnlineNow(row)) : recentlyActive),
    [activeFilter, recentlyActive]
  );
  const segments = presenceSegments(live.statusCounts);
  const segTotal = segments.reduce((a, [, v]) => a + v, 0);
  const trend = signupTrend(product.sparkline, product.signupsToday);
  const todo = useMemo(() => buildTodo(data), [data]);
  const pending = pendingCount(todo);
  const audit = (data?.recentAudit || []).slice(0, 5);
  const fmt1 = (v) => (v == null ? "" : formatNumber(v, locale, { maximumFractionDigits: 1 }));

  const openPerson = (id) => {
    if (!id || !can("people")) return;
    onOpenPerson?.(id);
    onGoto?.("people");
  };

  const say = (spec) => (Array.isArray(spec) ? t(spec[0], spec[1]) : spec);

  const kpis = [
    {
      id: "online",
      label: t("admin.overviewOnline"),
      value: live.connected || 0,
      go: "directory",
      hue: true,
      sub: (
        <>
          {segTotal > 0 ? (
            <span className="aov-bar" aria-hidden="true">
              {segments.map(([k, v]) => <i key={k} className={`is-${k}`} style={{ flexGrow: v }} />)}
            </span>
          ) : null}
          {t("admin.ovVisibleInvisible", { v: live.visible || 0, i: live.invisible || 0 })}
        </>
      ),
    },
    {
      id: "signups",
      label: t("admin.signupsToday"),
      value: product.signupsToday || 0,
      go: "signupStats",
      sub:
        trend.delta == null ? (
          t("admin.overviewIstanbulDay")
        ) : (
          <>
            <b className={trend.delta > 0 ? "is-up" : trend.delta < 0 ? "is-down" : ""}>{signedDelta(trend.delta)}</b>{" "}
            {t("admin.ovVsYesterday", { d: "" }).trim()} · {t("admin.ovAvg7", { n: fmt1(trend.avg) })}
          </>
        ),
    },
    {
      id: "reports",
      label: t("admin.overviewReports"),
      value: safety.openReports || 0,
      go: "reports",
      sub: safety.openReports ? t("admin.ovTodoReportsSub", { n: safety.uniqueTargets || safety.openReports }) : t("admin.ovNoPending"),
    },
    {
      id: "feedback",
      label: t("admin.overviewFeedback"),
      value: product.newFeedback || 0,
      go: "feedback",
      sub: product.feedbackInProgress ? t("admin.ovFeedbackSub", { n: product.feedbackInProgress }) : t("admin.ovFeedbackSubNone"),
    },
    {
      id: "bans",
      label: t("admin.overviewSanctions"),
      value: safety.bans || 0,
      go: "moderation",
      sub: t("admin.overviewTimeouts", { count: safety.timeouts || 0 }),
    },
    {
      id: "uptime",
      label: t("admin.overviewUptime"),
      // Localized like Sistem ("6 g 14 sa"), not the server's English "6d 14h" (polish admin-b-14).
      value: Number.isFinite(Number(system.uptime?.seconds)) && system.uptime?.durable !== false
        ? (() => { const u = uptimeLabel(system.uptime.seconds); return t(u.key, u.vars); })()
        : system.uptime?.label || "\u2014",
      sub: system.rssMb ? t("admin.ovUptimeSub", { mb: system.rssMb }) : "",
    },
  ];

  const roster = (people, kind) =>
    people.length === 0 ? (
      <p className="aov-empty">{kind === "joined" ? t("admin.overviewNoJoined") : t("admin.overviewNoActive")}</p>
    ) : (
      <ol className="aov-rows">
        {people.map((user) => {
          const online = isOnlineNow(user);
          const status = online ? (user.status && user.status !== "offline" ? user.status : "online") : "offline";
          const at = kind === "joined" ? user.createdAt : user.lastSeen;
          const source = kind === "joined" ? sourceLabel(user.source, t) : "";
          return (
            <li key={user.id}>
              <button type="button" className="aov-row" onClick={() => openPerson(user.id)} disabled={!can("people")}>
                <Avatar name={personName(user)} size={30} user={{ avatarUrl: user.avatarUrl, username: user.username }} animate="none" />
                <span className="aov-row-main">
                  <b>
                    {personName(user)}
                    {user.username && user.displayName && user.displayName !== user.username ? <small>@{user.username}</small> : null}
                  </b>
                  {kind === "joined" ? (
                    <>
                      <em className={`aov-src is-${user.source || "unknown"}`}>{source || t("admin.other")}</em>
                      {originBits(user.origin, t).length > 0 ? (
                        <span className="aov-origin">
                          {originBits(user.origin, t).map((bit) => (
                            <i key={bit.key} className={bit.tone ? `is-${bit.tone}` : undefined} title={bit.title}>{bit.text}</i>
                          ))}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <em><span className={`aov-dot is-${status}`} />{presenceLabel(status, t)}</em>
                  )}
                </span>
                <span className="aov-row-when">
                  <b>{at ? formatTimeAgo(at, t, undefined, locale) : t("Never active")}</b>
                  {clock(at, locale)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    );

  const todoSub = (item) => {
    if (item.sub?.focus) {
      const f = item.sub.focus;
      const pr = PRIORITIES[f.priority]?.[0];
      return [f.username, pr ? t(pr) : f.priority, f.excerpt].filter(Boolean).join(" \u00b7 ");
    }
    return say(item.sub);
  };

  return (
    <section className="aov" aria-busy={loading && !data && !error ? true : undefined}>
      <header className="aov-head">
        <div>
          <h1>{t("admin.ovTitle")}</h1>
          {updatedAt ? <p>{t("admin.ovLive", { when: formatAppDateTime(updatedAt.toISOString(), locale) })}</p> : null}
        </div>
        <div className="aov-head-r">
          {data ? (
            <span className={`aov-health is-${healthLevel}`}>
              <span className="aov-health-dot" />
              {t(`admin.overviewHealth.${healthLevel}`)}
            </span>
          ) : null}
          <button type="button" className="aov-btn" onClick={() => { setLoading(true); load(); }} disabled={loading}>
            <RefreshCw size={16} className={loading ? "spin" : ""} />
            {t("common.refresh")}
          </button>
        </div>
      </header>

      <div className="aov-tabs" role="tablist" aria-label={t("afun.tabs.label")}>
        <button type="button" role="tab" aria-selected={view === "summary"} onClick={() => pickView("summary")} data-testid="aov-tab-summary">
          {t("afun.tabs.summary")}
        </button>
        <button type="button" role="tab" aria-selected={view === "fun"} onClick={() => pickView("fun")} data-testid="aov-tab-fun">
          {t("afun.tabs.fun")}
          {!funSeen ? <span className="aov-tab-new">{t("afun.isNew")}</span> : null}
        </button>
      </div>

      {view === "fun" ? <AdminFunCorner /> : null}

      {view === "summary" && error && data ? <p className="admin-stale-note">{error}</p> : null}

      {view !== "summary" ? null : error && !data ? (
        <AdminErrorCard
          title={t("admin.overviewLoadTitle")}
          body={t("admin.overviewLoadBody")}
          onRetry={() => { setLoading(true); load(); }}
          retryLabel={t("common.retry")}
          busy={loading}
        />
      ) : (
      <div className="aov-kpis">
        {data
          ? kpis.map((k) => {
              // A card links only to a section this admin can open (polish admin-b-06).
              const go = k.go && can(k.go) ? k.go : null;
              const Tag = go ? "button" : "div";
              return (
                <Tag
                  key={k.id}
                  {...(go ? { type: "button", onClick: () => onGoto?.(go) } : {})}
                  className={`aov-kpi aov-glass${k.hue ? " is-hue" : ""}`}
                  data-kpi={k.id}
                >
                  <span className="aov-kpi-l">
                    {k.label}
                    {k.go ? <ChevronRight size={14} aria-hidden="true" /> : null}
                  </span>
                  <span className="aov-kpi-v tnum">{k.value}</span>
                  <span className="aov-kpi-s">{k.sub}</span>
                </Tag>
              );
            })
          : [0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="aov-kpi aov-glass">
                <SkeletonLine width="45%" />
                <SkeletonLine width="35%" height={28} />
                <SkeletonLine width="70%" />
              </div>
            ))}
      </div>
      )}

      {view === "summary" && data ? (
        <div className="aov-grid">
          <section className="aov-panel aov-glass aov-active">
            <header className="aov-ph">
              <div>
                <h3>{t("admin.overviewActive")}</h3>
                <p>{t("admin.ovActiveHint")}</p>
              </div>
              <div className="aov-seg" role="tablist" aria-label={t("admin.overviewActive")}>
                <button type="button" role="tab" aria-selected={activeFilter === "all"} className={activeFilter === "all" ? "is-on" : ""} onClick={() => setActiveFilter("all")}>
                  {t("admin.overviewActiveAll")} <b className="tnum">{recentlyActive.length}</b>
                </button>
                <button type="button" role="tab" aria-selected={activeFilter === "online"} className={activeFilter === "online" ? "is-on" : ""} onClick={() => setActiveFilter("online")}>
                  {t("admin.overviewActiveOnline")} <b className="tnum">{onlineInActive}</b>
                </button>
              </div>
            </header>
            {roster(visibleActive, "active")}
            {can("directory") ? (
              <button type="button" className="aov-more" onClick={() => onGoto?.("directory")}>
                {t("admin.ovAllUsers")}<ChevronRight size={13} aria-hidden="true" />
              </button>
            ) : null}
          </section>

          <section className="aov-panel aov-glass aov-joined">
            <header className="aov-ph">
              <div>
                <h3>{t("admin.overviewJoined")}</h3>
                <p>{t("admin.ovJoinedHint")}</p>
              </div>
              <span className="aov-chip tnum">{t("admin.ovToday", { n: product.signupsToday || 0 })}</span>
            </header>
            {roster(newlyJoined, "joined")}
            {can("signupStats") ? (
              <button type="button" className="aov-more" onClick={() => onGoto?.("signupStats")}>
                {t("admin.signupStats")}<ChevronRight size={13} aria-hidden="true" />
              </button>
            ) : null}
          </section>

          <div className="aov-rail">
            <section className="aov-panel aov-glass aov-todo">
              <header className="aov-ph">
                <div>
                  <h3>{t("admin.ovTodo")}</h3>
                  <p>{t("admin.ovTodoHint")}</p>
                </div>
                {pending ? <span className="aov-count tnum">{pending}</span> : null}
              </header>
              <ul className="aov-todo-list">
                {todo.map((item) => {
                  const Glyph = item.level === "ok" ? CheckCircle : item.level === "bad" ? AlertCircle : AlertTriangle;
                  const body = (
                    <>
                      <Glyph size={18} weight="fill" className="aov-todo-ic" aria-hidden="true" />
                      <span className="aov-todo-tx">
                        <b>{say(item.title)}</b>
                        <em>{todoSub(item)}</em>
                      </span>
                      {item.tab && can(item.tab) ? (
                        <span className="aov-todo-go">{t("admin.ovTodoOpen")}<ChevronRight size={13} aria-hidden="true" /></span>
                      ) : null}
                    </>
                  );
                  return (
                    <li key={item.id} className={`is-${item.level}`}>
                      {item.tab && can(item.tab) ? (
                        <button type="button" className="aov-todo-row" onClick={() => onGoto?.(item.tab)}>{body}</button>
                      ) : (
                        <div className="aov-todo-row">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {data?.queues ? <QueueSlaCard data={data.queues} onGoto={onGoto} can={can} onChanged={() => load().catch(() => {})} /> : null}

            <section className="aov-panel aov-glass aov-audit">
              <header className="aov-ph">
                <div>
                  <h3>{t("admin.ovAudit")}</h3>
                  <p>{t("admin.ovAuditHint")}</p>
                </div>
              </header>
              {audit.length ? (
                <ol className="aov-audit-list">
                  {audit.map((e) => {
                    const target = auditTargetLabel(e.target);
                    return (
                      <li key={e.id}>
                        <span className="aov-audit-dot" aria-hidden="true" />
                        <span className="aov-audit-tx">
                          <b>{e.actor || t("adminx.audit.actor")}</b> {auditVerb(e.action, t)}
                          {target ? <> <b>{target}</b></> : null}
                        </span>
                        <span className="aov-audit-at">{e.at ? formatTimeAgo(e.at, t, undefined, locale) : ""}</span>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="aov-empty">{t("admin.overviewNoAudit")}</p>
              )}
              {can("audit") ? (
                <button type="button" className="aov-more" onClick={() => onGoto?.("audit")}>
                  {t("admin.overviewOpenAudit")}<ChevronRight size={13} aria-hidden="true" />
                </button>
              ) : null}
            </section>
          </div>
        </div>
      ) : null}
    </section>
  );
}
