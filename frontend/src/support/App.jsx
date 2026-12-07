// Help center shell: header (nav, language, theme, sign-in), the page, footer.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import { Link, useRouter } from "./router.jsx";
import { useSession, appSigninUrl } from "./session.jsx";
import { tx, NATIVE_NAMES, activeLocale } from "./i18n.js";
import { LOCALES, NOINDEX, pathFor, switchLocalePath } from "./routes.mjs";
import { applyHead } from "./head.js";
import Home from "./pages/Home.jsx";
import { ArticlePage, CategoryPage, SearchPage } from "./pages/Articles.jsx";
import StatusPage from "./pages/Status.jsx";
import RequestPage from "./pages/Request.jsx";
import { RequestsPage, RequestDetail } from "./pages/Requests.jsx";
import SigninPage from "./pages/Signin.jsx";

const ReleasesPage = lazy(() => import("./pages/Releases.jsx"));

const NAV = [
  { page: "home", key: "nav.home", match: ["home", "category", "article", "search"] },
  { page: "status", key: "nav.status", match: ["status"] },
  { page: "releases", key: "nav.releases", match: ["releases"] },
  { page: "requests", key: "nav.requests", match: ["requests", "request-detail", "request"] },
];

function Mark({ size = 30 }) {
  return <img className="sup-mark" src="/brand/descall-mark.svg" width={size} height={size} alt="" />;
}

function ThemeButton() {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute("data-theme") || "dark");
  const next = theme === "dark" ? "light" : "dark";
  const flip = () => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("descall:support:theme", next);
    } catch {
      /* not saved */
    }
    setTheme(next);
  };
  const label = next === "light" ? tx("theme.toLight") : tx("theme.toDark");
  return (
    <button type="button" className="sup-icb" onClick={flip} aria-label={label} title={label}>
      <Icon name={theme === "dark" ? "Sun" : "Moon"} size={18} />
    </button>
  );
}

function LanguageSelect() {
  const { route, query } = useRouter();
  const locale = activeLocale();
  const go = (e) => {
    // Only a known locale id is used; the path is built by switchLocalePath (query encoded),
    // so nothing read from the page reaches the address as markup or another origin.
    const target = LOCALES.find((l) => l === e.target.value);
    if (!target) return;
    const prefix = window.location.pathname.startsWith("/__support") ? "/__support" : "";
    const path = switchLocalePath(route, target, query.get("q") || "");
    if (!/^\/[^/\\]/.test(path)) return;
    // A full load: the new catalog, <html lang> and the head follow the URL.
    window.location.assign(new URL(`${prefix}${path}`, window.location.origin).href);
  };
  return (
    <label className="sup-lang">
      <Icon name="Globe" size={18} />
      <span className="sup-vh">{tx("lang.label")}</span>
      <select value={locale} onChange={go}>
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {NATIVE_NAMES[l] || l}
          </option>
        ))}
      </select>
      <Icon name="CaretDown" size={14} className="sup-lang-caret" />
    </label>
  );
}

function AccountButton() {
  const { me, signOut } = useSession();
  const locale = activeLocale();
  if (!me) {
    return (
      <a className="sup-btn sup-btn-sm" href={appSigninUrl(locale)}>
        <Icon name="SignIn" size={16} />
        <span>{tx("nav.signIn")}</span>
      </a>
    );
  }
  const name = me.kind === "user" ? me.displayName || me.username || "" : me.email || "";
  return (
    <div className="sup-acct-mini">
      <span className="sup-av" aria-hidden="true">
        {me.kind === "user" && me.avatarUrl ? <img src={me.avatarUrl} alt="" width="32" height="32" /> : <Icon name={me.kind === "user" ? "UsersThree" : "EnvelopeSimple"} size={16} />}
      </span>
      <span className="sup-acct-name">{name}</span>
      <button type="button" className="sup-icb" onClick={signOut} aria-label={tx("nav.signOut")} title={tx("nav.signOut")}>
        <Icon name="SignOut" size={18} />
      </button>
    </div>
  );
}

function Header() {
  const { route } = useRouter();
  const { me, signOut } = useSession();
  const locale = activeLocale();
  const [open, setOpen] = useState(false);
  const panel = useRef(null);
  useEffect(() => setOpen(false), [route.page, route.param]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    panel.current?.querySelector("a,button")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const navLinks = NAV.map((n) => {
    const on = n.match.includes(route.page);
    return (
      <Link key={n.page} to={pathFor(locale, n.page)} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
        {tx(n.key)}
      </Link>
    );
  });
  return (
    <header className="sup-hdr">
      <div className="sup-hdr-in">
        <Link to={pathFor(locale, "home")} className="sup-brand" aria-label={tx("meta.title")}>
          <Mark />
          <span className="sup-bw">Descall</span>
          <span className="sup-bdiv" aria-hidden="true" />
          <span className="sup-bsub">{tx("brand.help")}</span>
        </Link>
        <nav className="sup-nav" aria-label={tx("nav.menu")}>
          {navLinks}
        </nav>
        <div className="sup-hdr-r">
          <LanguageSelect />
          <ThemeButton />
          <AccountButton />
          <button type="button" className="sup-icb sup-menu-btn" aria-expanded={open} aria-controls="sup-menu" onClick={() => setOpen((v) => !v)} aria-label={open ? tx("nav.close") : tx("nav.menu")}>
            <Icon name={open ? "X" : "List"} size={20} />
          </button>
        </div>
      </div>
      {open ? (
        <div id="sup-menu" className="sup-menu sup-card" ref={panel}>
          <nav aria-label={tx("nav.menu")}>{navLinks}</nav>
          <Link to={pathFor(locale, "request")} className="sup-btn sup-btn-full">
            <Icon name="Plus" size={16} />
            <span>{tx("nav.newRequest")}</span>
          </Link>
          {me ? (
            <button type="button" className="sup-ghost sup-btn-full" onClick={signOut}>
              <Icon name="SignOut" size={16} />
              <span>{tx("nav.signOut")}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

function Footer() {
  const locale = activeLocale();
  const legal = locale === "tr" ? { privacy: "https://descall.com/gizlilik", terms: "https://descall.com/kosullar" } : { privacy: "https://descall.com/privacy", terms: "https://descall.com/terms" };
  return (
    <footer className="sup-ft">
      <Mark size={22} />
      <span>{tx("foot.rights", { year: new Date().getFullYear() })}</span>
      <span className="sup-sp" />
      <a href={legal.privacy}>{tx("foot.privacy")}</a>
      <a href={legal.terms}>{tx("foot.terms")}</a>
      <a href="https://descall.com/download">{tx("foot.download")}</a>
      <a href="https://descall.com">{tx("foot.site")}</a>
    </footer>
  );
}

function NotFound() {
  const locale = activeLocale();
  return (
    <div className="sup-wrap sup-narrow sup-nf">
      <div className="sup-card sup-empty">
        <Icon name="Lifebuoy" size={40} />
        <h1>{tx("nf.title")}</h1>
        <p className="sup-mut">{tx("nf.text")}</p>
        <Link to={pathFor(locale, "home")} className="sup-btn">
          {tx("nf.home")}
        </Link>
      </div>
    </div>
  );
}

function Page() {
  const { route } = useRouter();
  switch (route.page) {
    case "home": return <Home />;
    case "category": return <CategoryPage id={route.param} />;
    case "article": return <ArticlePage slug={route.param} />;
    case "search": return <SearchPage />;
    case "status": return <StatusPage />;
    case "releases": return (
      <Suspense fallback={<div className="sup-wrap"><p className="sup-loading">{tx("loading")}</p></div>}>
        <ReleasesPage />
      </Suspense>
    );
    case "request": return <RequestPage />;
    case "requests": return <RequestsPage />;
    case "request-detail": return <RequestDetail id={route.param} />;
    case "signin": return <SigninPage />;
    default: return <NotFound />;
  }
}

export default function App() {
  const { route } = useRouter();
  const main = useRef(null);
  const first = useRef(true);
  useEffect(() => {
    applyHead({ route, locale: activeLocale(), noindex: NOINDEX.has(route.page) });
    // Move focus to the new page for keyboard and screen reader users (not on the first load).
    if (first.current) first.current = false;
    else main.current?.focus({ preventScroll: true });
  }, [route.page, route.param]);
  return (
    <div className="sup-site">
      <a className="sup-skip" href="#sup-main">{tx("skip")}</a>
      <Header />
      <main id="sup-main" ref={main} tabIndex={-1}>
        <Page />
      </main>
      <Footer />
    </div>
  );
}
