/**
 * Unified analytics: PostHog (primary funnel) + Google Ads / optional GA4 / Clarity.
 *
 * Env (Vite build-time):
 *   VITE_PUBLIC_POSTHOG_KEY , project API key (phc_…)
 *   VITE_PUBLIC_POSTHOG_HOST, e.g. https://eu.i.posthog.com
 *   VITE_GA_MEASUREMENT_ID
 *   VITE_GOOGLE_ADS_ID                , defaults to AW-439578855
 *   VITE_GOOGLE_ADS_SIGNUP_LABEL      , overrides default Kaydolma label
 *                                      (label only or full AW-…/label send_to)
 *   VITE_CLARITY_ID
 *
 * Public project key is safe to ship in the client bundle. Env overrides win;
 * production falls back to the Descall EU project so Vercel builds work without
 * Dashboard env wiring. Local/dev can leave the key empty to no-op.
 */

import { isAnalyticsAllowed } from "./analyticsGate";
import { isPublicMarketingPath } from "./marketingPaths";
import { peekAttribution } from "../lib/attribution";

/**
 * Native iOS app (Capacitor bridge global, same check as index.html's gtag skip).
 * Google Ads / GA / Clarity there count as App Store "tracking" (ATT prompt),
 * so the authenticated app must not load them either.
 */
function isNativeIosShell() {
  try {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    if (!cap || typeof cap.getPlatform !== "function" || cap.getPlatform() !== "ios") return false;
    return typeof cap.isNativePlatform !== "function" || Boolean(cap.isNativePlatform());
  } catch {
    return false;
  }
}

function preferMarketingAnalyticsCold() {
  try {
    const path = typeof window !== "undefined" ? window.location.pathname || "/" : "/";
    return isPublicMarketingPath(path);
  } catch {
    return false;
  }
}

/** Lazily loaded PostHog SDK, keep marketing entry free of the ~80KB vendor chunk. */
let posthog = null;
let posthogLoadPromise = null;

let booted = false;
let posthogReady = false;
let gtagJsBooted = false;
const gtagConfiguredIds = new Set();
const pendingEvents = [];

function loadPosthog() {
  if (posthog) return Promise.resolve(posthog);
  if (posthogLoadPromise) return posthogLoadPromise;
  posthogLoadPromise = import("posthog-js")
    .then((mod) => {
      posthog = mod.default;
      return posthog;
    })
    .catch((err) => {
      console.warn("[analytics] PostHog load failed", err);
      posthogLoadPromise = null;
      return null;
    });
  return posthogLoadPromise;
}

function flushPendingEvents() {
  if (!posthogReady || !posthog || !pendingEvents.length) return;
  const queue = pendingEvents.splice(0, pendingEvents.length);
  for (const item of queue) {
    try {
      if (item.type === "capture") posthog.capture(item.event, item.properties);
      else if (item.type === "identify") posthog.identify(item.id, item.props);
      else if (item.type === "reset") posthog.reset();
    } catch {
      /* ignore */
    }
  }
}

/** Descall EU project, public `phc_` key (not a secret). */
const DESCALL_POSTHOG_KEY = "phc_ztiuFNjFuPcfrCV6ANXunnYaZh4yH99ZhxFZf2cryacQ";
const DESCALL_POSTHOG_HOST = "https://eu.i.posthog.com";
/** Google Ads account tag (public). */
const DEFAULT_GOOGLE_ADS_ID = "AW-439578855";
/** "Kaydolma işlemi (2)" conversion label from Google Ads event snippet. */
const DEFAULT_GOOGLE_ADS_SIGNUP_LABEL = "OLLZCM7ZmuEcEOfhzdEB";
const GADS_SIGNUP_SENT_KEY = "descall:gads_signup_conversion_sent";

function posthogKey() {
  const fromEnv = String(import.meta.env.VITE_PUBLIC_POSTHOG_KEY || "").trim();
  if (fromEnv) return fromEnv;
  // Production builds always track; local/dev stays quiet unless env is set.
  if (import.meta.env.PROD) return DESCALL_POSTHOG_KEY;
  return "";
}

function posthogHost() {
  return String(
    import.meta.env.VITE_PUBLIC_POSTHOG_HOST || DESCALL_POSTHOG_HOST
  ).trim();
}

function googleAdsId() {
  return String(import.meta.env.VITE_GOOGLE_ADS_ID || DEFAULT_GOOGLE_ADS_ID).trim();
}

function googleAdsSignupSendTo() {
  const adsId = googleAdsId();
  const raw = String(
    import.meta.env.VITE_GOOGLE_ADS_SIGNUP_LABEL || DEFAULT_GOOGLE_ADS_SIGNUP_LABEL || ""
  ).trim();
  if (!raw || !adsId) return "";
  return raw.includes("/") ? raw : `${adsId}/${raw}`;
}

const CONSENT_DENIED = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
  functionality_storage: "granted",
  security_storage: "granted",
};

const CONSENT_GRANTED = {
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
  analytics_storage: "granted",
  functionality_storage: "granted",
  security_storage: "granted",
};

function ensureGtagStub() {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments);
    };
  }
}

/**
 * Load googletagmanager gtag.js once and `config` each id exactly once.
 * Consent Mode v2 defaults to denied BEFORE the script tag. This function
 * only runs after an explicit accept, then updates consent to granted.
 * Safe on SSR (no-op) and when an ad blocker strips the script.
 */
function ensureGtagConfigs(ids, { anonymizeIpIds } = {}) {
  if (typeof window === "undefined") return;
  if (!isAnalyticsAllowed()) return;
  if (isNativeIosShell()) return;
  const list = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
  if (!list.length) return;

  try {
    ensureGtagStub();
    window.gtag("consent", "default", { ...CONSENT_DENIED, wait_for_update: 500 });

    const existing = document.querySelector('script[src*="googletagmanager.com/gtag/js"]');
    if (!existing) {
      const s = document.createElement("script");
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(list[0])}`;
      document.head.appendChild(s);
    }

    window.gtag("consent", "update", CONSENT_GRANTED);

    if (!gtagJsBooted) {
      window.gtag("js", new Date());
      gtagJsBooted = true;
    }

    const anon = anonymizeIpIds instanceof Set ? anonymizeIpIds : new Set();
    for (const id of list) {
      if (gtagConfiguredIds.has(id)) continue;
      gtagConfiguredIds.add(id);
      if (anon.has(id)) {
        window.gtag("config", id, { anonymize_ip: true });
      } else {
        window.gtag("config", id);
      }
    }
  } catch (err) {
    console.warn("[analytics] gtag init failed", err);
  }
}

/** Stop tags that already booted. Safe to call when nothing was loaded. */
export function shutdownAnalytics() {
  pendingEvents.length = 0;
  try {
    posthog?.opt_out_capturing?.();
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== "undefined" && typeof window.gtag === "function") {
      window.gtag("consent", "update", CONSENT_DENIED);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Fire Google Ads Sign-Up conversion only after a confirmed new account.
 * Never throws. Deduped per browser session.
 * send_to: AW-439578855/OLLZCM7ZmuEcEOfhzdEB ("Kaydolma işlemi (2)").
 */
export function trackGoogleAdsSignUpConversion(properties = {}) {
  if (typeof window === "undefined" || !isAnalyticsAllowed()) return;
  try {
    try {
      if (sessionStorage.getItem(GADS_SIGNUP_SENT_KEY) === "1") return;
    } catch {
      /* private mode, continue; still fire once this page load */
    }

    const adsId = googleAdsId();
    const sendTo = googleAdsSignupSendTo();
    if (!adsId || !sendTo) return;
    ensureGtagConfigs([adsId]);

    if (typeof window.gtag !== "function") return;

    try {
      sessionStorage.setItem(GADS_SIGNUP_SENT_KEY, "1");
    } catch {
      /* ignore */
    }

    window.gtag("event", "conversion", {
      send_to: sendTo,
      ...(properties.method ? { method: properties.method } : {}),
      ...(properties.acquisition_source ? { acquisition_source: properties.acquisition_source } : {}),
      ...(properties.gclid ? { gclid: properties.gclid } : {}),
    });
  } catch {
    /* Tracking must never break Sign Up */
  }
}

export function initAnalytics() {
  if (typeof window === "undefined") return;
  if (!isAnalyticsAllowed()) {
    shutdownAnalytics();
    return;
  }
  if (booted) {
    try {
      posthog?.opt_in_capturing?.();
    } catch {
      /* ignore */
    }
    try {
      if (typeof window.gtag === "function") window.gtag("consent", "update", CONSENT_GRANTED);
    } catch {
      /* ignore */
    }
    return;
  }
  booted = true;

  const phKey = posthogKey();
  if (phKey) {
    loadPosthog().then((ph) => {
      if (!ph || !isAnalyticsAllowed()) return;
      try {
        ph.init(phKey, {
          api_host: posthogHost(),
          ui_host: "https://eu.posthog.com",
          person_profiles: "identified_only",
          capture_pageview: false, // we send $pageview ourselves with SPA routes
          capture_pageleave: true,
          capture_exceptions: true,
          persistence: "localStorage+cookie",
          respect_dnt: true,
          mask_all_text: true,
          autocapture: {
            capture_copied_text: false,
            element_allowlist: ["a", "button", "form"],
          },
          // Session replay is never used (web, desktop, iOS): no screen/DOM recording,
          // even if it is switched on in the PostHog project settings.
          disable_session_recording: true,
          session_recording: {
            maskAllInputs: true,
            maskTextSelector: "*",
          },
          disable_surveys: preferMarketingAnalyticsCold(),
          advanced_disable_feature_flags_on_first_load: false,
          loaded: (instance) => {
            if (!isAnalyticsAllowed()) {
              try { instance.opt_out_capturing(); } catch { /* ignore */ }
              pendingEvents.length = 0;
              return;
            }
            try { instance.opt_in_capturing(); } catch { /* ignore */ }
            posthogReady = true;
            flushPendingEvents();
            // Attach UTM / ref once for session correlation
            try {
              const params = new URLSearchParams(window.location.search);
              const utm = {};
              for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref", "gclid", "fbclid"]) {
                const v = params.get(key);
                if (v) utm[key] = v;
              }
              if (Object.keys(utm).length) instance.register(utm);
            } catch {
              /* ignore */
            }
          },
        });
        posthogReady = true;
        flushPendingEvents();
      } catch (err) {
        console.warn("[analytics] PostHog init failed", err);
      }
    });
  }

  const gaId = String(import.meta.env.VITE_GA_MEASUREMENT_ID || "").trim();
  const adsId = googleAdsId();
  const clarityId = import.meta.env.VITE_CLARITY_ID || "";
  const marketingCold = preferMarketingAnalyticsCold();

  // Marketing: do not boot Google Ads / Clarity until a conversion helper needs gtag.
  // Authenticated app may still config Ads + optional GA4.
  const gtagIds = [];
  if (!marketingCold && adsId) gtagIds.push(adsId);
  if (gaId) gtagIds.push(gaId);
  if (gtagIds.length) {
    ensureGtagConfigs(gtagIds, { anonymizeIpIds: new Set(gaId ? [gaId] : []) });
  }

  if (clarityId && !marketingCold && !isNativeIosShell()) {
    (function (c, l, a, r, i, t, y) {
      c[a] =
        c[a] ||
        function () {
          (c[a].q = c[a].q || []).push(arguments);
        };
      t = l.createElement(r);
      t.async = 1;
      t.src = "https://www.clarity.ms/tag/" + i;
      y = l.getElementsByTagName(r)[0];
      y.parentNode.insertBefore(t, y);
    })(window, document, "clarity", "script", clarityId);
  }

  // Real-user monitoring (LCP/INP/CLS), only after consent.
  captureWebVitals();
}

/** PostHog web vitals via web-vitals (lazy). */
export function captureWebVitals() {
  if (typeof window === "undefined" || !isAnalyticsAllowed()) return;
  import("web-vitals")
    .then(({ onLCP, onINP, onCLS, onTTFB, onFCP }) => {
      const send = (metric) => {
        trackEvent("web_vital", {
          name: metric.name,
          value: Math.round(metric.name === "CLS" ? metric.value * 1000 : metric.value),
          rating: metric.rating,
          id: metric.id,
          navigationType: metric.navigationType,
          path: window.location.pathname,
        });
      };
      onLCP(send);
      onINP(send);
      onCLS(send);
      onTTFB(send);
      onFCP(send);
    })
    .catch(() => {});
}

/**
 * First-party consent beacon, works for Accept and Reject (no PostHog required).
 * Uses the routed API base (lib/nodeRouting.js); failures are silent.
 */
export async function beaconConsent(choice) {
  try {
    const { apiBase } = await import("../lib/nodeRouting.js");
    const payload = JSON.stringify({
      choice,
      path: typeof window !== "undefined" ? window.location.pathname : "/",
      at: new Date().toISOString(),
    });
    // text/plain is a CORS-safelisted type, so the beacon does not preflight.
    // On descall.com, post same-origin and let Vercel proxy to Render.
    const host = typeof window !== "undefined" ? window.location.hostname : "";
    const sameOrigin = host === "descall.com" || host === "www.descall.com";
    const url = sameOrigin ? "/api/marketing/consent-event" : `${apiBase()}/api/marketing/consent-event`;
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: "text/plain;charset=UTF-8" });
      navigator.sendBeacon(url, blob);
      return;
    }
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: payload,
      keepalive: true,
      mode: "cors",
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

export function trackPageView(path) {
  if (!isAnalyticsAllowed()) return;
  const page = path || (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/");
  try {
    if (posthogReady && posthog) {
      posthog.capture("$pageview", { $current_url: typeof window !== "undefined" ? window.location.href : page, path: page });
    } else if (posthogKey()) {
      pendingEvents.push({
        type: "capture",
        event: "$pageview",
        properties: { $current_url: typeof window !== "undefined" ? window.location.href : page, path: page },
      });
    }
  } catch {
    /* ignore */
  }
  try {
    if (typeof window.gtag === "function") {
      window.gtag("event", "page_view", { page_path: page });
    }
  } catch {
    /* ignore */
  }
}

/**
 * Funnel / product event. Always safe to call.
 * @param {string} event
 * @param {Record<string, unknown>} [properties]
 */
export function trackEvent(event, properties = {}) {
  if (!event || !isAnalyticsAllowed()) return;
  try {
    if (posthogReady && posthog) {
      posthog.capture(event, properties);
    } else if (posthogKey()) {
      pendingEvents.push({ type: "capture", event, properties });
    }
  } catch {
    /* ignore */
  }
  try {
    if (typeof window.gtag === "function") {
      window.gtag("event", event, properties);
    }
  } catch {
    /* ignore */
  }
}

export function identifyUser(user) {
  if (!user?.id || !isAnalyticsAllowed()) return;
  try {
    const props = {
      username: user.username || undefined,
      email: user.email || undefined,
    };
    if (posthogReady && posthog) {
      posthog.identify(String(user.id), props);
    } else if (posthogKey()) {
      pendingEvents.push({ type: "identify", id: String(user.id), props });
    }
  } catch {
    /* ignore */
  }
}

export function resetAnalyticsUser() {
  try {
    if (posthogReady && posthog) posthog.reset();
    else if (posthogKey()) pendingEvents.push({ type: "reset" });
  } catch {
    /* ignore */
  }
}

/** Multivariate / boolean flags (client-evaluated). Safe no-op when PostHog is off. */
export function getFeatureFlag(key, fallback = false) {
  if (!key) return fallback;
  try {
    if (!posthogReady || !posthog) return fallback;
    const value = posthog.getFeatureFlag(key);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function getFeatureFlagPayload(key, fallback = null) {
  if (!key) return fallback;
  try {
    if (!posthogReady || !posthog) return fallback;
    const payload = posthog.getFeatureFlagPayload(key);
    if (payload == null) return fallback;
    if (typeof payload === "string") {
      try {
        return JSON.parse(payload);
      } catch {
        return payload;
      }
    }
    return payload;
  } catch {
    return fallback;
  }
}

/** Named funnel helpers, keep event names stable for PostHog insights. */
export const Funnel = {
  landingView: (props) => trackEvent("landing_view", props),
  ctaClick: (props) => trackEvent("cta_click", props),
  registerStart: (props) => {
    trackEvent("register_start", props);
    // First-party signup_started only once a real start with a method is known (the card's
    // register step = email, passkey, or a new Google / Apple account), not on sheet open.
    if (props?.mode === "register" && props?.method) {
      import("../lib/firstPartyAnalytics.js")
        .then((mod) => mod.trackSignupStarted({ method: props.method }))
        .catch(() => {});
    }
  },
  /** Call only after auth/API confirms a brand-new account (never on login). */
  registerComplete: (props) => {
    let extra = props || {};
    try {
      const attr = peekAttribution();
      const gclid = attr?.first?.gclid || attr?.last?.gclid || "";
      extra = {
        ...extra,
        ...(gclid ? { gclid } : {}),
        has_gclid: Boolean(gclid),
      };
    } catch {
      /* ignore */
    }
    trackEvent("register_complete", extra);
    trackGoogleAdsSignUpConversion(extra);
  },
  loginComplete: (props) => trackEvent("login_complete", props),
  inviteGenerated: (props) => trackEvent("invite_generated", props),
  inviteLanding: (props) => trackEvent("invite_landing", props),
  inviteRegisterComplete: (props) => trackEvent("invite_register_complete", props),
  /** Cookie banner decision, also beaconConsent for reject visibility. */
  consentDecision: (props) => {
    const choice = props?.choice || "unknown";
    trackEvent("cookie_consent", props);
    beaconConsent(choice);
    if (choice === "accepted") {
      try {
        captureWebVitals();
      } catch {
        /* ignore */
      }
    }
  },
  /** Post-register activation checklist (invite → friend → first voice). */
  activationShown: (props) => trackEvent("activation_shown", props),
  activationStepComplete: (props) => trackEvent("activation_step_complete", props),
  activationComplete: (props) => trackEvent("activation_complete", props),
  activationDismissed: (props) => trackEvent("activation_dismissed", props),
};
