// Small shared pieces of the help center pages.
import { useState } from "react";
import Icon from "./Icon.jsx";
import { Link, useRouter } from "./router.jsx";
import { tx, activeLocale } from "./i18n.js";
import { pathFor } from "./routes.mjs";

export const CATEGORY_ICON = {
  account: "ShieldCheck",
  calls: "Microphone",
  servers: "UsersThree",
  plus: "Crown",
  descoin: "Coins",
  privacy: "LockKey",
  apps: "DeviceMobile",
  other: "ChatCircleText",
};

export function errorText(err) {
  if (!err) return "";
  const code = err.code || "generic";
  const own = tx(`err.${code}`);
  return own === `err.${code}` ? tx("err.generic") : own;
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="sup-call sup-warn" role="alert">
      <Icon name="Warning" size={20} />
      <div>
        <p>{errorText(error)}</p>
        {onRetry ? (
          <button type="button" className="sup-lnk" onClick={onRetry}>
            <Icon name="ArrowClockwise" size={14} />
            <span>{tx("status.retry")}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Loading() {
  return (
    <p className="sup-loading" role="status">
      <Icon name="CircleNotch" size={18} className="sup-spin" />
      <span>{tx("loading")}</span>
    </p>
  );
}

/** The big search field (home hero and the search page). */
export function SearchBox({ initial = "", size = "lg", autoFocus = false }) {
  const { navigate } = useRouter();
  const [q, setQ] = useState(initial);
  const submit = (e) => {
    e.preventDefault();
    const v = q.trim();
    navigate(pathFor(activeLocale(), "search", v || null));
  };
  return (
    <form role="search" className={`sup-search ${size === "sm" ? "sup-search-sm" : ""}`} onSubmit={submit}>
      <Icon name="MagnifyingGlass" size={size === "sm" ? 20 : 24} />
      <label className="sup-vh" htmlFor={`sup-q-${size}`}>{tx("home.searchLabel")}</label>
      <input
        id={`sup-q-${size}`}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={tx("home.searchPh")}
        autoComplete="off"
        enterKeyHint="search"
        maxLength={120}
        autoFocus={autoFocus}
      />
      <button type="submit" className="sup-btn sup-btn-sm">{tx("search.submit")}</button>
    </form>
  );
}

/** One article row in a list. */
export function ArticleRow({ a, n }) {
  return (
    <Link to={pathFor(activeLocale(), "article", a.slug)} className="sup-li">
      {n ? <span className="sup-li-n">{n}</span> : <span className="sup-li-ic"><Icon name={CATEGORY_ICON[a.category] || "Books"} size={18} /></span>}
      <span className="sup-li-t">
        <b>{a.title}</b>
        <span>
          {tx(`cat.${a.category}`)}
          {a.readMin ? ` · ${tx("count.minutes", { n: a.readMin })}` : ""}
        </span>
      </span>
      <Icon name="CaretRight" size={16} className="sup-li-go" />
    </Link>
  );
}

export function Crumbs({ items }) {
  return (
    <nav className="sup-crumbs" aria-label={tx("art.home")}>
      <ol>
        {items.map((it, i) => (
          <li key={i}>
            {i ? <Icon name="CaretRight" size={14} /> : null}
            {it.to ? <Link to={it.to}>{it.label}</Link> : <span className="sup-cur" aria-current="page">{it.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function StatusPill({ status }) {
  const cls = { new: "new", in_progress: "prog", resolved: "done", closed: "done" }[status] || "new";
  return (
    <span className={`sup-st sup-st-${cls}`}>
      <i aria-hidden="true" />
      {tx(`st.${status}`)}
    </span>
  );
}

export function ArticleCard({ a }) {
  return (
    <Link to={pathFor(activeLocale(), "article", a.slug)} className="sup-card sup-acard">
      <span className="sup-chip sup-chip-brand">{tx(`cat.${a.category}`)}</span>
      <b>{a.title}</b>
      {a.summary ? <p>{a.summary}</p> : null}
    </Link>
  );
}
