import { useState, useEffect, useId, useRef } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { useLocale, useT } from "../context/localeContextInstance";
import { Funnel } from "./analytics";
import { signalMarketingEngage } from "./analyticsGate";
import { SITE_OPERATOR } from "./siteIdentity";
import {
  isTrPath,
  withTrPrefix,
  stripLocalePrefix,
  TR_MIRROR_PATHS,
  isTurkishMarketingPath,
  trDestinationForPath,
  forcedLocaleForPath,
  localizedPathFor,
  destinationForLocale,
} from "./localePaths";
import { isPrefixedLocale } from "./siteLocales.js";
import { loadSiteCatalog } from "./loadSiteCatalog.js";
import { marketingHref } from "./useMarketingHref";
import EmailCapture from "./components/EmailCapture";
import { APP_STORE_URL } from "./appStoreLink";
import { TR_MONEY_LINKS } from "./seoHubLinks.js";
import { useIsAppleMobile } from "./useIsAppleMobile";
import { useDocumentMarker } from "../hooks/useDocumentMarker";
import "./site.css";
import "./glass-public.css";
import "./glass-public-frames.css";
import "./home-hero.css";

function IconMenu() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 4v11m0 0-4-4m4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 19h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const NAV = [
  { to: "/features", label: "Features" },
  { to: "/download", label: "Download" },
  { to: "/faq", label: "FAQ" },
];

/** Turkish header adds the Turkish hubs (they have no EN twin). */
const NAV_TR_EXTRA = [
  { to: "/tr/discord-alternatifi", label: "Discord alternatifi" },
  { to: "/tr/blog", label: "Blog" },
];

/** Turkish hubs in the footer "Explore" column. */
const TR_FOOTER_HUBS = [
  { to: "/tr/compare/discord", label: "Discord ile karşılaştırma" },
  { to: "/tr/discord-alternatifleri", label: "Alternatifler" },
  { to: "/tr/blog", label: "Blog" },
];

/** The ground at the top of the page (glass-public.css .mkt-bg). */
const SITE_THEME_COLOR = "#4059c9";

export default function MarketingLayout({ children, onSignIn, onSignUp }) {
  const t = useT();
  const { locale, setLocale, locales } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  // Page markers as classes, not body:has(.mkt) (A3: whole-document restyles).
  useDocumentMarker("has-mkt", true, "body");
  useDocumentMarker("has-mkt", true, "html");
  // Browser toolbars take the lit top of the page here; the app's own colour comes back after.
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return undefined;
    const before = meta.getAttribute("content");
    meta.setAttribute("content", SITE_THEME_COLOR);
    return () => {
      if (meta.getAttribute("content") === SITE_THEME_COLOR) meta.setAttribute("content", before);
    };
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathIsTr = isTrPath(location.pathname);
  const pathLocale = forcedLocaleForPath(location.pathname);
  // Prefixed site language (/de, ...): from the URL first, else the chosen locale.
  const prefixed = isPrefixedLocale(pathLocale) ? pathLocale : !pathLocale && isPrefixedLocale(locale) ? locale : null;
  const useTrUrls = !prefixed && (pathIsTr || locale === "tr");
  const L = (to) => {
    if (prefixed) return marketingHref(to, { locale: prefixed, pathname: location.pathname });
    const bare = stripLocalePrefix(to);
    if (useTrUrls && TR_MIRROR_PATHS.includes(bare)) return withTrPrefix(bare);
    return to;
  };

  // Localized URL → its locale (/tr and the Turkish canonical paths → tr, /de/* → de).
  // Do not include `locale` in deps: clicking EN used to race (still on /tr) and force
  // Turkish back on.
  useEffect(() => {
    const forced = forcedLocaleForPath(location.pathname);
    if (forced) setLocale(forced);
  }, [location.pathname, setLocale]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Stored or detected language on an English page with a twin → the twin
  // (tr → /tr/features, de → /de/features). A URL that names a language stays put.
  useEffect(() => {
    if (locale === "en") return;
    if (forcedLocaleForPath(location.pathname)) return;
    const dest = locale === "tr" ? trDestinationForPath(location.pathname) : localizedPathFor(location.pathname, locale);
    if (dest && dest !== location.pathname) {
      navigate(dest + location.search, { replace: true });
    }
  }, [locale, location.pathname, location.search, navigate]);

  const closeMenu = () => setMenuOpen(false);
  const openRegister = () => {
    signalMarketingEngage({ source: "header", intent: "register" });
    Funnel.ctaClick({ page: "nav", placement: "header", label: "start_free", intent: "register" });
    (onSignUp || onSignIn)?.({ mode: "register", source: "header" });
  };
  const openLogin = () => {
    signalMarketingEngage({ source: "header", intent: "login" });
    Funnel.ctaClick({ page: "nav", placement: "header", label: "sign_in", intent: "login" });
    onSignIn?.({ mode: "login", source: "header" });
  };

  // Counterpart of this page in `next` (that language's home when it has none; Turkish
  // and English keep their old rules). Prefixed catalogs load before the switch so the
  // page never repaints in English first.
  const switchLocale = (next) => {
    const from = location.pathname;
    const search = location.search;
    const dest = destinationForLocale(from, next);
    const go = () => {
      setLocale(next);
      if (dest && dest !== from) navigate(dest + search);
    };
    if (isPrefixedLocale(next)) loadSiteCatalog(next, dest || from).then(go);
    else go();
  };

  const nav = (
    <nav
      id="marketing-navigation"
      className={`mkt-nav${menuOpen ? " is-open" : ""}`}
      aria-label={t("Primary navigation")}
    >
      {(useTrUrls ? [...NAV, ...NAV_TR_EXTRA] : NAV).map((item) => (
        <NavLink
          key={item.to}
          to={L(item.to)}
          onClick={closeMenu}
          className={() =>
            stripLocalePrefix(location.pathname) === item.to || location.pathname === item.to
              ? "mkt-nav-link is-active"
              : "mkt-nav-link"
          }
        >
          {t(item.label)}
        </NavLink>
      ))}
      <button
        type="button"
        className="mkt-mobile-download mkt-btn mkt-btn-ghost"
        onClick={() => {
          closeMenu();
          openLogin();
        }}
      >
        {t("Sign In")}
      </button>
      <button
        type="button"
        className="mkt-mobile-download mkt-btn mkt-btn-primary"
        onClick={() => {
          closeMenu();
          openRegister();
        }}
      >
        {t("Start free")}
      </button>
      <Link to={L("/download")} onClick={closeMenu} className="mkt-mobile-download">
        {t("Download")}
      </Link>
      <div className="mkt-mobile-language">
        <span>{t("Language")}</span>
        <LanguagePicker locale={locale} locales={locales} onSwitch={switchLocale} placement="inline" />
      </div>
    </nav>
  );

  return (
    <div className={`mkt${menuOpen ? " is-menu-open" : ""}`}>
      <div className="mkt-bg" aria-hidden>
        <div className="mkt-orb mkt-orb-a" />
        <div className="mkt-orb mkt-orb-b" />
        <div className="mkt-grid" />
      </div>

      <header className={`mkt-header${scrolled ? " is-scrolled" : ""}`}>
        <Link to={L("/")} className="mkt-brand" aria-label="Descall">
          <img
            className="mkt-brand-lockup"
            src={`${import.meta.env.BASE_URL}brand/descall-lockup.svg`}
            alt="Descall"
            height={28}
            decoding="async"
          />
          <span className="mkt-header-beta" title={t(SITE_OPERATOR.statusNote)}>
            {t("Beta")}
          </span>
        </Link>
        {nav}
        <div className="mkt-header-actions">
          <div className="mkt-desktop-language">
            <LanguagePicker locale={locale} locales={locales} onSwitch={switchLocale} />
          </div>
          <button type="button" className="mkt-btn mkt-btn-ghost" onClick={openLogin} aria-label={t("Sign In")}>
            {t("Sign In")}
          </button>
          <button type="button" className="mkt-btn mkt-btn-primary" onClick={openRegister} aria-label={t("Start free")}>
            {t("Start free")}
          </button>
          <Link
            to={L("/download")}
            className="mkt-btn mkt-btn-soft mkt-header-download"
            aria-label={t("Download")}
            title={t("Download")}
          >
            <IconDownload />
          </Link>
          <button
            type="button"
            className="mkt-menu-toggle"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="marketing-navigation"
            aria-label={menuOpen ? t("Close menu") : t("Open menu")}
          >
            {menuOpen ? <IconClose /> : <IconMenu />}
          </button>
        </div>
      </header>

      <main className="mkt-main" id="main-content">
        {children}
      </main>

      <footer className="mkt-footer">
        <div className="mkt-footer-brand">
          <div>
            <div className="mkt-footer-lockup-row">
              <img
                className="mkt-brand-lockup"
                src={`${import.meta.env.BASE_URL}brand/descall-lockup.svg`}
                alt="Descall"
                height={22}
                decoding="async"
                loading="lazy"
              />
              <span className="mkt-footer-beta">{t("Beta")}</span>
            </div>
            <p className="mkt-footer-operator">
              {SITE_OPERATOR.operatorName} · {SITE_OPERATOR.country}
            </p>
          </div>
        </div>
        <div className="mkt-footer-grid">
          <section className="mkt-footer-col">
            <h2>{t("Product")}</h2>
            <Link to={L("/features")}>{t("Features")}</Link>
            <Link to={L("/download")}>{t("Download")}</Link>
            <Link to={L("/faq")}>{t("FAQ")}</Link>
          </section>
          <section className="mkt-footer-col">
            <h2>{t("Explore")}</h2>
            {useTrUrls ? (
              TR_FOOTER_HUBS.map((item) => (
                <Link key={item.to} to={item.to}>
                  {item.label}
                </Link>
              ))
            ) : (
              <>
                <Link to={L("/discord-alternative")}>{t("Discord alternative")}</Link>
                <Link to={L("/compare/discord")}>{t("vs Discord")}</Link>
                <Link to={L("/best-discord-alternative-for-gamers")}>{t("For gamers")}</Link>
                {TR_MONEY_LINKS.map((item) => (
                  <Link key={item.to} to={item.to} lang="tr">
                    {item.label}
                  </Link>
                ))}
                <Link to={L("/blog")}>{t("Blog")}</Link>
              </>
            )}
            <Link to={L("/status")}>{t("Status")}</Link>
            <a href="/sitemap">{t("Sitemap")}</a>
          </section>
          <section className="mkt-footer-col">
            <h2>{t("Company")}</h2>
            <Link to={L("/about")}>{t("About")}</Link>
            <Link to={locale === "tr" ? "/descall-sahibi" : L("/who-owns-descall")}>{t("Who owns Descall?")}</Link>
            <Link to={L("/security")}>{t("Security")}</Link>
            <Link to={locale === "tr" || isTurkishMarketingPath(location.pathname) ? "/iletisim" : L("/contact")}>
              {t("Contact")}
            </Link>
            <Link to={locale === "tr" || isTurkishMarketingPath(location.pathname) ? "/gizlilik" : L("/privacy")}>
              {t("Privacy Policy")}
            </Link>
            <Link to={locale === "tr" || isTurkishMarketingPath(location.pathname) ? "/kosullar" : L("/terms")}>
              {t("Terms")}
            </Link>
            <Link to={L("/copyright")}>{t("Copyright")}</Link>
            <a href={SITE_OPERATOR.githubUrl} rel="noopener noreferrer" target="_blank">
              GitHub
            </a>
          </section>
        </div>
        <EmailCapture source="footer" />
        <div className="mkt-footer-meta">
          <LanguagePicker locale={locale} locales={locales} onSwitch={switchLocale} placement="up" />
          <a className="mkt-footer-contact" href={`mailto:${SITE_OPERATOR.supportEmail}`}>
            {SITE_OPERATOR.supportEmail}
          </a>
        </div>
        <p className="mkt-footer-copy">
          © {SITE_OPERATOR.copyrightYear} Descall. {t("All rights reserved.")}
        </p>
        <p className="mkt-footer-copy mkt-footer-legal">
          {t("Descall is not affiliated with Discord Inc. Discord is a trademark of Discord Inc.")}
        </p>
      </footer>
      <StickyMobileCta onStart={openRegister} downloadTo={L("/download")} />
    </div>
  );
}

function StickyMobileCta({ onStart, downloadTo }) {
  const t = useT();
  const [hidden, setHidden] = useState(false);
  const appleMobile = useIsAppleMobile();

  useEffect(() => {
    const footer = document.querySelector(".mkt-footer");
    if (!footer || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setHidden(Boolean(entry?.isIntersecting)),
      { threshold: 0.08 }
    );
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={`mkt-sticky-cta${hidden ? " is-hidden" : ""}`} role="region" aria-label={t("Start free")}>
      <button type="button" className="mkt-btn mkt-btn-primary" onClick={onStart}>
        {t("Start free")}
      </button>
      {appleMobile ? (
        <a href={APP_STORE_URL} className="mkt-btn mkt-btn-ghost" rel="noopener noreferrer">
          {t("App Store")}
        </a>
      ) : (
        <Link to={downloadTo} className="mkt-btn mkt-btn-ghost">
          {t("Download")}
        </Link>
      )}
    </div>
  );
}

/** Two-letter badge for the picker button ("EN", "PT"). */
function shortCode(id) {
  return String(id || "en").split("-")[0].toUpperCase();
}

/**
 * Site language picker: a disclosure button with the current language and a list of
 * every site language by its native name. placement: "down" (header), "up" (footer),
 * "inline" (mobile menu, the list opens in the flow).
 */
function LanguagePicker({ locale, locales = [], onSwitch, placement = "down" }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const listId = useId();
  const current = locales.find((l) => l.id === locale) || locales[0] || { id: "en", nativeLabel: "English" };

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`mkt-language-picker is-${placement}${open ? " is-open" : ""}`}>
      <button
        ref={buttonRef}
        type="button"
        className="mkt-language-current"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${t("Language")}: ${current.nativeLabel}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">{shortCode(current.id)}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <ul id={listId} className="mkt-language-list" hidden={!open}>
        {locales.map((l) => (
          <li key={l.id}>
            <button
              type="button"
              lang={l.id}
              className={l.id === locale ? "is-active" : ""}
              aria-current={l.id === locale ? "true" : undefined}
              onClick={() => {
                setOpen(false);
                if (l.id !== locale) onSwitch(l.id);
              }}
            >
              {l.nativeLabel}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
