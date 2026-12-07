import Icon from "../Icon.jsx";
import { Link } from "../router.jsx";
import { tx, activeLocale } from "../i18n.js";
import { CATEGORIES, pathFor } from "../routes.mjs";
import { useApi } from "../useApi.js";
import { ArticleRow, CATEGORY_ICON, ErrorNote, Loading, SearchBox } from "../ui.jsx";
import latest from "virtual:support-latest";

/** Quick fixes under the search: the most asked questions, straight to their article. */
export const QUICK_FIXES = [
  { key: "home.quick.mic", slug: "microphone-not-heard" },
  { key: "home.quick.password", slug: "forgot-password" },
  { key: "home.quick.share", slug: "screen-share-no-audio" },
  { key: "home.quick.notif", slug: "notifications-not-arriving" },
  { key: "home.quick.delete", slug: "delete-account" },
];

function StatusCard() {
  const locale = activeLocale();
  const { data, error } = useApi("/status");
  const overall = data?.overall || null;
  const label = error ? tx("home.statusUnknown") : !data ? tx("loading")
    : overall === "ok" ? tx("home.statusOk") : overall === "maint" ? tx("home.statusMaint") : overall ? tx("home.statusIssue") : tx("home.statusUnknown");
  const bars = (data?.services || []).length
    ? data.services.reduce((acc, s) => {
      s.bars.slice(-30).forEach((b, i) => {
        const rank = { none: 0, ok: 1, maint: 2, minor: 3, major: 4 };
        if (!acc[i] || rank[b.state] > rank[acc[i]]) acc[i] = b.state;
      });
      return acc;
    }, [])
    : [];
  return (
    <Link to={pathFor(locale, "status")} className="sup-card sup-stat">
      <span className="sup-stat-h">
        <i className={`sup-dot sup-dot-${overall || "none"}`} aria-hidden="true" />
        <b>{label}</b>
      </span>
      <span className="sup-mut sup-sm">{tx("home.status30")}</span>
      {bars.length ? (
        <span className="sup-mbars" aria-hidden="true">
          {bars.map((s, i) => <i key={i} className={`b-${s}`} />)}
        </span>
      ) : null}
      <span className="sup-lnk">
        {tx("home.statusOpen")}
        <Icon name="ArrowRight" size={14} />
      </span>
    </Link>
  );
}

function LatestCard() {
  const locale = activeLocale();
  if (!latest?.version) return null;
  return (
    <div className="sup-card sup-relc">
      <span className="sup-chip sup-chip-brand">{tx("home.latest")}</span>
      <b className="sup-rel-v">Descall {latest.version}</b>
      <ul lang="tr">
        {latest.items.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
      <Link to={pathFor(locale, "releases")} className="sup-lnk">
        {tx("home.latestOpen")}
        <Icon name="ArrowRight" size={14} />
      </Link>
    </div>
  );
}

export default function Home() {
  const locale = activeLocale();
  const { data, error, loading, reload } = useApi("/home");
  const counts = Object.fromEntries((data?.categories || []).map((c) => [c.id, c.count]));
  return (
    <>
      <section className="sup-hero">
        <span className="sup-eyebrow">
          <Icon name="Lifebuoy" size={16} />
          {tx("home.eyebrow")}
        </span>
        <h1>{tx("home.title")}</h1>
        <p className="sup-sub">{tx("home.sub")}</p>
        <SearchBox />
        <div className="sup-quick">
          <span>{tx("home.quick")}</span>
          {QUICK_FIXES.map((q) => (
            <Link key={q.slug} to={pathFor(locale, "article", q.slug)} className="sup-chip">
              <Icon name="Lightning" size={14} />
              {tx(q.key)}
            </Link>
          ))}
        </div>
      </section>

      <div className="sup-wrap">
        <div className="sup-row-h">
          <h2>{tx("home.cats")}</h2>
        </div>
        <div className="sup-grid4">
          {CATEGORIES.map((c) => (
            <Link key={c} to={pathFor(locale, "category", c)} className="sup-card sup-cat">
              <span className="sup-ict"><Icon name={CATEGORY_ICON[c]} size={24} /></span>
              <b>{tx(`cat.${c}`)}</b>
              <p>{tx(`cat.${c}.desc`)}</p>
              <span className="sup-cat-f">
                {counts[c] != null ? tx("count.articles", { n: counts[c] }) : " "}
                <Icon name="ArrowRight" size={16} />
              </span>
            </Link>
          ))}
          <Link to={pathFor(locale, "search")} className="sup-card sup-cat sup-cat-all">
            <span className="sup-ict"><Icon name="Books" size={24} /></span>
            <b>{tx("home.allArticles")}</b>
            <p>{tx("home.allArticlesDesc")}</p>
            <span className="sup-cat-f">
              {data?.total != null ? tx("count.articles", { n: data.total }) : " "}
              <Icon name="ArrowRight" size={16} />
            </span>
          </Link>
        </div>

        <div className="sup-two">
          <section className="sup-card sup-list" aria-labelledby="sup-pop">
            <div className="sup-row-h">
              <h2 id="sup-pop">{tx("home.popular")}</h2>
              <Link to={pathFor(locale, "search")} className="sup-lnk">
                {tx("home.seeAll")}
                <Icon name="ArrowRight" size={14} />
              </Link>
            </div>
            {loading && !data ? <Loading /> : null}
            <ErrorNote error={error} onRetry={reload} />
            {(data?.popular || []).map((a, i) => <ArticleRow key={a.slug} a={a} n={i + 1} />)}
          </section>
          <div className="sup-stack">
            <StatusCard />
            <LatestCard />
          </div>
        </div>

        <section className="sup-card sup-cta">
          <span className="sup-ict sup-ict-big"><Icon name="ChatCircleText" size={28} /></span>
          <div className="sup-cta-t">
            <b>{tx("home.ctaTitle")}</b>
            <p>{tx("home.ctaText")}</p>
          </div>
          <div className="sup-cta-b">
            <Link to={pathFor(locale, "requests")} className="sup-ghost">{tx("home.ctaMine")}</Link>
            <Link to={pathFor(locale, "request")} className="sup-btn sup-btn-lg">
              <Icon name="PaperPlaneRight" size={18} />
              {tx("home.ctaButton")}
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
