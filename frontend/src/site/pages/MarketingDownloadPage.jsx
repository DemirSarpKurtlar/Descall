import SeoExtraContent from "../components/SeoExtraContent";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  IconDownload,
  IconMonitor,
  IconSmartphone,
  IconCheck,
  IconApple,
  IconWindows,
} from "../icons";
import SeoProductPreview from "../components/SeoProductPreview";
import { fetchLatestDesktopRelease } from "../../lib/githubRelease";
import { formatReleaseLabel } from "../../lib/releaseVersion";
import { DESKTOP_RELEASE_FALLBACK, MICROSOFT_STORE_URL, macDownloadFrom } from "../../lib/desktopRelease";
import { useT } from "../../context/localeContextInstance";
import JsonLd, { buildBreadcrumbLd } from "../JsonLd";
import SeoRelatedLinks from "../components/SeoRelatedLinks";
import { SEO_PILLARS } from "../seoHubLinks";
import { Funnel } from "../analytics";
import { signalMarketingEngage } from "../analyticsGate";
import { useMarketingHref } from "../useMarketingHref";
import { useIsAppleMobile } from "../useIsAppleMobile";
import { APP_STORE_URL } from "../appStoreLink";
import Deddy from "../components/Deddy";

const GITHUB_REPO = "DemirSarpKurtlar/Descall";
const FALLBACK_WINDOWS_URL = DESKTOP_RELEASE_FALLBACK.windowsDownloadUrl;
const ANDROID_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = ANDROID_RELEASES_PAGE_URL;

/** A Mac visitor (not an iPhone / iPad, which get the App Store). */
function isMacDesktop(ua) {
  return ua.includes("macintosh") && !(typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
}

/**
 * A direct file (.exe / .apk / .dmg) opens in this tab: the browser keeps the page and starts the
 * download. With target="_blank" a blank tab flashed and closed, and the click looked dead
 * (screenshot 77, Nov 2026). A web page (the releases list) still opens in a new tab.
 */
export function downloadLinkProps(url) {
  const direct = /\.(exe|apk|msi|dmg)(?:[?#]|$)/i.test(String(url || ""));
  return direct ? { rel: "noopener" } : { target: "_blank", rel: "noopener noreferrer" };
}

function AppStoreBadge({ label }) {
  const url = import.meta.env.VITE_APP_STORE_URL;
  if (!url) return null;
  return (
    <a className="mkt-app-store" href={url} rel="noopener noreferrer" title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#fff"
          d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C4.97 18.38 3.93 15.57 3.93 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"
        />
      </svg>
      <span>
        <small>Download on the</small>
        <strong>App Store</strong>
      </span>
    </a>
  );
}

const crumbs = [
  { label: "Home", to: "/" },
  { label: "Download", to: "/download" },
];

/**
 * Marketing download page, same mkt-* chrome as Home / Features.
 */
export default function MarketingDownloadPage({ onOpenRegister, onSignIn }) {
  const t = useT();
  const href = useMarketingHref();
  // UI audit #27: an iPhone / iPad visitor's first action is the App Store.
  const appleMobile = useIsAppleMobile();
  const [selectedPlatform, setSelectedPlatform] = useState("windows");
  const [loading, setLoading] = useState(true);
  const [releaseLabel, setReleaseLabel] = useState("");
  const [windowsUrl, setWindowsUrl] = useState(FALLBACK_WINDOWS_URL);
  const [androidUrl, setAndroidUrl] = useState(null);
  // Shown only once the latest release has a notarized Mac build (graceful when absent).
  const [macUrl, setMacUrl] = useState(null);
  // After a click: "Your download should start now", with a direct link and the releases page.
  const [started, setStarted] = useState(null);

  useEffect(() => {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("android")) setSelectedPlatform("android");
    else if (ua.includes("win")) setSelectedPlatform("windows");

    let cancelled = false;
    (async () => {
      try {
        const data = await fetchLatestDesktopRelease();
        if (cancelled) return;
        const win =
          data.windowsDownloadUrl && !/portable/i.test(data.windowsDownloadUrl)
            ? data.windowsDownloadUrl
            : FALLBACK_WINDOWS_URL;
        setWindowsUrl(win);
        setAndroidUrl(data.androidDownloadUrl || null);
        const mac = macDownloadFrom(data);
        setMacUrl(mac);
        if (mac && isMacDesktop(navigator.userAgent.toLowerCase())) setSelectedPlatform("mac");
        setReleaseLabel(formatReleaseLabel(data.tagName) || "");
      } catch {
        if (!cancelled) setWindowsUrl(FALLBACK_WINDOWS_URL);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const downloadUrl =
    selectedPlatform === "android"
      ? androidUrl || ANDROID_RELEASES_PAGE_URL
      : selectedPlatform === "mac" && macUrl
        ? macUrl
        : windowsUrl || FALLBACK_WINDOWS_URL;
  const downloadLabel =
    selectedPlatform === "android" ? t("Download APK") : selectedPlatform === "mac" && macUrl ? t("Download for Mac") : t("Download for Windows");

  // Windows: the Microsoft Store is the main button (no SmartScreen warning), the setup file is
  // the second one. Android / Mac keep their single file.
  const viaStore = selectedPlatform === "windows";

  const versionLine = loading
    ? t("Checking for updates…")
    : releaseLabel
      ? t("{label} available", { label: releaseLabel })
      : t("Latest release");

  // "v3.7.26 · Masaüstü uygulaması" instead of a raw file name.
  // Android names the version only while there is a direct APK (its own release line).
  const platformSub = (kind, direct = true) => (releaseLabel && direct ? `${releaseLabel} · ${kind}` : kind);

  const openAuth = () => {
    signalMarketingEngage({ source: "download", intent: "register" });
    Funnel.ctaClick({ page: "/download", placement: "download_hero", label: "start_free", intent: "register" });
    (onOpenRegister || onSignIn)?.({ mode: "register", source: "download" });
  };

  const trackDownload = () => {
    setStarted(selectedPlatform);
    Funnel.ctaClick({
      page: "/download",
      placement: "download_primary",
      label: selectedPlatform,
      intent: "download",
    });
  };

  const trackStore = () => {
    Funnel.ctaClick({
      page: "/download",
      placement: "download_primary",
      label: "windows_store",
      intent: "download",
    });
  };

  return (
    <>
      <JsonLd data={[buildBreadcrumbLd(crumbs)]} />

      <section className="mkt-hero-split mkt-download-hero">
        <div className="mkt-hero-copy">
          <h1>{t("Download Descall")}</h1>
          <p>
            {t("Windows installer and the Android APK. The browser app is the same account, with no install.")}
          </p>
          <div className="mkt-cta-row">
            {/* iPhone visitors get the App Store as the one primary action (#27); elsewhere the
                platform panel owns the single download button (#108). */}
            {appleMobile ? (
              <a className="mkt-btn mkt-btn-primary" href={APP_STORE_URL} rel="noopener noreferrer">
                <IconDownload size={18} />
                {t("Download on the App Store")}
              </a>
            ) : null}
            <button type="button" className="mkt-btn mkt-btn-soft mkt-download-hero-start" onClick={openAuth}>
              {t("Start free")}
            </button>
            <Link to={href("/")} className="mkt-btn mkt-btn-ghost">
              {t("Open the web app")}
            </Link>
          </div>
          {appleMobile ? null : <AppStoreBadge label={t("Download on the App Store")} />}
        </div>

        <div className="mkt-download-panel">
          <p className="mkt-download-panel-kicker">{t("Platform")}</p>
          <div className={`mkt-download-platforms${macUrl ? " is-three" : ""}`} role="radiogroup" aria-label={t("Platform")}>
            <button
              type="button"
              role="radio"
              aria-checked={selectedPlatform === "windows"}
              className={`mkt-download-platform${selectedPlatform === "windows" ? " is-active" : ""}`}
              onClick={() => setSelectedPlatform("windows")}
            >
              <span className="mkt-download-platform-top">
                <span className="mkt-icon is-blue">
                  <IconMonitor size={20} />
                </span>
                <span className="mkt-download-check" aria-hidden>
                  <IconCheck size={14} />
                </span>
              </span>
              <strong>Windows</strong>
              <span className="mkt-download-sub">{platformSub(t("Desktop app"))}</span>
            </button>
            {macUrl ? (
              <button
                type="button"
                role="radio"
                aria-checked={selectedPlatform === "mac"}
                className={`mkt-download-platform${selectedPlatform === "mac" ? " is-active" : ""}`}
                onClick={() => setSelectedPlatform("mac")}
              >
                <span className="mkt-download-platform-top">
                  <span className="mkt-icon is-slate">
                    <IconApple size={20} />
                  </span>
                  <span className="mkt-download-check" aria-hidden>
                    <IconCheck size={14} />
                  </span>
                </span>
                <strong>macOS</strong>
                <span className="mkt-download-sub">{platformSub(t("Apple Silicon and Intel"))}</span>
              </button>
            ) : null}
            <button
              type="button"
              role="radio"
              aria-checked={selectedPlatform === "android"}
              className={`mkt-download-platform${selectedPlatform === "android" ? " is-active" : ""}`}
              onClick={() => setSelectedPlatform("android")}
            >
              <span className="mkt-download-platform-top">
                <span className="mkt-icon is-slate">
                  <IconSmartphone size={20} />
                </span>
                <span className="mkt-download-check" aria-hidden>
                  <IconCheck size={14} />
                </span>
              </span>
              <strong>Android</strong>
              <span className="mkt-download-sub">{platformSub("APK", Boolean(androidUrl))}</span>
            </button>
          </div>
          <p className="mkt-download-version">
            <span className="mkt-pulse" aria-hidden />
            <span>{versionLine}</span>
          </p>
          {viaStore ? (
            <a
              className={`mkt-btn mkt-btn-primary mkt-download-panel-cta${appleMobile ? " is-apple" : ""}`}
              href={MICROSOFT_STORE_URL}
              {...downloadLinkProps(MICROSOFT_STORE_URL)}
              onClick={trackStore}
              data-testid="download-ms-store"
            >
              <IconWindows size={18} />
              {t("Get it from Microsoft Store")}
            </a>
          ) : null}
          <a
            className={`mkt-btn ${viaStore ? "mkt-btn-soft is-second" : "mkt-btn-primary"} mkt-download-panel-cta${appleMobile ? " is-apple" : ""}`}
            href={downloadUrl}
            {...downloadLinkProps(downloadUrl)}
            onClick={trackDownload}
          >
            <IconDownload size={18} />
            {viaStore ? t("Download the setup file") : downloadLabel}
          </a>
          {viaStore && started !== "windows" ? (
            <p className="mkt-download-storenote">{t("The Store version is checked by Microsoft and installs without a warning.")}</p>
          ) : null}
          {started === selectedPlatform ? (
            <p className="mkt-download-started" role="status">
              <IconCheck size={14} aria-hidden />
              <span>{t("Your download should start now.")}</span>
              <span className="mkt-download-started-alt">
                {t("Not starting?")}{" "}
                <a href={downloadUrl} {...downloadLinkProps(downloadUrl)}>{t("Direct link")}</a>
                {" · "}
                <a href={RELEASES_PAGE_URL} target="_blank" rel="noopener noreferrer">{t("All releases on GitHub")}</a>
              </span>
            </p>
          ) : null}
          <Deddy pose="point-right" place="panel" eager />
        </div>
      </section>

      <p className="mkt-download-oslist">{t("Works on Windows, Android, iPhone and the web.")}</p>

      <section className="mkt-shot-row">
        <SeoProductPreview
          mode="chat"
          frame="flat"
          caption={t("The download and the website show the same servers and chats")}
        />
        <div className="mkt-shot-copy">
        <h2>{t("What you get")}</h2>
        <p className="lead">{versionLine}</p>
        <ul className="seo-checklist mkt-download-checklist">
          <li>
            <IconCheck size={16} /> {t("No Nitro paywall on core chat & calls")}
          </li>
          <li>
            <IconCheck size={16} />
            <span>
              {t("Servers, roles, and channels")}
            </span>
          </li>
          <li>
            <IconCheck size={16} />
            <Link to={href("/discord-alternative")}>{t("Discord alternative")}</Link>
          </li>
        </ul>
        <div className="mkt-cta-row" style={{ marginTop: 28 }}>
          {/* UI audit #108 / #27: the platform card holds the one primary download
              button; this repeat is secondary, and an iPhone / iPad visitor never
              gets a Windows download here. */}
          {appleMobile ? null : (
            <a
              className="mkt-btn mkt-btn-soft"
              href={downloadUrl}
              {...downloadLinkProps(downloadUrl)}
              onClick={trackDownload}
            >
              <IconDownload size={18} />
              {downloadLabel}
            </a>
          )}
          <Link to={href("/features")} className="mkt-btn mkt-btn-soft">
            {t("See all features")}
          </Link>
        </div>
        </div>
      </section>

      <SeoExtraContent layout="split" />
      <SeoRelatedLinks title="Keep exploring" links={SEO_PILLARS} />
    </>
  );
}
