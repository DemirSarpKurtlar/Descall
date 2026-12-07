// Descall Help Center (support.descall.com) entry. Its own small bundle: React, these pages
// and one copy catalog; nothing from the app or the marketing site.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./support.css";
import App from "./App.jsx";
import { RouterProvider, basePath } from "./router.jsx";
import { SessionProvider } from "./session.jsx";
import { loadLocale } from "./i18n.js";
import { setApiLang } from "./api.js";
import { localeOfSegment, parsePath, pickLocale, segmentOf } from "./routes.mjs";

async function boot() {
  const base = basePath();
  const path = window.location.pathname.slice(base.length) || "/";
  const route = parsePath(path);
  // "/" (or an unknown first segment): go to the reader's language.
  if (route.page === "root") {
    const loc = pickLocale(navigator.languages || [navigator.language]);
    window.location.replace(`${base}/${segmentOf(loc)}${window.location.search}${window.location.hash}`);
    return;
  }
  const locale = route.locale || localeOfSegment(path.split("/")[1]) || pickLocale(navigator.languages || [navigator.language]);
  await loadLocale(locale);
  setApiLang(locale);
  document.documentElement.lang = locale;
  const root = document.getElementById("root");
  // The worker's server-rendered article is for crawlers and the first paint; React replaces it.
  root.textContent = "";
  createRoot(root).render(
    <StrictMode>
      <RouterProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </RouterProvider>
    </StrictMode>,
  );
}

boot();
