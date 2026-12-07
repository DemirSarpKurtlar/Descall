import { Fragment, useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { Link, useRouter } from "../router.jsx";
import { tx, activeLocale, fmtDate, NATIVE_NAMES } from "../i18n.js";
import { pathFor } from "../routes.mjs";
import { api } from "../api.js";
import { useApi } from "../useApi.js";
import { applyHead } from "../head.js";
import { ArticleRow, CATEGORY_ICON, Crumbs, ErrorNote, Loading, SearchBox } from "../ui.jsx";

/* ---------------- article body (structured blocks from the API, never raw HTML) ---------------- */

function Inline({ nodes }) {
  return (nodes || []).map((n, i) => {
    if (n.t === "b") return <strong key={i}>{n.v}</strong>;
    if (n.t === "code") return <code key={i}>{n.v}</code>;
    if (n.t === "a") {
      const external = /^https?:/.test(n.href);
      return (
        <a key={i} href={n.href} {...(external ? { rel: "noopener noreferrer" } : {})}>
          {n.v}
        </a>
      );
    }
    return <Fragment key={i}>{n.v}</Fragment>;
  });
}

/** The summary is shown as the lead only when the body does not open with a paragraph of its own. */
export function opensWithText(blocks) {
  return Array.isArray(blocks) && blocks[0]?.t === "p";
}

/** `lead`: an opening paragraph is the article's lead (design: the body opens with it). */
export function Blocks({ blocks, lead = false }) {
  return (blocks || []).map((b, i) => {
    switch (b.t) {
      case "h2": return <h2 key={i} id={b.id}><Inline nodes={b.c} /></h2>;
      case "h3": return <h3 key={i} id={b.id}><Inline nodes={b.c} /></h3>;
      case "ul": return <ul key={i} className="sup-ul">{b.items.map((it, j) => <li key={j}><Inline nodes={it} /></li>)}</ul>;
      case "steps":
        return (
          <ol key={i} className="sup-steps">
            {b.items.map((s, j) => (
              <li key={j}>
                <span className="sup-sn" aria-hidden="true">{j + 1}</span>
                <div>
                  {s.title?.length ? <b><Inline nodes={s.title} /></b> : null}
                  {s.text?.length ? <p><Inline nodes={s.text} /></p> : null}
                </div>
              </li>
            ))}
          </ol>
        );
      case "note":
        return (
          <div key={i} className={`sup-call sup-${b.kind === "warn" ? "warn" : "info"}`}>
            <Icon name={b.kind === "warn" ? "Warning" : "Info"} size={20} />
            <p><Inline nodes={b.c} /></p>
          </div>
        );
      case "img":
        return (
          <figure key={i} className="sup-shot">
            <img src={b.src} alt={b.alt || ""} loading="lazy" decoding="async" />
            {b.alt ? <figcaption>{b.alt}</figcaption> : null}
          </figure>
        );
      default: return <p key={i} className={lead && i === 0 ? "sup-lead" : undefined}><Inline nodes={b.c} /></p>;
    }
  });
}

function Toc({ headings }) {
  const [on, setOn] = useState(headings[0]?.id || null);
  useEffect(() => {
    if (!headings.length || typeof IntersectionObserver === "undefined") return undefined;
    const els = headings.map((h) => document.getElementById(h.id)).filter(Boolean);
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setOn(vis[0].target.id);
      },
      { rootMargin: "-10% 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [headings]);
  if (!headings.length) return <div />;
  return (
    <nav className="sup-toc" aria-label={tx("art.onThisPage")}>
      <span className="sup-eyebrow">{tx("art.onThisPage")}</span>
      {headings.map((h) => (
        <a key={h.id} href={`#${h.id}`} className={on === h.id ? "on" : ""} aria-current={on === h.id ? "location" : undefined}>
          {h.text}
        </a>
      ))}
    </nav>
  );
}

function Vote({ slug }) {
  const key = `descall:support:vote:${slug}`;
  const [state, setState] = useState(() => {
    try {
      return sessionStorage.getItem(key) || null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState(null);
  const cast = async (helpful) => {
    setError(null);
    const v = helpful ? "yes" : "no";
    setState(v);
    try {
      await api(`/articles/${encodeURIComponent(slug)}/vote`, { method: "POST", body: { helpful } });
      try {
        sessionStorage.setItem(key, v);
      } catch {
        /* not remembered */
      }
    } catch (err) {
      setState(null);
      setError(err);
    }
  };
  return (
    <div className="sup-vote" aria-live="polite">
      {state ? (
        <p className="sup-vote-done">
          <Icon name="CheckCircle" size={20} />
          <span>{state === "yes" ? tx("art.thanks") : tx("art.thanksNo")}</span>
          {state === "no" ? <Link to={pathFor(activeLocale(), "request")} className="sup-lnk">{tx("art.needButton")}</Link> : null}
        </p>
      ) : (
        <>
          <b id="sup-vote-q">{tx("art.helpful")}</b>
          <div className="sup-vote-b" role="group" aria-labelledby="sup-vote-q">
            <button type="button" className="sup-ghost" onClick={() => cast(true)}>
              <Icon name="ThumbsUp" size={18} />
              {tx("art.yes")}
            </button>
            <button type="button" className="sup-ghost" onClick={() => cast(false)}>
              <Icon name="ThumbsDown" size={18} />
              {tx("art.no")}
            </button>
          </div>
        </>
      )}
      {error ? <p className="sup-err">{tx("art.voteFailed")}</p> : null}
    </div>
  );
}

export function ArticlePage({ slug }) {
  const locale = activeLocale();
  const { route } = useRouter();
  const { data, error, loading, reload } = useApi(`/articles/${encodeURIComponent(slug)}`);
  const a = data?.article || null;
  useEffect(() => {
    if (a) applyHead({ route, locale, title: a.title, description: a.summary || undefined });
  }, [a?.slug, locale]);

  if (loading && !a) return <div className="sup-wrap sup-art"><Loading /></div>;
  if (error?.status === 404 || (data && !a)) {
    return (
      <div className="sup-wrap sup-narrow sup-nf">
        <div className="sup-card sup-empty">
          <Icon name="Books" size={40} />
          <h1>{tx("art.notFound")}</h1>
          <SearchBox size="sm" />
        </div>
      </div>
    );
  }
  if (error) return <div className="sup-wrap sup-art"><ErrorNote error={error} onRetry={reload} /></div>;

  return (
    <div className="sup-wrap sup-art">
      <Crumbs
        items={[
          { to: pathFor(locale, "home"), label: tx("art.home") },
          { to: pathFor(locale, "category", a.category), label: tx(`cat.${a.category}`) },
          { label: a.title },
        ]}
      />
      <div className="sup-art-g">
        <Toc headings={a.headings || []} />
        <article className="sup-card sup-doc" lang={a.locale}>
          <span className="sup-chip sup-chip-brand">
            <Icon name={CATEGORY_ICON[a.category]} size={14} />
            {tx(`cat.${a.category}`)}
          </span>
          <h1>{a.title}</h1>
          <p className="sup-meta">
            <Icon name="Clock" size={16} />
            <span>{tx("count.minutes", { n: a.readMin || 1 })}</span>
            {a.updatedAt ? <span>· {tx("art.updated", { date: fmtDate(a.updatedAt) })}</span> : null}
          </p>
          {a.fallback ? (
            <div className="sup-call sup-info" lang={locale}>
              <Icon name="Globe" size={20} />
              <p>{tx("art.fallback", { lang: NATIVE_NAMES[a.locale] || a.locale })}</p>
            </div>
          ) : null}
          {a.summary && !opensWithText(a.blocks) ? <p className="sup-lead">{a.summary}</p> : null}
          <Blocks blocks={a.blocks} lead />
          <div lang={locale}>
            <Vote slug={a.slug} />
          </div>
          {a.prev || a.next ? (
            <nav className="sup-pn" aria-label={tx("art.toc")} lang={locale}>
              {a.prev ? (
                <Link to={pathFor(locale, "article", a.prev.slug)} className="sup-pn-a">
                  <span className="sup-pn-l"><Icon name="ArrowLeft" size={14} />{tx("art.prev")}</span>
                  <b>{a.prev.title}</b>
                </Link>
              ) : <span />}
              {a.next ? (
                <Link to={pathFor(locale, "article", a.next.slug)} className="sup-pn-a sup-pn-next">
                  <span className="sup-pn-l">{tx("art.next")}<Icon name="ArrowRight" size={14} /></span>
                  <b>{a.next.title}</b>
                </Link>
              ) : null}
            </nav>
          ) : null}
        </article>
        <aside className="sup-side">
          {a.related?.length ? (
            <div className="sup-card sup-rel-list">
              <span className="sup-eyebrow">{tx("art.related")}</span>
              {a.related.map((r) => (
                <Link key={r.slug} to={pathFor(locale, "article", r.slug)}>
                  <Icon name="Books" size={18} />
                  <span>{r.title}</span>
                </Link>
              ))}
            </div>
          ) : null}
          <div className="sup-card sup-side-cta">
            <span className="sup-ict"><Icon name="ChatCircleText" size={24} /></span>
            <b>{tx("art.needTitle")}</b>
            <p className="sup-mut">{tx("art.needText")}</p>
            <Link to={pathFor(locale, "request")} className="sup-btn sup-btn-full">
              <Icon name="PaperPlaneRight" size={16} />
              {tx("art.needButton")}
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function CategoryPage({ id }) {
  const locale = activeLocale();
  const { route } = useRouter();
  const { data, error, loading, reload } = useApi(`/articles?category=${encodeURIComponent(id)}`);
  useEffect(() => {
    applyHead({ route, locale, title: tx(`cat.${id}`), description: tx(`cat.${id}.desc`) });
  }, [id, locale]);
  const items = data?.items || [];
  return (
    <div className="sup-wrap sup-narrow">
      <Crumbs items={[{ to: pathFor(locale, "home"), label: tx("art.home") }, { label: tx(`cat.${id}`) }]} />
      <div className="sup-ttl sup-ttl-cat">
        <span className="sup-ict sup-ict-big"><Icon name={CATEGORY_ICON[id]} size={28} /></span>
        <div>
          <h1>{tx(`cat.${id}`)}</h1>
          <p className="sup-sub sup-sub-l">{tx(`cat.${id}.desc`)}</p>
        </div>
      </div>
      <section className="sup-card sup-list">
        {loading && !data ? <Loading /> : null}
        <ErrorNote error={error} onRetry={reload} />
        {data && !items.length ? <p className="sup-empty-line">{tx("topic.empty")}</p> : null}
        {items.map((a) => <ArticleRow key={a.slug} a={a} />)}
      </section>
      <p className="sup-back">
        <Link to={pathFor(locale, "home")} className="sup-lnk">
          <Icon name="ArrowLeft" size={14} />
          {tx("topic.back")}
        </Link>
      </p>
    </div>
  );
}

function Snippet({ s }) {
  if (!s?.text) return null;
  if (s.start == null || s.end == null || s.end <= s.start) return <span className="sup-snip">{s.text}</span>;
  return (
    <span className="sup-snip">
      {s.text.slice(0, s.start)}
      <mark>{s.text.slice(s.start, s.end)}</mark>
      {s.text.slice(s.end)}
    </span>
  );
}

export function SearchPage() {
  const locale = activeLocale();
  const { query } = useRouter();
  const q = (query.get("q") || "").trim();
  const searching = q.length >= 2;
  const res = useApi(searching ? `/search?q=${encodeURIComponent(q)}` : "/articles", {});
  const items = res.data?.items || [];
  return (
    <div className="sup-wrap sup-narrow">
      <div className="sup-ttl">
        <h1>{searching ? tx("search.title") : tx("home.allArticles")}</h1>
        <SearchBox key={q} initial={q} size="sm" />
      </div>
      {q && !searching ? <p className="sup-mut">{tx("search.short")}</p> : null}
      {searching && res.data ? (
        <p className="sup-mut" role="status">
          {items.length ? tx("search.results", { n: items.length, q }) : tx("search.none", { q })}
        </p>
      ) : null}
      <section className="sup-card sup-list">
        {res.loading && !res.data ? <Loading /> : null}
        <ErrorNote error={res.error} onRetry={res.reload} />
        {searching && res.data && !items.length ? (
          <div className="sup-empty-line">
            <p>{tx("search.noneHint")}</p>
            <Link to={pathFor(locale, "request")} className="sup-btn sup-btn-sm">{tx("home.ctaButton")}</Link>
          </div>
        ) : null}
        {items.map((a) => (
          <Link key={a.slug} to={pathFor(locale, "article", a.slug)} className="sup-li">
            <span className="sup-li-ic"><Icon name={CATEGORY_ICON[a.category] || "Books"} size={18} /></span>
            <span className="sup-li-t">
              <b>{a.title}</b>
              {searching && a.snippet ? <Snippet s={a.snippet} /> : <span>{tx(`cat.${a.category}`)}</span>}
            </span>
            <Icon name="CaretRight" size={16} className="sup-li-go" />
          </Link>
        ))}
      </section>
    </div>
  );
}
