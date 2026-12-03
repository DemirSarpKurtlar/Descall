import { useState, useEffect, useLayoutEffect, useRef, useCallback, forwardRef, useMemo, Suspense, lazy, useSyncExternalStore } from "react";
import { isDesktopShell } from "../../lib/desktopShell.js";
import { authedRequest } from "../../api/authedHttp";
import { readReceiptsSetting, storeReceiptsSetting } from "../../lib/readReceipts";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X, Mic, Headphones, Bell, User, LogOut, Moon, Sun, ChevronRight, Palette, Volume2, Camera, Type, Upload, Check, MonitorSpeaker, AlertTriangle, Copy, Image as ImageIcon, RefreshCw, Globe, Shield, FileText, ShoppingBag, Mail, Monitor, CheckCircle2, UserX, KeyRound, Smile, Trash2, AtSign, Lock, Waveform, Ticket, Award, Sparkles, Pencil, Eye, Coins, Gift, Flame } from "../ui/Icon.jsx";
import { hapticError, hapticSuccess } from "../../lib/fluid/haptics";
import AppearancePane from "../settings/AppearancePane";
import DesktopUpdatePane from "../settings/DesktopUpdatePane";
import VoiceShortcutsPane from "../settings/VoiceShortcutsPane";
import IosCallOutputField from "../settings/IosCallOutputField";
import { IOS_NATIVE } from "../../lib/iosCallKit";
import { nativePlatform } from "../../lib/nativeIntents.js";
import { hasDesktopUpdater } from "../../lib/desktopUpdateState.js";
import { S3Glyph, S3Chevron } from "../settings/SettingsV3";
import { isTabletLayout, readStoredSettings } from "../../lib/appearancePrefs";
import { applyStoredAppearance, setPremiumThemeKey } from "../../lib/appearanceSync";
import { copyText } from "../../lib/copyText";
import { Avatar } from "../ui/Avatar";
import { ConversationListSkeleton } from "../ui/Skeleton";
import ImageCropModal from "../ui/LazyImageCropModal";
import { useLocation } from "react-router-dom";
import ProfileMediaPicker from "../profile/LazyProfileMediaPicker.jsx";
import { readPickerQuery } from "../../lib/profileMediaPicker";
import UsernameChangeModal from "../settings/UsernameChangeModal";
import { getToken, setUser } from "../../lib/storage";
import { apiBase } from "../../lib/nodeRouting";
import { normalizeUser } from "../../lib/userProfile";
import { cssUrl } from "../../lib/cssUrl";
import "../../styles/promo-mycodes.css"; // Promosyon Kodu nav row badge
import { STATUS_EMOJIS, splitStatusEmoji } from "../../lib/statusPresets";
import { PROMO_AVAILABLE_EVENT, PROMO_NUDGE_EVENT, PROMO_REDEEMED_EVENT, summaryOf } from "../../lib/promoAvailable";
import { readFileAsDataUrl } from "../../lib/cropImage";
import { uploadAvatar, uploadFile, uploadAvatarWithCrop, uploadBannerImage } from "../../api/media";
import { getMe } from "../../api/auth";
import { useEdgeSwipeBack } from "../../hooks/useEdgeSwipeBack";
import useModalFocus from "../../hooks/useModalFocus";
import {
  hasLiveVoiceCapture,
  isNativeIosShell,
  liveVoiceCaptureTrack,
  micTestPlan,
  shouldProbeMicForLabels,
} from "../../lib/voiceCaptureRegistry";
import {
  setEmail as apiSetEmail,
  requestEmailReauth,
  getTwoFactorStatus,
  resendEmailCode,
  verifyEmailCode,
  enable2fa,
  disable2fa,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  requestPasswordResetCode,
  confirmPasswordResetCode,
} from "../../api/security";
import { getBlockedUsers } from "../../api/friends";
import { setUserBlocked } from "../../lib/blockedUsers";
import { confirmAction } from "../../lib/glassConfirm";
import { profileDraftDirty, nestedOverlayOpen, shellClickClosesSettings } from "../../lib/settingsClose";
import { setSoundEnabled, getAudioSettings } from "../../lib/audioManager";
import { useMobile } from "../../hooks/useMobile";
import { useGlassShell } from "./glass/GlassShell";
import { useGlassDesktop } from "../../hooks/useGlassDesktop";
import { nativeShellPlatform } from "../../lib/glassDesktop";
import DataExportCard from "../settings/DataExportCard.jsx";
import JoinSoundSettings from "../voice/JoinSoundSettings.jsx";
import TwoFactorCard from "../settings/TwoFactorCard.jsx";
import PasskeyEntry from "../passkeys/center/PasskeyEntry.jsx";
// Draft A "Güvenlik kontrol merkezi": Ayarlar > Güvenlik > Passkey'ler (wide sub-page).
const PasskeyCenter = lazy(() => import("../passkeys/center/PasskeyCenter.jsx"));
import { useLocale } from "../../context/LocaleContext";
import { serverMessage } from "../../i18n/serverText.js";
import LegalContentModal from "../legal/LazyLegalContentModal";
import { analyticsBlockedByAge, getCookieConsent, isAnalyticsAllowed, setCookieConsent } from "../../site/analyticsGate";
import {
  getNativePushPermission,
  isNativeIosPush,
  requestNativePushPermission,
  syncNativePushToken,
} from "../../lib/nativePush";
import { detectDefaultLocale } from "../../i18n/detect";
import { getLocaleMeta, PSEUDO_LOCALE } from "../../i18n/registry.js";
import { displayName, formatDate, formatNumber, upper } from "../../i18n/format.js";
import DeleteAccountSection from "../settings/DeleteAccountSection";
import PasswordStrength from "../auth/PasswordStrength";
import PremiumBadge, { PremiumGlyph } from "../../premium/PremiumBadge.jsx";
import { ProfileBadgeRow } from "../badges/BadgeVault";
import SettingsProfileCard from "../settings/SettingsProfileCard";
import { isUserAdmin } from "../../lib/userProfile";
import ErrorBoundary from "../ErrorBoundary";

const ShopPanel = lazy(() => import("../settings/ShopPanel"));
const PromoSettingsTab = lazy(() => import("../promo/PromoSettingsTab"));
const WalletSettingsTab = lazy(() => import("../settings/WalletSettingsTab"));
// Growth 3B "Önce insanlar": notification center (people + servers) and Seri ve görevler.
const NotifyCenter = lazy(() => import("../reengage/NotifyCenter.jsx"));
const StreaksPane = lazy(() => import("../reengage/StreaksPane.jsx"));
const BadgeSettingsTab = lazy(() => import("../badges/BadgeSettingsTab.jsx"));
// Ayarlar > Descall+ (status, coupon, features, plan comparison; iOS: status only).
const PremiumSettingsTab = lazy(() => import("../../premium/PremiumSettingsTab.jsx"));
import { getPremiumState, subscribePremium } from "../../premium/premiumStore.js";
import { isNativeIOS } from "../../lib/platform.js";
import { getShopInventory, equipShopItem } from "../../api/shop";
import { NameEffectText } from "../ui/Cosmetics";
import {
  getNoiseSuppressionEngine,
  preloadNoiseSuppression,
  setNoiseMode,
} from "../../lib/noiseSuppression";
import { PTT_ACCELERATORS, readVoiceProfile, writeVoiceProfile } from "../../lib/voiceProfile";
import RangeSlider from "../../premium/ui/RangeSlider.jsx";
import { useRumView } from "../../lib/perf/useRumTiming.js";
import { platformHeaders } from "../../plus2/platform.js";
const ProfileGifNote = lazy(() => import("../../plus2/ProfileGifNote.jsx"));

/** Language name in the current UI language ("de" -> "Almanca" in Turkish), from Intl. */
function languageLabel(id, uiLocale) {
  const meta = getLocaleMeta(id);
  if (!meta) return String(id || "");
  if (meta.id === PSEUDO_LOCALE) return meta.name;
  const name = displayName(meta.id, uiLocale, "language");
  if (!name || name === meta.id) return meta.name;
  return upper(name.charAt(0), uiLocale) + name.slice(1);
}

/* ─── Helpers ─── */
const SETTINGS_KEY = "descall_user_settings";
const LEGACY_SETTINGS_KEY = "descall_settings";

const loadSettings = () => {
  try {
    const primary = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    if (Object.keys(primary).length) return primary;
    return JSON.parse(localStorage.getItem(LEGACY_SETTINGS_KEY) || "{}");
  } catch {
    return {};
  }
};

const saveSettings = (obj) => {
  // Merge: Settings › Görünüm (lib/appearanceSync.js) owns theme, accent,
  // text size and the accessibility keys in the same object.
  const json = JSON.stringify({ ...loadSettings(), ...obj });
  localStorage.setItem(SETTINGS_KEY, json);
  // Keep legacy key in sync for boot-theme + older readers
  localStorage.setItem(LEGACY_SETTINGS_KEY, json);
};




// Custom-status emoji presets: one shared list (UI audit #29), lib/statusPresets.js.

// A purchased premium theme fully re-tints `--primary` (and every other
// token) via its `[data-theme="…"]` CSS block. The custom "Accent Color"
// swatch picker used to set these same properties as an *inline* style on
// <html>, which, because inline styles always beat stylesheet rules,
// regardless of selector specificity, permanently pinned every theme's
// accent back to the default/custom color and made premium themes look
// broken. When a premium theme is equipped we now clear the inline accent
// overrides instead of (re)applying them, so the theme's own CSS wins.
export function applyAppearanceSettings({ premiumTheme } = {}) {
  // Kept for older imports; Settings › Görünüm now lives in lib/appearanceSync.
  return applyStoredAppearance({ premium: premiumTheme ? readStoredSettings().premiumThemeKey || null : null });
}

function Toggle({ value, onChange, label, disabled = false }) {
  return (
    <button
      className={`us-toggle ${value ? "active" : ""}`}
      onClick={() => onChange(!value)}
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      disabled={disabled}
      aria-busy={disabled || undefined}
      style={disabled ? { opacity: 0.5, cursor: "default" } : undefined}
    >
      <span className="us-toggle-knob" />
    </button>
  );
}

/** "Görüldü bilgisi" (messaging phase 4): read receipts on/off, both ways (server-enforced). */
function ReadReceiptsRow() {
  const { t } = useLocale();
  const [on, setOn] = useState(readReceiptsSetting);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    authedRequest("/api/read-receipts")
      .then((r) => {
        if (!alive || typeof r?.enabled !== "boolean") return;
        setOn(r.enabled);
        storeReceiptsSetting(r.enabled);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const change = async (next) => {
    setOn(next);
    setError("");
    storeReceiptsSetting(next);
    try {
      await authedRequest("/api/read-receipts", { method: "PUT", body: { enabled: next } });
    } catch {
      setOn(!next);
      storeReceiptsSetting(!next);
      setError(t("msg4.seen.saveError"));
    }
  };
  return (
    <section className="us-section">
      <h4 className="us-section-label">{t("msg4.seen.section")}</h4>
      <div className="us-card">
        <div className="us-row" data-testid="read-receipts-row">
          <div className="us-row-text">
            <span className="us-row-icon" aria-hidden>
              <Check size={16} />
            </span>
            <div className="us-row-copy">
              <span className="us-row-title">{t("msg4.seen.setting")}</span>
              <span className="us-row-desc">{error || t("msg4.seen.settingDesc")}</span>
            </div>
          </div>
          <Toggle value={on} onChange={change} label={t("msg4.seen.setting")} />
        </div>
      </div>
    </section>
  );
}

function PrivacySettingsSection({ activitySection = null }) {
  const { t } = useLocale();
  const [choice, setChoice] = useState(() => getCookieConsent()?.choice || "");
  const [legal, setLegal] = useState(null);
  const under16 = analyticsBlockedByAge();
  const apply = (next) => {
    setCookieConsent(next);
    setChoice(next);
    import("../../site/analytics")
      .then((m) => {
        if (isAnalyticsAllowed()) m.initAnalytics();
        else m.shutdownAnalytics();
      })
      .catch(() => {});
  };
  const status = choice === "accepted"
    ? t("Accepted")
    : choice === "rejected"
      ? t("Rejected")
      : t("Not chosen yet");
  return (
    <div className="us-tab g-privacy">
      <p className="us-lead">
        {under16
          ? t("Analytics are off because this account is under 16.")
          : t("Analytics stay off until you accept. You can change this anytime.")}
      </p>
      <section className="us-section">
        <h4 className="us-section-label">{t("Product analytics")}</h4>
        <div className="us-card">
          <div className="us-row">
            <div className="us-row-text">
              <span className="us-row-icon" aria-hidden>
                <Lock size={16} />
              </span>
              <div className="us-row-copy">
                <span className="us-row-title">{t("Share product analytics")}</span>
                <span className="us-row-desc">{status}</span>
              </div>
            </div>
            {under16 ? null : (
              <Toggle
                value={choice === "accepted"}
                onChange={(on) => apply(on ? "accepted" : "rejected")}
                label={t("Share product analytics")}
              />
            )}
          </div>
        </div>
      </section>
      <ReadReceiptsRow />
      {activitySection}
      <section className="us-section">
        <h4 className="us-section-label">{t("dex.section")}</h4>
        <DataExportCard />
      </section>
      <section className="us-section">
        <h4 className="us-section-label">{t("Legal")}</h4>
        <div className="us-card stack">
          <button type="button" className="us-row g-privacy-link" onClick={() => setLegal("privacy")}>
            <span className="us-row-text">
              <span className="us-row-icon" aria-hidden>
                <Shield size={16} />
              </span>
              <span className="us-row-copy">
                <span className="us-row-title">{t("Privacy Policy")}</span>
              </span>
            </span>
            <ChevronRight size={18} className="g-privacy-chevron" />
          </button>
          <button type="button" className="us-row g-privacy-link" onClick={() => setLegal("terms")}>
            <span className="us-row-text">
              <span className="us-row-icon" aria-hidden>
                <FileText size={16} />
              </span>
              <span className="us-row-copy">
                <span className="us-row-title">{t("Terms of Service")}</span>
              </span>
            </span>
            <ChevronRight size={18} className="g-privacy-chevron" />
          </button>
        </div>
      </section>
      <LegalContentModal open={Boolean(legal)} type={legal || "privacy"} onClose={() => setLegal(null)} />
    </div>
  );
}

function SettingRow({ icon: Icon, title, description, children }) {
  return (
    <div className="us-row">
      <div className="us-row-text">
        {Icon && (
          <span className="us-row-icon" aria-hidden>
            <Icon size={16} />
          </span>
        )}
        <div className="us-row-copy">
          <span className="us-row-title">{title}</span>
          {description && <span className="us-row-desc">{description}</span>}
        </div>
      </div>
      <div className="us-row-control">{children}</div>
    </div>
  );
}

const NAV_GROUPS_DEF = [
  {
    labelKey: "settings.account",
    items: [
      { id: "overview", labelKey: "settings.myAccount", icon: User, hintKey: "settings.accountHint" },
      { id: "profile", labelKey: "settings.profile", icon: Pencil, hintKey: "settings.profileHint" },
      { id: "security", labelKey: "settings.security", icon: Shield, hintKey: "settings.securityHint" },
      { id: "privacy", labelKey: "settings.privacy", icon: Lock, hintKey: "settings.privacyHint" },
    ],
  },
  {
    labelKey: "settings.app",
    items: [
      { id: "appearance", labelKey: "settings.appearance", icon: Palette, hintKey: "settings.appearanceHint" },
      { id: "notifications", labelKey: "settings.notifications", icon: Bell, hintKey: "settings.notificationsHint" },
      // 4.2: Siri / Spotlight (iOS), launcher shortcuts (Android), jump list (Windows Electron).
      { id: "shortcuts", labelKey: "vsc.navTitle", icon: Mic, hintKey: "vsc.navHint" },
      { id: "language", labelKey: "settings.language", icon: Globe, hintKey: "settings.languageHint" },
      { id: "licenses", labelKey: "settings.licenses", icon: FileText, hintKey: "settings.licensesHint" },
      // Desktop shells only (Electron, Tauri): version and "Check for updates".
      { id: "desktop", labelKey: "updateToast.settings_title", icon: Monitor, hintKey: "updateToast.settings_hint" },
    ],
  },
  {
    labelKey: "settings.media",
    items: [
      { id: "voice", labelKey: "settings.voiceVideo", icon: Mic, hintKey: "settings.voiceHint" },
    ],
  },
  {
    labelKey: "settings.personalization",
    items: [
      { id: "premium", labelKey: "premium.nav", icon: Sparkles, hintKey: "premium.navHint" },
      { id: "shop", labelKey: "settings.shop", icon: ShoppingBag, hintKey: "settings.shopHint" },
      { id: "wallet", labelKey: "coinpop.settings.nav", icon: Coins, hintKey: "coinpop.settings.navHint" },
      { id: "streaks", labelKey: "rg3.streaks.navTitle", icon: Flame, hintKey: "rg3.streaks.navHint" },
      { id: "badges", labelKey: "badges.navTitle", icon: Award, hintKey: "badges.navHint" },
      { id: "promo", labelKey: "settings.promo", icon: Ticket, hintKey: "settings.promoHint" },
      // Davet Merkezi (growth phase 4): opens the invite dashboard window / sheet, not a tab.
      { id: "invites", labelKey: "dvt.entry.nav", icon: Gift, hintKey: "dvt.entry.hint", action: "invites" },
    ],
  },
];

/* 3.0 settings sidebar (desktop + iPad): colored icon tiles, mockup 34/36. */
/* UI audit #14 / #77: the ONE icon + colour map for every settings list
   (desktop sidebar, iPad, iPhone): same glyph, same tile colour everywhere. */
const S3_NAV_TILES = {
  overview: ["user", "brand"],
  profile: ["pen", "blue"],
  security: ["shield", "green"],
  privacy: ["lock", "indigo"],
  appearance: ["palette", "brand"],
  notifications: ["bell", "red"],
  language: ["globe", "blue"],
  licenses: ["book", "gray"],
  desktop: ["win", "blue"],
  shortcuts: ["bolt", "brand"],
  voice: ["volume", "green"],
  premium: ["sparkle", "purple"],
  shop: ["bag", "purple"],
  wallet: ["coin", "yellow"],
  streaks: ["flame", "orange"],
  badges: ["award", "yellow"],
  promo: ["ticket", "pink"],
  invites: ["users", "teal"],
};

/* Same tokens as .s3 .c-* in settings-v3.css (--tile-* in design-tokens.css), for lists
   outside .s3. Every tile gives the white glyph >= 3:1. */
const S3_TILE_HEX = {
  blue: "var(--tile-blue)",
  brand: "var(--tile-brand)",
  indigo: "var(--tile-indigo)",
  purple: "var(--tile-purple)",
  green: "var(--tile-green)",
  teal: "var(--tile-teal)",
  orange: "var(--tile-orange)",
  yellow: "var(--tile-yellow)",
  red: "var(--tile-red)",
  pink: "var(--tile-pink)",
  gray: "var(--tile-gray)",
  mint: "var(--tile-mint)",
};

const TAB_TITLE_KEYS = {
  overview: "settings.myAccount",
  profile: "settings.profile",
  security: "settings.security",
  privacy: "settings.privacy",
  appearance: "settings.appearance",
  notifications: "settings.notifications",
  language: "settings.language",
  licenses: "settings.licenses",
  desktop: "updateToast.settings_title",
  shortcuts: "vsc.navTitle",
  voice: "settings.voiceVideo",
  shop: "settings.shop",
  wallet: "coinpop.settings.nav",
  streaks: "rg3.streaks.navTitle",
  badges: "badges.navTitle",
  promo: "settings.promo",
  premium: "premium.nav",
};

/** What the settings sheet covers: the open list drawer on a root tab, else the main page. */
function settingsUnderlay() {
  if (typeof document === "undefined") return null;
  return (
    document.querySelector(".app-root.mobile-drawer-open > .app-sidebar-shell") ||
    document.querySelector(".app-root > .app-main-slot")
  );
}

/** iPad (landscape or any width ≥ 900px): Settings opens as the desktop form sheet. */
function readIpadSettingsSheet(enabled) {
  if (!enabled || typeof window === "undefined") return false;
  return isTabletLayout(window) && (window.innerWidth || 0) >= 900;
}
function useIpadSettingsSheet(enabled) {
  const [on, setOn] = useState(() => readIpadSettingsSheet(enabled));
  useEffect(() => {
    const sync = () => setOn(readIpadSettingsSheet(enabled));
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [enabled]);
  return on;
}

const UserPanel = forwardRef(function UserPanel({
  me,
  onClose,
  onLogout,
  onProfileUpdated,
  myStatus = "online",
  onStatusChange,
  initialTab = "overview",
  onTabChange,
  activity = {},
}, ref) {
  // Performans: samples taken while Ayarlar is open belong to "app/ayarlar".
  useRumView("app/ayarlar");
  const { isMobile: isMobileViewport } = useMobile();
  const glassShell = useGlassShell();
  const glassDesktop = useGlassDesktop();
  // 3.0: a wide iPad gets the desktop form sheet (sidebar + detail, mockup 36), not the phone stack.
  const ipadSheet = useIpadSettingsSheet(isMobileViewport && !glassShell);
  const isMobile = isMobileViewport && !ipadSheet;
  const reduceMotion = useReducedMotion();
  const { t, locale, setLocale, locales } = useLocale();
  // A deep link (/settings/security) starts on its section in the first render, so the dialog's
  // initial focus lands on that row, not on a stale "Hesabım" ring while the page shows Güvenlik.
  const [activeTab, setActiveTab] = useState(() => (initialTab && TAB_TITLE_KEYS[initialTab] ? initialTab : "overview"));
  // Ayarlar > Güvenlik > Passkey'ler: the control center replaces the security page.
  const [pkCenter, setPkCenter] = useState(() => {
    try {
      return initialTab === "security" && new URLSearchParams(window.location.search).get("passkeys") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (activeTab !== "security") setPkCenter(false);
  }, [activeTab]);
  useEffect(() => {
    const open = () => {
      setActiveTab("security");
      setPkCenter(true);
    };
    window.addEventListener("descall:open-passkeys", open);
    return () => window.removeEventListener("descall:open-passkeys", open);
  }, []);
  const [mobileDetail, setMobileDetail] = useState(false);
  const stored = loadSettings();
  // Promosyon Kodu row: badge = codes you haven't seen yet, mobile hint = codes you can use now.
  // Only numbers come back (GET /api/promo/available?summary=1), never the codes.
  const [promoSummary, setPromoSummary] = useState({ count: 0, unseen: 0 });
  useEffect(() => {
    let live = true;
    const refresh = () => {
      import("../../api/promo")
        .then((m) => m.getPromoAvailableSummary())
        .then((d) => { if (live) setPromoSummary(summaryOf(d)); })
        .catch(() => {});
    };
    refresh();
    const onList = (e) => setPromoSummary(summaryOf(e.detail));
    window.addEventListener(PROMO_AVAILABLE_EVENT, onList);
    window.addEventListener(PROMO_NUDGE_EVENT, refresh);
    window.addEventListener(PROMO_REDEEMED_EVENT, refresh);
    return () => {
      live = false;
      window.removeEventListener(PROMO_AVAILABLE_EVENT, onList);
      window.removeEventListener(PROMO_NUDGE_EVENT, refresh);
      window.removeEventListener(PROMO_REDEEMED_EVENT, refresh);
    };
  }, []);
  const promoCount = promoSummary.count;
  const promoUnseen = promoSummary.unseen;

  // iOS: the Descall+ page only for members (status only, no upsell; App Store 3.1.1).
  const premiumPlan = useSyncExternalStore(subscribePremium, () => getPremiumState().plan, () => getPremiumState().plan);
  const hidePremiumNav = isNativeIOS() && !premiumPlan;
  const showDesktopNav = useMemo(() => hasDesktopUpdater(typeof window !== "undefined" ? window.electronAPI : null), []);
  const showShortcutsNav = useMemo(
    () => Boolean(nativePlatform()) || (typeof window !== "undefined" && typeof window.electronAPI?.setJumpList === "function"),
    []
  );
  const navGroups = useMemo(
    () =>
      NAV_GROUPS_DEF.map((g) => ({
        label: t(g.labelKey),
        items: g.items
          .filter((item) => !(item.id === "premium" && hidePremiumNav) && !(item.id === "desktop" && !showDesktopNav) && !(item.id === "shortcuts" && !showShortcutsNav))
          .map((item) => ({
          ...item,
          label: t(item.labelKey),
          hint: t(item.hintKey),
        })),
      })),
    [t, hidePremiumNav, showDesktopNav, showShortcutsNav]
  );

  const tabTitles = useMemo(() => {
    const out = {};
    for (const [id, key] of Object.entries(TAB_TITLE_KEYS)) out[id] = t(key);
    return out;
  }, [t]);

  const deviceDefault = useMemo(() => detectDefaultLocale(), []);

  useEffect(() => {
    if (initialTab && TAB_TITLE_KEYS[initialTab]) {
      setActiveTab(initialTab);
      // Deep links like /settings/shop or /settings/promo open the page itself on phones, not the menu.
      if (isMobile && initialTab !== "overview") setMobileDetail(true);
    } else if (initialTab) {
      // An unknown /settings/<tab> shows Hesabım; the address follows instead of keeping the
      // bad path.
      onTabChange?.("overview", { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  useEffect(() => {
    import("../settings/ShopPanel").catch(() => {});
  }, []);

  /* ── Profile editor ── */
  const [displayName, setDisplayName] = useState(me?.displayName || me?.username || "");
  const [bio, setBio] = useState(me?.bio || "");
  const [customStatus, setCustomStatus] = useState(me?.customStatus || "");
  const [statusEmojiOpen, setStatusEmojiOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(me?.avatarUrl || me?.avatar_url || "");
  const [bannerUrl, setBannerUrl] = useState(me?.bannerUrl || me?.banner_url || "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarCropSrc, setAvatarCropSrc] = useState("");
  const [usernameModalOpen, setUsernameModalOpen] = useState(false);
  const [usernameFlash, setUsernameFlash] = useState("");
  const [bannerUploading, setBannerUploading] = useState(false);
  const [bannerCropSrc, setBannerCropSrc] = useState("");
  // profile photo / banner picker: "avatar" | "banner" | null
  const [mediaPicker, setMediaPicker] = useState(() => readPickerQuery(typeof window !== "undefined" ? window.location.search : ""));
  const pickerLocation = useLocation();
  useEffect(() => {
    // Phone side of the desktop QR (and descall.com/settings/profile?picker=… links) opens the picker.
    const q = readPickerQuery(pickerLocation.search);
    if (q) setMediaPicker(q);
  }, [pickerLocation.search]);
  const [copiedId, setCopiedId] = useState(false);
  const fileInputRef = useRef(null);
  const bannerInputRef = useRef(null);
  // Photo/banner saves update `me`; keep unsaved text drafts instead of resetting them.
  const keepDraftsRef = useRef(null);

  /* ── Security: email verification, 2FA, sessions, blocked users ── */
  const [emailDraft, setEmailDraft] = useState(me?.email || "");
  const [emailVerified, setEmailVerified] = useState(Boolean(me?.emailVerified));
  const [emailCode, setEmailCode] = useState("");
  const [emailStage, setEmailStage] = useState(me?.email && !me?.emailVerified ? "code" : "idle");
  const [emailNotice, setEmailNotice] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailPassword, setEmailPassword] = useState("");
  // Changing a verified address (auth polish): the form opens on demand; accounts
  // without a password confirm with a code sent to the current address instead.
  const [emailEditing, setEmailEditing] = useState(false);
  const [emailReauthCode, setEmailReauthCode] = useState("");
  const [emailReauthHint, setEmailReauthHint] = useState("");
  const [hasPassword, setHasPassword] = useState(null); // null = unknown yet
  const [twoFaNotice, setTwoFaNotice] = useState("");
  const [twoFactorOn, setTwoFactorOn] = useState(Boolean(me?.twoFactorEnabled));
  const [disable2faPassword, setDisable2faPassword] = useState("");
  const [show2faPasswordPrompt, setShow2faPasswordPrompt] = useState(false);
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  // A failed load says so with "Tekrar dene" instead of "No active sessions" / "No blocked users".
  const [sessionsFailed, setSessionsFailed] = useState(false);
  const [blockedFailed, setBlockedFailed] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [pwStage, setPwStage] = useState("idle"); // idle | code | done
  const [pwCode, setPwCode] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNotice, setPwNotice] = useState("");
  const [pwHint, setPwHint] = useState("");
  const [pwSupportEmail, setPwSupportEmail] = useState("support@descall.com");
  const [pwNoEmail, setPwNoEmail] = useState(false);

  useEffect(() => {
    setEmailDraft(me?.email || "");
    setEmailVerified(Boolean(me?.emailVerified));
    setTwoFactorOn(Boolean(me?.twoFactorEnabled));
  }, [me?.email, me?.emailVerified, me?.twoFactorEnabled]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsFailed(false);
    try {
      const { sessions: list } = await getSessions();
      setSessions(list || []);
    } catch {
      setSessionsFailed(true);
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const loadBlocked = useCallback(async () => {
    setBlockedLoading(true);
    setBlockedFailed(false);
    try {
      const { blocked } = await getBlockedUsers();
      setBlockedUsers(blocked || []);
    } catch {
      setBlockedFailed(true);
    } finally {
      setBlockedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "security") {
      loadSessions();
      loadBlocked();
      getTwoFactorStatus()
        .then((s) => setHasPassword(typeof s?.hasPassword === "boolean" ? s.hasPassword : null))
        .catch(() => {});
    }
  }, [activeTab, loadSessions, loadBlocked]);

  const refreshMeFromServer = useCallback(async () => {
    try {
      const token = getToken();
      const { user } = await getMe(token);
      const normalized = normalizeUser(user);
      setUser(normalized);
      onProfileUpdated?.(normalized);
      return normalized;
    } catch {
      return null;
    }
  }, [onProfileUpdated]);

  const handleSendEmailCode = async () => {
    setEmailBusy(true);
    setEmailNotice("");
    try {
      const extra = emailStage === "reauth"
        ? { reauthCode: emailReauthCode.trim() }
        : emailPassword ? { password: emailPassword } : {};
      await apiSetEmail(emailDraft.trim(), extra);
      setEmailStage("code");
      setEmailReauthCode("");
      setEmailPassword("");
      setEmailNotice(t("Verification code sent. Check your inbox."));
    } catch (err) {
      if (err?.code === "reauth_required") {
        // Google / Apple account with a verified address: prove it with a code first.
        try {
          const res = await requestEmailReauth();
          setEmailReauthHint(res?.emailHint || "");
          setEmailStage("reauth");
          setEmailNotice(t("Enter the code we sent to {email}", { email: res?.emailHint || me?.email || t("your email") }));
        } catch (reErr) {
          setEmailNotice(reErr.message || t("Failed to send verification code."));
        }
      } else {
        setEmailNotice(err.message || t("Failed to send verification code."));
      }
    } finally {
      setEmailBusy(false);
    }
  };

  /** Back to typing the address (wrong address, or cancel a change). */
  const handleEditEmailAddress = () => {
    setEmailStage("idle");
    setEmailCode("");
    setEmailReauthCode("");
    setEmailNotice("");
  };

  const handleCancelEmailChange = () => {
    handleEditEmailAddress();
    setEmailEditing(false);
    setEmailDraft(me?.email || "");
    setEmailPassword("");
  };

  const handleResendEmailCode = async () => {
    setEmailBusy(true);
    setEmailNotice("");
    try {
      await resendEmailCode();
      setEmailNotice(t("Verification code sent. Check your inbox."));
    } catch (err) {
      setEmailNotice(err.message || t("Failed to resend code."));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    setEmailBusy(true);
    setEmailNotice("");
    try {
      await verifyEmailCode(emailCode.trim());
      setEmailVerified(true);
      setEmailStage("idle");
      setEmailEditing(false);
      setEmailCode("");
      setEmailNotice(t("Email verified!"));
      await refreshMeFromServer();
    } catch (err) {
      setEmailNotice(err.message || t("Incorrect code."));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRequestPasswordReset = async () => {
    setPwBusy(true);
    setPwNotice("");
    setPwNoEmail(false);
    try {
      const data = await requestPasswordResetCode();
      if (data?.status === "no_email") {
        setPwSupportEmail(data.supportEmail || "support@descall.com");
        setPwNoEmail(true);
        setPwNotice(
          serverMessage(data, "message") ||
            t("This account has no email on file. Contact support@descall.com to recover access.")
        );
        return;
      }
      setPwHint(data?.emailHint || "");
      setPwStage("code");
      setPwNotice(serverMessage(data, "message") || t("We sent a 6-digit code to your email."));
    } catch (err) {
      const body = err?.body || {};
      if (body.status === "no_email") {
        setPwSupportEmail(body.supportEmail || "support@descall.com");
        setPwNoEmail(true);
        setPwNotice(serverMessage(body, "message") || err.message);
        return;
      }
      setPwNotice(err.message || t("Could not send reset code."));
    } finally {
      setPwBusy(false);
    }
  };

  const handleConfirmPasswordReset = async () => {
    if (pwNew !== pwConfirm) {
      setPwNotice(t("Passwords do not match."));
      return;
    }
    if (pwNew.length < 8) {
      setPwNotice(t("Password must be at least 8 characters."));
      return;
    }
    setPwBusy(true);
    setPwNotice("");
    try {
      await confirmPasswordResetCode(pwCode.trim(), pwNew, pwCurrent);
      setPwStage("done");
      setPwCode("");
      setPwNew("");
      setPwCurrent("");
      setPwConfirm("");
      setPwNotice(t("Password updated successfully."));
    } catch (err) {
      setPwNotice(err.message || t("Could not reset password."));
    } finally {
      setPwBusy(false);
    }
  };

  const handleToggle2fa = async (checked) => {
    setTwoFaNotice("");
    if (checked) {
      setTwoFaBusy(true);
      try {
        await enable2fa();
        setTwoFactorOn(true);
        await refreshMeFromServer();
      } catch (err) {
        setTwoFaNotice(err.message || t("Failed to enable two-factor authentication."));
      } finally {
        setTwoFaBusy(false);
      }
      return;
    }
    setShow2faPasswordPrompt(true);
    if (hasPassword === false) {
      // No password on this account: confirm with a code sent to the verified address.
      setTwoFaBusy(true);
      try {
        const res = await requestEmailReauth();
        setTwoFaNotice(t("authx.tfa.disableCodeLead", { email: res?.emailHint || me?.email || t("your email") }));
      } catch (err) {
        setTwoFaNotice(err.message || t("Failed to send verification code."));
      } finally {
        setTwoFaBusy(false);
      }
    }
  };

  const confirmDisable2fa = async () => {
    setTwoFaBusy(true);
    setTwoFaNotice("");
    try {
      if (hasPassword === false) await disable2fa(null, disable2faPassword.trim());
      else await disable2fa(disable2faPassword);
      setTwoFactorOn(false);
      setShow2faPasswordPrompt(false);
      setDisable2faPassword("");
      await refreshMeFromServer();
    } catch (err) {
      setTwoFaNotice(err.message || (hasPassword === false ? t("Incorrect code.") : t("Incorrect password.")));
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    try {
      await revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      // Already gone (ended elsewhere): drop the stale row instead of a dead end.
      if (err?.status === 404) setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSessionNotice(err.message || t("Failed to end session."));
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const { sessions: list } = await revokeOtherSessions();
      setSessions(list || []);
      setSessionNotice(t("All other sessions were signed out."));
    } catch (err) {
      setSessionNotice(err.message || t("Failed to end other sessions."));
    }
  };

  const handleUnblock = async (userId) => {
    try {
      await setUserBlocked(userId, false);
      setBlockedUsers((prev) => prev.filter((u) => u.id !== userId));
    } catch {
      /* best-effort */
    }
  };

  /* ── Shop: equipped cosmetics ── */
  const equipped = useMemo(
    () => ({
      bannerId: me?.equippedBanner?.id || null,
      backgroundId: me?.equippedBackground?.id || null,
      themeId: me?.equippedTheme?.id || null,
      countryId: me?.equippedCountry?.id || null,
      nameEffectId: me?.equippedNameEffect?.id || null,
      avatarEffectId: me?.equippedAvatarEffect?.id || null,
      chatBubbleId: me?.equippedChatBubble?.id || null,
      presenceFlareId: me?.equippedPresenceFlare?.id || null,
      profileAuraId: me?.equippedProfileAura?.id || null,
      soundPackId: me?.equippedSoundPack?.id || null,
      typingFlareId: me?.equippedTypingFlare?.id || null,
      reactionBurstId: me?.equippedReactionBurst?.id || null,
      callOverlayId: me?.equippedCallOverlay?.id || null,
      profileColorId: me?.equippedProfileColor?.id || null,
    }),
    [
      me?.equippedBanner?.id,
      me?.equippedBackground?.id,
      me?.equippedTheme?.id,
      me?.equippedCountry?.id,
      me?.equippedNameEffect?.id,
      me?.equippedAvatarEffect?.id,
      me?.equippedChatBubble?.id,
      me?.equippedPresenceFlare?.id,
      me?.equippedProfileAura?.id,
      me?.equippedSoundPack?.id,
      me?.equippedTypingFlare?.id,
      me?.equippedReactionBurst?.id,
      me?.equippedCallOverlay?.id,
      me?.equippedProfileColor?.id,
    ]
  );

  /* ── Appearance ── */
  const [ownedThemes, setOwnedThemes] = useState([]);

  const loadOwnedThemes = useCallback(async () => {
    try {
      // Owned rows, not the on-sale catalog: themes retired with Market 2.0 stay wearable for
      // their owners, and s2- rows carry their 7-language names (inventory item.i18n).
      const { inventory } = await getShopInventory();
      const seen = new Set();
      setOwnedThemes(
        (inventory || [])
          .map((row) => row?.item)
          .filter((i) => i && i.category === "theme" && i.theme_key && !seen.has(i.id) && seen.add(i.id)),
      );
    } catch {
      /* best-effort, Appearance tab still works with Dark/Light only */
    }
  }, []);

  useEffect(() => {
    loadOwnedThemes();
  }, [loadOwnedThemes]);

  // A theme bought in the Shop tab must show up here without requiring a
  // full settings reopen, refresh the owned list whenever this tab is
  // opened, not just once on the panel's very first mount.
  useEffect(() => {
    if (activeTab === "appearance") loadOwnedThemes();
  }, [activeTab, loadOwnedThemes]);

  const handleEquippedChange = useCallback(() => {
    // Re-fetch /auth/me so the resolved item (name, asset_url) is available
    // app-wide immediately, nav rail, message avatars, profile modal, etc.
    // Also refresh the Appearance tab's owned-themes list, since a Shop-tab
    // purchase/equip must show up there without needing a full reopen.
    // Callers await this so their "busy" state (and any imperative
    // data-theme write) can't finish before the fresh equip data lands.
    return Promise.all([refreshMeFromServer(), loadOwnedThemes()]);
  }, [refreshMeFromServer, loadOwnedThemes]);

  // A purchased premium theme always wins over the plain Dark/Light choice —
  // picking Dark or Light explicitly clears it (see handlePickBaseTheme).
  const equippedThemeKey = me?.equippedTheme?.theme_key || null;

  const applyThemeWithCrossfade = useCallback((premiumKey) => {
    const root = document.documentElement;
    const prev = root.getAttribute("data-theme");
    /* Catalog themes own --primary (the inline accent is cleared); dark /
       light / auto keep the account accent. App.jsx does the same on login. */
    setPremiumThemeKey(premiumKey || null);
    const applied = applyStoredAppearance({ premium: premiumKey || null });
    if (prev !== applied?.theme) {
      root.classList.add("theme-crossfade");
      window.setTimeout(() => root.classList.remove("theme-crossfade"), 320);
    }
  }, []);

  useEffect(() => {
    applyThemeWithCrossfade(equippedThemeKey);
  }, [equippedThemeKey, applyThemeWithCrossfade]);

  const handlePickBaseTheme = useCallback(
    async () => {
      // Picking Koyu / Açık / Otomatik takes off an equipped shop theme.
      if (equippedThemeKey) {
        applyThemeWithCrossfade(null);
        try {
          await equipShopItem("theme", null);
          await refreshMeFromServer();
        } catch {
          /* best-effort */
        }
      }
    },
    [equippedThemeKey, refreshMeFromServer, applyThemeWithCrossfade]
  );

  const handlePickPremiumTheme = useCallback(
    async (themeItem) => {
      try {
        await equipShopItem("theme", themeItem.id);
        applyThemeWithCrossfade(themeItem.theme_key);
        await refreshMeFromServer();
      } catch {
        /* best-effort */
      }
    },
    [refreshMeFromServer, applyThemeWithCrossfade]
  );

  /* ── Notifications ── */
  const [msgNotifications, setMsgNotifications] = useState(stored.msgNotifications !== false);
  const [callNotifications, setCallNotifications] = useState(stored.callNotifications !== false);
  // Messaging phase 4: mention cards (lib/notificationService read this key already) and message text on cards.
  const [mentionNotifications, setMentionNotifications] = useState(stored.mentionNotifications !== false);
  const [notificationPreviews, setNotificationPreviews] = useState(stored.notificationPreviews !== false);
  // Messaging phase 5: the switch is stored on the account too, so server pushes (iPhone, web) follow it.
  const [previewError, setPreviewError] = useState("");
  useEffect(() => {
    if (activeTab !== "notifications") return undefined;
    let alive = true;
    authedRequest("/api/push-preview")
      .then((r) => {
        if (alive && r?.ready && typeof r.enabled === "boolean") setNotificationPreviews(r.enabled);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [activeTab]);
  const changeNotificationPreviews = async (next) => {
    setNotificationPreviews(next);
    setPreviewError("");
    try {
      await authedRequest("/api/push-preview", { method: "PUT", body: { enabled: next } });
    } catch (err) {
      // 503: not on the server yet; this device still follows the switch.
      if (Number(err?.status) !== 503) setPreviewError(t("msg5.preview.saveError"));
    }
  };

  // Re-engagement switches, stored on the account (backend routes/reengage.js).
  const [, setFriendVoiceNotify] = useState(true);
  const [emailNotify, setEmailNotify] = useState(true);
  const [, setReengageError] = useState("");
  // The two switches stay disabled until the account's real values arrive (they used to show
  // ON first and flip, or stay ON when the request failed).
  const [reengageLoad, setReengageLoad] = useState("loading");
  const [reengageNonce, setReengageNonce] = useState(0);
  useEffect(() => {
    if (activeTab !== "notifications") return undefined;
    let alive = true;
    setReengageLoad("loading");
    authedRequest("/api/reengage/prefs")
      .then((r) => {
        if (!alive) return;
        if (r?.ready) {
          if (typeof r.friendVoice === "boolean") setFriendVoiceNotify(r.friendVoice);
          if (typeof r.email === "boolean") setEmailNotify(r.email);
        }
        setReengageLoad("ready");
      })
      .catch(() => { if (alive) setReengageLoad("failed"); });
    return () => { alive = false; };
  }, [activeTab, reengageNonce]);
  const changeReengagePref = async (key, next) => {
    const set = key === "friendVoice" ? setFriendVoiceNotify : setEmailNotify;
    set(next);
    setReengageError("");
    try {
      await authedRequest("/api/reengage/prefs", { method: "PUT", body: { [key]: next } });
    } catch {
      set(!next);
      setReengageError(t("msg5.preview.saveError"));
    }
  };

  /* ── iPhone push permission (native iOS app only) ── */
  const iosPush = isNativeIosPush();
  const [iosPushPermission, setIosPushPermission] = useState(null);
  useEffect(() => {
    if (!iosPush || activeTab !== "notifications") return undefined;
    let cancelled = false;
    getNativePushPermission().then((p) => {
      if (!cancelled) setIosPushPermission(p);
    });
    return () => {
      cancelled = true;
    };
  }, [iosPush, activeTab]);
  const handleIosPushAllow = async () => {
    const p = await requestNativePushPermission().catch(() => null);
    if (p) setIosPushPermission(p);
    if (p === "granted") syncNativePushToken().catch(() => {});
  };

  /* ── Sound ── */
  const audioDefaults = getAudioSettings?.() || {};
  const [msgSounds, setMsgSounds] = useState(
    stored.msgSounds !== undefined ? stored.msgSounds !== false : audioDefaults.message !== false
  );
  const [callSounds, setCallSounds] = useState(
    stored.callSounds !== undefined ? stored.callSounds !== false : audioDefaults.incomingCall !== false
  );

  /* ── Voice & Video ── */
  const [audioInputs, setAudioInputs] = useState([]);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [videoInputs, setVideoInputs] = useState([]);
  const [selectedAudioIn, setSelectedAudioIn] = useState(stored.selectedAudioIn || "");
  const [selectedAudioOut, setSelectedAudioOut] = useState(stored.selectedAudioOut || "");
  const [selectedVideoIn, setSelectedVideoIn] = useState(stored.selectedVideoIn || "");
  const [voiceProfile, setVoiceProfileState] = useState(() => readVoiceProfile());
  const [noiseEngine, setNoiseEngine] = useState(() => getNoiseSuppressionEngine());
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [micTesting, setMicTesting] = useState(false);
  const [hearYourself, setHearYourself] = useState(false);
  const micAnalyserRef = useRef(null);
  const micStreamRef = useRef(null);
  const micTestOwnsSessionRef = useRef(false);
  const micRafRef = useRef(null);
  const micCtxRef = useRef(null);
  const electronApp = isDesktopShell();
  // The desktop app and the iOS / Android apps are not "this browser" (copy in Bildirimler and
  // Ses ve Görüntü).
  const appShell = electronApp || Boolean(nativeShellPlatform());

  const patchVoice = useCallback((patch) => {
    if (patch.noiseMode) setNoiseMode(patch.noiseMode);
    const next = writeVoiceProfile(patch);
    setVoiceProfileState(next);
    if (next.noiseMode !== "off") preloadNoiseSuppression();
    setNoiseEngine(getNoiseSuppressionEngine());
  }, []);

  useEffect(() => {
    const sync = () => setVoiceProfileState(readVoiceProfile());
    window.addEventListener("descall:voice-profile", sync);
    return () => window.removeEventListener("descall:voice-profile", sync);
  }, []);

  useEffect(() => {
    saveSettings({
      premiumThemeKey: equippedThemeKey,
      msgNotifications,
      callNotifications,
      mentionNotifications,
      notificationPreviews,
      msgSounds,
      callSounds,
      selectedAudioIn,
      selectedAudioOut,
      selectedVideoIn,
      language: locale,
    });
  }, [
    equippedThemeKey,
    msgNotifications,
    callNotifications,
    mentionNotifications,
    notificationPreviews,
    msgSounds,
    callSounds,
    selectedAudioIn,
    selectedAudioOut,
    selectedVideoIn,
    locale,
  ]);

  // iOS: "Message notifications" off removes this iPhone's push token; on
  // registers it again (runs after the settings above are saved).
  const msgNotifFirstRun = useRef(true);
  useEffect(() => {
    if (msgNotifFirstRun.current) {
      msgNotifFirstRun.current = false;
      return;
    }
    if (iosPush) syncNativePushToken().catch(() => {});
  }, [msgNotifications, iosPush]);

  const handleMsgSounds = (v) => {
    setMsgSounds(v);
    try {
      setSoundEnabled("message", v);
      setSoundEnabled("notification", v);
    } catch { /* audio not ready */ }
  };

  const handleCallSounds = (v) => {
    setCallSounds(v);
    try {
      setSoundEnabled("incomingCall", v);
      setSoundEnabled("outgoingCall", v);
      setSoundEnabled("callStart", v);
      setSoundEnabled("callAccept", v);
      setSoundEnabled("callReject", v);
    } catch { /* audio not ready */ }
  };

  const refreshDevices = useCallback(async () => {
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();
      // Unlock device labels with a throwaway capture only when nothing else is
      // using the microphone: during a call (and always in the iOS app) a
      // second capture interrupts the call's mic and the others stop hearing you.
      if (
        navigator.mediaDevices?.getUserMedia &&
        shouldProbeMicForLabels({
          devices,
          nativeIos: isNativeIosShell(),
          liveCapture: hasLiveVoiceCapture(),
        })
      ) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch {
          /* permission denied or no input device, keep the list we have */
        }
      }
      setAudioInputs(devices.filter((d) => d.kind === "audioinput"));
      setAudioOutputs(devices.filter((d) => d.kind === "audiooutput"));
      setVideoInputs(devices.filter((d) => d.kind === "videoinput"));
    } catch (err) {
      console.warn("Device enumeration failed:", err?.message || err);
    }
  }, []);

  const startMicTest = useCallback(async () => {
    if (micStreamRef.current) return;
    try {
      const { acquireVoiceMicStream, getNoiseSuppressionOutputTrack } = await import(
        "../../lib/noiseSuppression"
      );
      const callTrack = getNoiseSuppressionOutputTrack() || liveVoiceCaptureTrack();
      const plan = micTestPlan({ callTrack });
      let stream;
      if (plan.mode === "clone") {
        // In a call: meter a copy of the call's own track. Opening a new
        // capture would replace the call's noise suppression session (and on
        // iOS interrupt the call's microphone).
        stream = new MediaStream([callTrack.clone()]);
      } else {
        stream = await acquireVoiceMicStream({
          ...(selectedAudioIn ? { audio: { deviceId: { exact: selectedAudioIn } } } : {}),
          video: false,
          applyStoredMute: false,
          voiceCapture: false,
        });
      }
      micTestOwnsSessionRef.current = plan.ownsSession;
      micStreamRef.current = stream;
      setMicTesting(true);
      setNoiseEngine(getNoiseSuppressionEngine());
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      micCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      micAnalyserRef.current = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicTestLevel(avg);
        micRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setMicTesting(false);
    }
  }, [selectedAudioIn]);

  const stopMicTest = useCallback(() => {
    if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
    const hadTest = Boolean(micStreamRef.current);
    const ownsSession = micTestOwnsSessionRef.current;
    micTestOwnsSessionRef.current = false;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    micAnalyserRef.current = null;
    try { micCtxRef.current?.close(); } catch { /* ignore */ }
    micCtxRef.current = null;
    setMicTestLevel(0);
    setMicTesting(false);
    // Only tear down the noise suppression session the test itself opened.
    // Closing Settings or leaving the voice tab used to dispose the call's
    // session too, and the call went silent.
    if (!hadTest || !ownsSession) return;
    import("../../lib/noiseSuppression")
      .then(({ disposeNoiseSuppressionSession }) => {
        disposeNoiseSuppressionSession({ stopRaw: true });
      })
      .catch(() => {});
  }, []);

  useEffect(() => () => stopMicTest(), [stopMicTest]);

  useEffect(() => {
    const ctx = micCtxRef.current;
    const analyser = micAnalyserRef.current;
    if (!micTesting || !hearYourself || !ctx || !analyser) return undefined;
    const gain = ctx.createGain();
    gain.gain.value = 0.35;
    analyser.connect(gain);
    gain.connect(ctx.destination);
    return () => {
      try { gain.disconnect(); } catch { /* ignore */ }
    };
  }, [hearYourself, micTesting]);

  /* Only probe media devices when the Voice tab is open */
  useEffect(() => {
    if (activeTab !== "voice") {
      stopMicTest();
      return undefined;
    }
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refreshDevices);
  }, [activeTab, refreshDevices, stopMicTest]);

  useEffect(() => {
    if (!me) return;
    const keep = keepDraftsRef.current;
    keepDraftsRef.current = null;
    setDisplayName(keep ? keep.displayName : me.displayName || me.display_name || me.username || "");
    setBio(keep ? keep.bio : me.bio || "");
    setCustomStatus(keep ? keep.customStatus : me.customStatus || me.custom_status || "");
    setAvatarUrl(me.avatarUrl || me.avatar_url || "");
    setBannerUrl(me.bannerUrl || me.banner_url || "");
  // bannerUrl is listed too: PUT /api/user/profile does not bump updated_at for a banner-only
  // change, so a new banner arriving from the server (socket / another device) never reached this state.
  }, [me?.id, me?.avatarUrl, me?.avatar_url, me?.displayName, me?.display_name, me?.updated_at, me?.bannerUrl, me?.banner_url]);

  // An equipped shop banner always takes precedence over a manually-set URL —
  // matches how the rest of the app (UserProfileModal, message list) renders it.
  const effectiveBannerUrl = me?.equippedBanner?.asset_url || bannerUrl;

  const applyProfileLocally = (user) => {
    const normalized = normalizeUser(user);
    if (!normalized) return;
    setUser(normalized);
    onProfileUpdated?.(normalized);
    return normalized;
  };

  // The "admin" account's name is tied to admin access on the server, so it can't be renamed.
  const usernameLocked = String(me?.username || "").trim().toLowerCase() === "admin";

  const handleUsernameChanged = (user) => {
    keepTextDrafts();
    const normalized = applyProfileLocally(user);
    setUsernameModalOpen(false);
    setUsernameFlash(normalized?.username ? `@${normalized.username}` : "");
    setTimeout(() => setUsernameFlash(""), 4000);
  };

  const renderUsernameAction = () =>
    usernameLocked ? (
      <span className="us-username-locked" title={t("This account's username is tied to admin access and can't be changed.")}>
        <Lock size={12} aria-hidden />
        {t("Locked")}
      </span>
    ) : (
      <button type="button" className="us-username-change" onClick={() => setUsernameModalOpen(true)}>
        <AtSign size={13} aria-hidden />
        {t("Change")}
      </button>
    );

  const keepTextDrafts = () => {
    keepDraftsRef.current = { displayName, bio, customStatus };
  };

  // Latest saved profile for async saves: the picker saves avatar THEN banner in one go, and the
  // banner request used to send the pre-save avatar from the render closure (and vice versa).
  const meRef = useRef(me);
  meRef.current = me;

  /** Save only photo/banner changes on top of the SAVED profile (never unsaved text drafts). */
  const persistProfilePatch = async (patch) => {
    const token = getToken();
    const me = meRef.current;
    const body = {
      displayName: me?.displayName || me?.display_name || null,
      bio: me?.bio || "",
      customStatus: me?.customStatus || me?.custom_status || "",
      avatarUrl: me?.avatarUrl || me?.avatar_url || "",
      bannerUrl: me?.bannerUrl || me?.banner_url || "",
      ...patch,
    };
    const res = await fetch(`${apiBase()}/api/user/profile`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...platformHeaders() },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Descall+ 2.0: a new animated photo / banner on a free account (where it is on sale) is refused.
      if (data.code === "ANIMATED_PROFILE_PLUS") throw Object.assign(new Error(t("plus2.gif.serverRefused")), { code: data.code });
      throw new Error(data.error || t("Failed to save profile"));
    }
    keepTextDrafts();
    return applyProfileLocally(
      data.user || {
        ...me,
        avatarUrl: body.avatarUrl,
        avatar_url: body.avatarUrl,
        bannerUrl: body.bannerUrl,
        banner_url: body.bannerUrl,
        updated_at: new Date().toISOString(),
      }
    );
  };

  const flashProfileError = (msg) => {
    setProfileError(msg);
    setTimeout(() => setProfileError(""), 3500);
  };

  const handleRemoveAvatar = async () => {
    if (avatarUploading) return;
    setAvatarUploading(true);
    setProfileError("");
    try {
      await persistProfilePatch({ avatarUrl: "" });
      setAvatarUrl("");
    } catch (err) {
      flashProfileError(err?.message || t("Failed to save profile"));
    } finally {
      setAvatarUploading(false);
    }
  };

  /**
   * Make an uploaded banner the one everybody sees (picker + old flow).
   * A shop banner paints over a custom URL, so it is unequipped FIRST: the profile save and its
   * socket broadcast then already carry `equippedBanner: null`. The old order (save, broadcast
   * with the shop banner still on, then unequip) let that stale broadcast land after the local
   * update and put the old banner back. Both `bannerUrl` and `banner_url` are written so no
   * reader falls back to the previous value.
   */
  const applyNewBanner = async (url) => {
    const before = meRef.current;
    const hadShopBanner = Boolean(before?.equippedBanner);
    if (hadShopBanner) await equipShopItem("banner", null);
    const saved = await persistProfilePatch({ bannerUrl: url });
    applyProfileLocally({
      ...(saved || before),
      ...(hadShopBanner || saved?.equippedBanner ? { equippedBanner: null } : null),
      bannerUrl: url,
      banner_url: url,
    });
    if (saved?.equippedBanner && !hadShopBanner) await equipShopItem("banner", null);
    setBannerUrl(url);
  };

  const persistBannerFile = async (file) => {
    setBannerUploading(true);
    setProfileError("");
    try {
      const uploaded = await uploadFile(file);
      const url = uploaded?.url || uploaded?.mediaUrl || null;
      if (!url) throw new Error(t("Upload failed"));
      await applyNewBanner(url);
    } catch (err) {
      flashProfileError(err?.message || t("Network error during upload"));
    } finally {
      setBannerUploading(false);
      setBannerCropSrc("");
    }
  };

  /** Picker save. Same storage, profile save and shop-banner rule as the old flow. */
  const savePickedMedia = async (kind, { file, crop }) => {
    setProfileError("");
    if (kind === "avatar") {
      setAvatarUploading(true);
      try {
        const data = await uploadAvatarWithCrop(file, crop);
        if (!data?.avatarUrl) throw new Error(data?.error || t("Upload failed"));
        setAvatarUrl(data.avatarUrl);
        keepTextDrafts();
        applyProfileLocally(data.user || { ...me, avatarUrl: data.avatarUrl, updated_at: new Date().toISOString() });
      } finally {
        setAvatarUploading(false);
      }
      return;
    }
    setBannerUploading(true);
    try {
      const uploaded = await uploadBannerImage(file, crop);
      const url = uploaded?.url || uploaded?.bannerUrl || null;
      if (!url) throw new Error(t("Upload failed"));
      await applyNewBanner(url);
    } finally {
      setBannerUploading(false);
    }
  };

  const closeMediaPicker = () => {
    setMediaPicker(null);
    // The phone side of the desktop QR opens with ?picker=…; drop it so a reload does not reopen.
    try {
      if (readPickerQuery(window.location.search)) {
        const u = new URL(window.location.href);
        u.searchParams.delete("picker");
        window.history.replaceState(window.history.state, "", `${u.pathname}${u.search}${u.hash}`);
      }
    } catch { /* ignore */ }
  };

  const handleBannerPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.type)) {
      flashProfileError(t("Please choose a JPG, PNG, WebP, or GIF image."));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      flashProfileError(t("Image must be 8 MB or smaller."));
      return;
    }
    setProfileError("");
    if (file.type === "image/gif") {
      await persistBannerFile(file);
      return;
    }
    try {
      setBannerCropSrc(await readFileAsDataUrl(file));
    } catch {
      flashProfileError(t("Failed to read image."));
    }
  };

  const handleRemoveBanner = async () => {
    if (bannerUploading) return;
    setBannerUploading(true);
    setProfileError("");
    try {
      await persistProfilePatch({ bannerUrl: "" });
      setBannerUrl("");
    } catch (err) {
      flashProfileError(err?.message || t("Failed to save profile"));
    } finally {
      setBannerUploading(false);
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    setProfileError("");
    try {
      const token = getToken();
      const res = await fetch(`${apiBase()}/api/user/profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          displayName: (displayName || "").trim() || null,
          bio,
          customStatus,
          avatarUrl,
          bannerUrl,
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const savedName = (displayName || "").trim() || null;
        const updated = applyProfileLocally(
          data.user || {
            ...me,
            displayName: savedName,
            display_name: savedName,
            bio,
            customStatus,
            avatarUrl,
            bannerUrl,
            updated_at: new Date().toISOString(),
          }
        );
        if (updated?.avatarUrl) setAvatarUrl(updated.avatarUrl);
        if (updated) {
          setDisplayName(updated.displayName || updated.username || "");
        }
        setProfileSaved(true);
        hapticSuccess();
        setTimeout(() => setProfileSaved(false), 2000);
      } else {
        const data = await res.json().catch(() => ({}));
        hapticError();
        setProfileError(data.error || t("Failed to save profile"));
        setTimeout(() => setProfileError(""), 3000);
      }
    } catch {
      hapticError();
      setProfileError(t("Network error while saving profile"));
      setTimeout(() => setProfileError(""), 3000);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCancelProfile = () => {
    if (!me) return;
    setDisplayName(me.displayName || me.display_name || me.username || "");
    setBio(me.bio || "");
    setCustomStatus(me.customStatus || me.custom_status || "");
    setAvatarUrl(me.avatarUrl || me.avatar_url || "");
    setBannerUrl(me.bannerUrl || me.banner_url || "");
    setStatusEmojiOpen(false);
    setProfileError("");
  };

  const persistAvatarFile = async (file) => {
    setAvatarUploading(true);
    setProfileError("");
    try {
      const data = await uploadAvatar(file);
      if (data.avatarUrl) {
        setAvatarUrl(data.avatarUrl);
        keepTextDrafts();
        if (data.user) applyProfileLocally(data.user);
        else {
          applyProfileLocally({
            ...me,
            avatarUrl: data.avatarUrl,
            updated_at: new Date().toISOString(),
          });
        }
      } else {
        setProfileError(data.error || t("Upload failed"));
        setTimeout(() => setProfileError(""), 3000);
      }
    } catch (err) {
      setProfileError(err?.message || t("Network error during upload"));
      setTimeout(() => setProfileError(""), 3000);
    } finally {
      setAvatarUploading(false);
      setAvatarCropSrc("");
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.type)) {
      setProfileError(t("Avatar must be JPG, PNG, WebP, or GIF."));
      setTimeout(() => setProfileError(""), 3000);
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setProfileError(t("Avatar must be 8 MB or smaller."));
      setTimeout(() => setProfileError(""), 3000);
      return;
    }
    setProfileError("");
    // Animated GIFs keep animation, skip crop. Still images open crop/zoom.
    if (file.type === "image/gif") {
      await persistAvatarFile(file);
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setAvatarCropSrc(dataUrl);
    } catch {
      setProfileError(t("Failed to read image."));
      setTimeout(() => setProfileError(""), 3000);
    }
  };

  const handleLogoutClick = async () => {
    const ok = await confirmAction({
      title: t("Log out"),
      message: t("Log out of Descall on this device?"),
      confirmLabel: t("Log out"),
      cancelLabel: t("Cancel"),
      danger: true,
    });
    if (!ok) return;
    onLogout?.();
  };

  const copyUserId = async () => {
    if (!me?.id) return;
    if (!(await copyText(String(me.id)))) return;
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1600);
  };

  const openTab = (id) => {
    if (id === "invites") {
      void import("../invites/InviteCenterHost.jsx").then((m) => m.openInviteCenter()).catch(() => {});
      return;
    }
    setActiveTab(id);
    onTabChange?.(id);
    if (isMobile) setMobileDetail(true);
  };

  const backToMenu = () => setMobileDetail(false);

  const showMenu = !isMobile || !mobileDetail;
  const showDetail = !isMobile || mobileDetail;
  const glassProfileEdit = Boolean(glassShell && isMobile && activeTab === "profile" && mobileDetail);

  /* ─── Tab content ─── */
  const renderTab = () => {
    switch (activeTab) {
      case "overview":
        return (
          <div className="us-tab">
            {/* UI audit #40: the profile card (avatar, name, badges, the one
                "Profili düzenle") lives once, in the settings sidebar / list
                header (SettingsProfileCard). Hesabım shows only the account details. */}
            {profileError && (
              <div className="us-alert danger">
                <AlertTriangle size={15} />
                <span>{profileError}</span>
              </div>
            )}

            <section className="us-section">
              <h4 className="us-section-label">{t("Account details")}</h4>
              <div className="us-card">
                <div className="us-info-row">
                  <span className="us-muted">{t("Username")}</span>
                  <span className="us-username-value">
                    {usernameFlash ? (
                      <span className="us-username-flash">{t("Updated")}</span>
                    ) : null}
                    <span className="us-info-value">@{me?.username || "user"}</span>
                    {renderUsernameAction()}
                  </span>
                </div>
                <div className="us-info-row">
                  <span className="us-muted">{t("Email")}</span>
                  <span className="us-info-value">{me?.email || t("Not set")}</span>
                </div>
                <div className="us-info-row">
                  <span className="us-muted">{t("User ID")}</span>
                  {/* UI audit #40: system font, the ID truncates in the middle of
                      the row and the action says what it does. */}
                  <span className="us-username-value us-id-row">
                    <span className="us-info-value us-id-value" title={me?.id || ""}>{me?.id || "—"}</span>
                    <button type="button" className="us-copy-btn us-copy-text" onClick={copyUserId} aria-label={t("Copy ID")}>
                      {copiedId ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedId ? t("Copied") : t("Copy")}</span>
                    </button>
                  </span>
                </div>
                <div className="us-info-row">
                  <span className="us-muted">{t("Status")}</span>
                  <span className="us-online-dot">{t("Online")}</span>
                </div>
              </div>
            </section>

            {isMobile && (
              <section className="us-section">
                <button type="button" className="us-danger-btn" onClick={handleLogoutClick}>
                  <LogOut size={16} />
                  {t("Log Out")}
                </button>
              </section>
            )}
          </div>
        );

      case "profile": {
        const savedDisplayName = me?.displayName || me?.display_name || me?.username || "";
        const profileDirty =
          (displayName || "") !== savedDisplayName ||
          (bio || "") !== (me?.bio || "") ||
          (customStatus || "") !== (me?.customStatus || me?.custom_status || "");
        const shopBanner = Boolean(me?.equippedBanner?.asset_url);
        const hasOwnAvatar = Boolean(avatarUrl || me?.avatarUrl || me?.avatar_url);
        return (
          <div className="us-tab us-profile-tab">
            <p className="us-lead">{t("Update how others see you across Descall.")}</p>

            {/* Live profile card, tap the banner or the photo to change them.
                Photo & banner save immediately (same crop flow as Hesabım). */}
            <div className="us-pe-card">
              {glassShell && isMobile && (
                <h4 className="us-section-label g-pe-banner-kicker">{t("Banner")}</h4>
              )}
              <div
                className={`us-pe-banner${effectiveBannerUrl ? " has-image" : ""}`}
                style={effectiveBannerUrl ? { backgroundImage: cssUrl(effectiveBannerUrl) } : undefined}
              >
                <label
                  className="us-pe-banner-hit"
                  onClick={(e) => { e.preventDefault(); if (!bannerUploading) setMediaPicker("banner"); }}
                  aria-disabled={bannerUploading || undefined}
                  aria-label={effectiveBannerUrl ? t("Change banner") : t("Add banner")}
                >
                  {glassShell && isMobile ? (
                    <span className="g-pe-banner-label">
                      {bannerUploading ? <RefreshCw size={15} className="us-spin" /> : <ImageIcon size={16} />}
                      {t("Change banner")}
                    </span>
                  ) : !effectiveBannerUrl ? (
                    <span className="us-pe-banner-empty">
                      {bannerUploading ? <RefreshCw size={15} className="us-spin" /> : <ImageIcon size={16} />}
                      {t("Add banner")}
                    </span>
                  ) : null}
                </label>
                {!shopBanner && effectiveBannerUrl && (
                  <div className="us-pe-banner-actions">
                    {bannerUrl && (
                      <button
                        type="button"
                        className="us-pe-chip icon"
                        onClick={handleRemoveBanner}
                        disabled={bannerUploading}
                        aria-label={t("Remove banner")}
                        title={t("Remove banner")}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="us-pe-chip"
                      onClick={() => !bannerUploading && setMediaPicker("banner")}
                      disabled={bannerUploading}
                    >
                      {bannerUploading ? <RefreshCw size={13} className="us-spin" /> : <Camera size={13} />}
                      <span>{t("Change banner")}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="us-pe-body">
                <button
                  type="button"
                  className="us-pe-avatar"
                  onClick={() => !avatarUploading && setMediaPicker("avatar")}
                  disabled={avatarUploading}
                  aria-label={t("Change avatar")}
                  title={t("Change avatar")}
                >
                  <Avatar
                    name={(displayName || "").trim() || me?.displayName || me?.display_name || me?.username || "User"}
                    size={88}
                    user={{ ...me, avatarUrl: avatarUrl || me?.avatarUrl }}
                    animate="always"
                  />
                  <span className="us-avatar-overlay" aria-hidden="true">
                    {avatarUploading ? <RefreshCw size={20} className="us-spin" /> : <Camera size={20} />}
                  </span>
                  <span className="us-pe-avatar-cam" aria-hidden="true">
                    {avatarUploading ? <RefreshCw size={13} className="us-spin" /> : <Camera size={13} />}
                  </span>
                </button>
                {glassShell && isMobile && (
                  <button
                    type="button"
                    className="g-pe-avatar-link"
                    onClick={() => !avatarUploading && setMediaPicker("avatar")}
                    disabled={avatarUploading}
                  >
                    {t("Change avatar")}
                  </button>
                )}

                <div className="us-pe-meta">
                  <h3>
                    <NameEffectText user={me}>{(displayName || "").trim() || me?.username || "User"}</NameEffectText>
                    <PremiumBadge user={me} variant="inline" />
                  </h3>
                  <span className="us-username-value">
                    <span className="us-muted">@{me?.username?.toLowerCase() || "user"}</span>
                    {renderUsernameAction()}
                  </span>
                  {/* What others see next to the name: country, shop badge, special badge. */}
                  <span className="us-pe-badges" style={{ display: "flex", marginTop: 6 }}>
                    <ProfileBadgeRow user={me} me={me} size={glassShell && isMobile ? "ios" : "md"} />
                  </span>
                  {customStatus.trim() && <span className="us-status-pill">{customStatus}</span>}
                </div>

                {bio.trim() && (
                  <div className="us-pe-about">
                    <span>{t("About me")}</span>
                    <p>{bio}</p>
                  </div>
                )}

                <div className="us-pe-photo-row">
                  <button
                    type="button"
                    className="us-btn primary"
                    onClick={() => !avatarUploading && setMediaPicker("avatar")}
                    disabled={avatarUploading}
                  >
                    <Upload size={14} />
                    {avatarUploading ? t("Uploading…") : hasOwnAvatar ? t("Change photo") : t("Upload photo")}
                  </button>
                  {hasOwnAvatar && (
                    <button
                      type="button"
                      className="us-btn ghost"
                      onClick={handleRemoveAvatar}
                      disabled={avatarUploading}
                    >
                      <Trash2 size={14} /> {t("Remove photo")}
                    </button>
                  )}
                </div>
                <span className="us-hint">
                  {t("JPG, PNG, WebP or GIF, up to 8 MB. GIFs stay animated.")}
                </span>
                {/* Descall+ 2.0 moment 4: an animated avatar / banner from before stays (shown once). */}
                <Suspense fallback={null}><ProfileGifNote avatarUrl={avatarUrl} bannerUrl={bannerUrl} /></Suspense>
              </div>
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              ref={fileInputRef}
              className="us-file-proxy"
              aria-label={t("Change avatar")}
              onChange={handleAvatarUpload}
            />
            <input
              id="descall-profile-banner"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              ref={bannerInputRef}
              className="us-file-proxy"
              aria-label={t("Change banner")}
              disabled={bannerUploading}
              onChange={handleBannerPick}
            />

            {profileError && (
              <div className="us-alert danger">
                <AlertTriangle size={15} />
                <span>{profileError}</span>
              </div>
            )}

            {glassShell && isMobile && (
              <>
                <section className="us-section g-pe-glass" style={{ order: 2 }}>
                  <h4 className="us-section-label">{t("Identity")}</h4>
                  <div className="us-card us-form">
                    <label className="us-field">
                      <span>{t("Display name")}</span>
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={t("Your display name")}
                        maxLength={32}
                      />
                    </label>
                    <div className="us-field">
                      <span>{t("Username")}</span>
                      <em className="g-pe-readonly">@{me?.username || "user"}</em>
                    </div>
                  </div>
                </section>
                <section className="us-section g-pe-glass" style={{ order: 4 }}>
                  <h4 className="us-section-label">{t("Bio")}</h4>
                  <label className="g-pe-bio">
                    <textarea
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder={t("Tell others about yourself…")}
                      rows={3}
                      maxLength={190}
                    />
                  </label>
                </section>
                <section className="us-section g-pe-glass" style={{ order: 5 }}>
                  <h4 className="us-section-label">{t("Custom status")}</h4>
                  <div className="us-card us-form">
                    <div className="us-field">
                      <div className="us-status-edit-row">
                        <button
                          type="button"
                          className="us-status-emoji-btn"
                          onClick={() => setStatusEmojiOpen((v) => !v)}
                          aria-label={t("Status Emoji")}
                          aria-expanded={statusEmojiOpen}
                        >
                          {splitStatusEmoji(customStatus).emoji || <Smile size={18} />}
                        </button>
                        <input
                          value={splitStatusEmoji(customStatus).text}
                          onChange={(e) => {
                            const { emoji } = splitStatusEmoji(customStatus);
                            const next = e.target.value;
                            setCustomStatus(emoji ? `${emoji} ${next}`.trim() : next);
                          }}
                          placeholder={t("What's on your mind?")}
                          maxLength={60}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}

            <section className={`us-section${glassShell && isMobile ? " g-pe-classic" : ""}`}>
              <h4 className="us-section-label">{t("Identity")}</h4>
              <div className="us-card us-form">
                <label className="us-field">
                  <span><Type size={13} /> {t("Display name")}</span>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t("Your display name")}
                    maxLength={32}
                  />
                </label>
                <label className="us-field">
                  <span><User size={13} /> {t("Bio")}</span>
                  <textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder={t("Tell others about yourself…")}
                    rows={3}
                    maxLength={190}
                  />
                  <em className="us-char">{bio.length}/190</em>
                </label>
                <div className="us-field">
                  <span><MonitorSpeaker size={13} /> {t("Custom status")}</span>
                  <div className="us-status-edit-row">
                    <button
                      type="button"
                      className="us-status-emoji-btn"
                      onClick={() => setStatusEmojiOpen((v) => !v)}
                      aria-label={t("Status Emoji")}
                      aria-expanded={statusEmojiOpen}
                    >
                      {splitStatusEmoji(customStatus).emoji || <Smile size={18} />}
                    </button>
                    <input
                      value={splitStatusEmoji(customStatus).text}
                      onChange={(e) => {
                        const { emoji } = splitStatusEmoji(customStatus);
                        const next = e.target.value;
                        setCustomStatus(emoji ? `${emoji} ${next}`.trim() : next);
                      }}
                      placeholder={t("What's on your mind?")}
                      maxLength={60}
                    />
                  </div>
                  {statusEmojiOpen && (
                    <div className="us-status-emoji-grid" role="listbox" aria-label={t("Status Emoji")}>
                      <button
                        type="button"
                        className={`us-status-emoji-choice ${!splitStatusEmoji(customStatus).emoji ? "active" : ""}`}
                        onClick={() => {
                          setCustomStatus(splitStatusEmoji(customStatus).text);
                          setStatusEmojiOpen(false);
                        }}
                       aria-label={t("None")}>
                        –
                      </button>
                      {STATUS_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className={`us-status-emoji-choice ${splitStatusEmoji(customStatus).emoji === emoji ? "active" : ""}`}
                          onClick={() => {
                            const { text } = splitStatusEmoji(customStatus);
                            setCustomStatus(`${emoji} ${text}`.trim());
                            setStatusEmojiOpen(false);
                          }}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* UI audit #76: the bar only appears with unsaved edits (or the brief
                "Kaydedildi" confirmation), so it never covers Biyografi at rest. */}
            {(profileDirty || profileSaved || savingProfile) && (
            <div className={`us-pe-savebar${profileDirty ? " dirty" : ""}`}>
              <span className="us-pe-savebar-text">
                {profileSaved
                  ? t("Saved")
                  : profileDirty
                    ? t("You have unsaved changes")
                    : t("All changes saved")}
              </span>
              <div className="us-btn-row">
                {profileDirty && (
                  <button
                    type="button"
                    className="us-btn ghost"
                    onClick={handleCancelProfile}
                    disabled={savingProfile}
                  >
                    {t("Cancel")}
                  </button>
                )}
                <button
                  type="button"
                  className={`us-btn primary ${profileSaved ? "success" : ""}`}
                  onClick={handleSaveProfile}
                  disabled={savingProfile || (!profileDirty && !profileSaved)}
                >
                  <Check size={16} />
                  {profileSaved ? t("Saved") : savingProfile ? t("Saving…") : t("Save")}
                </button>
              </div>
            </div>
            )}
          </div>
        );
      }

      case "security":
        if (pkCenter) {
          return (
            <div className="us-tab us-tab-pkc">
              <Suspense fallback={<ConversationListSkeleton count={3} label={t("Loading…")} />}>
                <PasskeyCenter me={me} onBack={() => setPkCenter(false)} onHidden={() => setPkCenter(false)} />
              </Suspense>
            </div>
          );
        }
        return (
          <div className="us-tab">
            <p className="us-lead">{t("Protect your account with email verification, password reset, and two-factor sign-in.")}</p>
            {!emailVerified && (
              <p className="us-inline-notice">{t("Verify your email to protect this account and to turn on two-factor sign-in.")}</p>
            )}

            <section className="us-section">
              <h4 className="us-section-label">{t("Email address")}</h4>
              <div className="us-card us-form">
                <SettingRow
                  icon={Mail}
                  title={emailVerified && me?.email ? me.email : t("Email address")}
                  description={
                    emailVerified && me?.email
                      ? t("Verified, used for sign-in codes and account alerts.")
                      : t("Verify your email to enable two-factor authentication.")
                  }
                >
                  {emailVerified && me?.email && (
                    <div className="us-email-actions">
                      <span className="us-verified-pill">
                        <CheckCircle2 size={13} /> {t("Verified")}
                      </span>
                      {!emailEditing && (
                        <button
                          type="button"
                          className="us-btn ghost sm"
                          onClick={() => {
                            setEmailEditing(true);
                            setEmailDraft("");
                            setEmailStage("idle");
                            setEmailNotice("");
                          }}
                        >
                          {t("authx.email.change")}
                        </button>
                      )}
                    </div>
                  )}
                </SettingRow>

                {(!(emailVerified && me?.email) || emailEditing) && (
                  <div className="us-email-verify-flow">
                    <input
                      type="email"
                      className="us-inline-input"
                      placeholder={emailEditing ? t("authx.email.newPlaceholder") : t("you@example.com")}
                      value={emailDraft}
                      onChange={(e) => setEmailDraft(e.target.value)}
                      disabled={emailStage !== "idle"}
                      autoComplete="email"
                    />
                    {emailStage === "idle" && hasPassword !== false && (
                      <input
                        type="password"
                        className="us-inline-input"
                        placeholder={t("Current password")}
                        value={emailPassword}
                        onChange={(e) => setEmailPassword(e.target.value)}
                        autoComplete="current-password"
                      />
                    )}
                    {emailStage === "idle" ? (
                      <button
                        type="button"
                        className="us-btn primary"
                        onClick={handleSendEmailCode}
                        disabled={emailBusy || !emailDraft.trim() || (hasPassword === true && !emailPassword)}
                      >
                        {emailBusy ? t("Sending…") : t("Send code")}
                      </button>
                    ) : emailStage === "reauth" ? (
                      <>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="us-inline-input us-code-input"
                          placeholder="123456"
                          aria-label={t("authx.email.reauthLabel", { email: emailReauthHint || me?.email || "" })}
                          value={emailReauthCode}
                          onChange={(e) => setEmailReauthCode(e.target.value.replace(/\D/g, ""))}
                        />
                        <button
                          type="button"
                          className="us-btn primary"
                          onClick={handleSendEmailCode}
                          disabled={emailBusy || emailReauthCode.length !== 6}
                        >
                          {emailBusy ? t("Sending…") : t("Continue")}
                        </button>
                      </>
                    ) : (
                      <>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="us-inline-input us-code-input"
                          placeholder="123456"
                          value={emailCode}
                          onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ""))}
                        />
                        <button
                          type="button"
                          className="us-btn primary"
                          onClick={handleVerifyEmailCode}
                          disabled={emailBusy || emailCode.length !== 6}
                        >
                          {emailBusy ? t("Verifying…") : t("Verify")}
                        </button>
                        <button type="button" className="us-link-btn" onClick={handleResendEmailCode} disabled={emailBusy}>
                          {t("Resend code")}
                        </button>
                      </>
                    )}
                    {emailStage !== "idle" && (
                      <button type="button" className="us-link-btn" onClick={handleEditEmailAddress} disabled={emailBusy}>
                        {t("authx.email.changeAddress")}
                      </button>
                    )}
                    {emailEditing && (
                      <button type="button" className="us-link-btn" onClick={handleCancelEmailChange} disabled={emailBusy}>
                        {t("Cancel")}
                      </button>
                    )}
                  </div>
                )}
                {emailNotice && <p className="us-inline-notice">{emailNotice}</p>}
              </div>
            </section>

            <section className="us-section">
              <h4 className="us-section-label">{t("Password")}</h4>
              <div className="us-card us-form">
                <SettingRow
                  icon={KeyRound}
                  title={t("Reset password")}
                  description={t("We’ll email a 6-digit code so you can choose a new password securely.")}
                />

                {pwNoEmail ? (
                  <div className="us-email-verify-flow" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                    <p className="us-inline-notice">
                      {t(
                        "This account doesn’t have an email address, so we can’t send a reset code. Contact support and we’ll help you recover access."
                      )}
                    </p>
                    <a className="us-link-btn" href={`mailto:${pwSupportEmail}`} style={{ width: "fit-content" }}>
                      {pwSupportEmail}
                    </a>
                  </div>
                ) : pwStage === "idle" || pwStage === "done" ? (
                  <div className="us-email-verify-flow is-end">
                    <button
                      type="button"
                      className="us-btn primary"
                      onClick={handleRequestPasswordReset}
                      disabled={pwBusy}
                    >
                      {pwBusy ? t("Sending…") : t("Send reset code")}
                    </button>
                  </div>
                ) : (
                  <div className="us-email-verify-flow" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                    {pwHint && (
                      <p className="us-muted" style={{ margin: 0 }}>
                        {t("Enter the code we sent to {email}", { email: pwHint })}
                      </p>
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      className="us-inline-input us-code-input"
                      placeholder={t("6-digit code")}
                      value={pwCode}
                      onChange={(e) => setPwCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                    <input
                      type="password"
                      className="us-inline-input"
                      placeholder={t("Current password")}
                      value={pwCurrent}
                      onChange={(e) => setPwCurrent(e.target.value)}
                      autoComplete="current-password"
                      maxLength={72}
                    />
                    <input
                      type="password"
                      className="us-inline-input"
                      placeholder={t("New password")}
                      value={pwNew}
                      onChange={(e) => setPwNew(e.target.value)}
                      autoComplete="new-password"
                      maxLength={72}
                    />
                    <PasswordStrength password={pwNew} />
                    <input
                      type="password"
                      className="us-inline-input"
                      placeholder={t("Confirm new password")}
                      value={pwConfirm}
                      onChange={(e) => setPwConfirm(e.target.value)}
                      autoComplete="new-password"
                      maxLength={72}
                    />
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="us-btn primary"
                        onClick={handleConfirmPasswordReset}
                        disabled={pwBusy || pwCode.length !== 6 || !pwNew || !pwConfirm}
                      >
                        {pwBusy ? t("Please wait...") : t("Reset password")}
                      </button>
                      <button type="button" className="us-link-btn" onClick={handleRequestPasswordReset} disabled={pwBusy}>
                        {t("Resend code")}
                      </button>
                      <button
                        type="button"
                        className="us-link-btn"
                        onClick={() => {
                          setPwStage("idle");
                          setPwCode("");
                          setPwNew("");
                          setPwConfirm("");
                          setPwNotice("");
                        }}
                      >
                        {t("Cancel")}
                      </button>
                    </div>
                  </div>
                )}
                {pwNotice && <p className="us-inline-notice">{pwNotice}</p>}
              </div>
            </section>

            <section className="us-section">
              <h4 className="us-section-label">{t("Two-Factor Authentication")}</h4>
              <div className="us-card stack">
                {/* 3.2.0: authenticator app first; the e-mail code stays as the
                    second option while the app is off. */}
                <TwoFactorCard
                  onChanged={refreshMeFromServer}
                  emailRow={(
                    <>
                    <SettingRow
                      icon={Shield}
                      title={t("tfa.emailTitle")}
                      description={
                        emailVerified
                          ? t("Get a sign-in code emailed to you on every new login.")
                          : t("Verify your email above to unlock this.")
                      }
                    >
                      <Toggle
                        value={twoFactorOn}
                        onChange={handleToggle2fa}
                        label={t("tfa.emailTitle")}
                      />
                    </SettingRow>
    
                    <AnimatePresence>
                      {show2faPasswordPrompt && (
                        <motion.div
                          className="us-email-verify-flow"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
                        >
                          {hasPassword !== false && (
                            <p className="us-inline-notice">{t("Enter your password to turn off two-factor authentication.")}</p>
                          )}
                          <div style={{ display: "flex", gap: 8 }}>
                            {hasPassword === false ? (
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                className="us-inline-input us-code-input"
                                placeholder="123456"
                                aria-label={t("Verification code")}
                                value={disable2faPassword}
                                onChange={(e) => setDisable2faPassword(e.target.value.replace(/\D/g, ""))}
                              />
                            ) : (
                              <input
                                type="password"
                                className="us-inline-input"
                                placeholder={t("Password")}
                                autoComplete="current-password"
                                value={disable2faPassword}
                                onChange={(e) => setDisable2faPassword(e.target.value)}
                              />
                            )}
                            <button
                              type="button"
                              className="us-btn primary"
                              onClick={confirmDisable2fa}
                              disabled={twoFaBusy || !disable2faPassword || (hasPassword === false && disable2faPassword.length !== 6)}
                            >
                              {t("Confirm")}
                            </button>
                            <button
                              type="button"
                              className="us-link-btn"
                              onClick={() => { setShow2faPasswordPrompt(false); setDisable2faPassword(""); setTwoFaNotice(""); }}
                            >
                              {t("Cancel")}
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    {twoFaNotice && <p className="us-inline-notice" role="alert">{twoFaNotice}</p>}
                    </>
                  )}
                />
              </div>
            </section>

            {/* Passkeys (owner item 9): an extra way in, the password stays. The row opens
                the control center (draft A). */}
            <PasskeyEntry onOpen={() => setPkCenter(true)} />

            <section className="us-section">
              <div className="us-section-label-row">
                <h4 className="us-section-label">{t("Active sessions")}</h4>
                {sessions.length > 1 && (
                  <button type="button" className="us-link-btn" onClick={handleRevokeOthers}>
                    <LogOut size={12} /> {t("Sign out all other sessions")}
                  </button>
                )}
              </div>
              {sessionNotice && <p className="us-inline-notice">{sessionNotice}</p>}
              <div className="us-card stack">
                {sessionsLoading ? (
                  <ConversationListSkeleton count={3} label={t("Loading…")} />
                ) : sessionsFailed && sessions.length === 0 ? (
                  <div className="us-list-empty" role="alert">
                    <span>{t("uset.security.sessionsFailed")}</span>
                    <button type="button" className="us-btn ghost sm" onClick={loadSessions}>{t("uset.profile.retry")}</button>
                  </div>
                ) : sessions.length === 0 ? (
                  <div className="us-list-empty">{t("No active sessions found.")}</div>
                ) : (
                  sessions.map((session) => (
                    <div className="us-list-row" key={session.id}>
                      <span className="us-row-icon"><Monitor size={16} /></span>
                      <div className="us-row-copy" style={{ flex: 1 }}>
                        <span className="us-row-title">
                          {session.device}
                          {session.current && <em className="us-current-tag"> · {t("This device")}</em>}
                          {session.method === "passkey" && <em className="us-current-tag"> · {t("passkey.settings.sessionMethod")}</em>}
                        </span>
                        <span className="us-row-desc">
                          {session.ip} • {t("Last active")}{" "}
                          {session.lastActiveAt ? formatDate(session.lastActiveAt, locale, { dateStyle: "medium", timeStyle: "short" }) : ""}
                        </span>
                      </div>
                      {!session.current && (
                        <button type="button" className="us-btn ghost sm" onClick={() => handleRevokeSession(session.id)}>
                          {t("End session")}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="us-section">
              <h4 className="us-section-label">{t("Blocked users")}{blockedLoading || blockedFailed ? null : ` (${blockedUsers.length})`}</h4>
              <div className="us-card stack">
                {blockedLoading ? (
                  <ConversationListSkeleton count={3} label={t("Loading…")} />
                ) : blockedFailed && blockedUsers.length === 0 ? (
                  <div className="us-list-empty" role="alert">
                    <span>{t("uset.security.blockedFailed")}</span>
                    <button type="button" className="us-btn ghost sm" onClick={loadBlocked}>{t("uset.profile.retry")}</button>
                  </div>
                ) : blockedUsers.length === 0 ? (
                  <div className="us-list-empty">{t("No blocked users")}</div>
                ) : (
                  blockedUsers.map((user) => (
                    <div className="us-list-row" key={user.id}>
                      <Avatar name={user.username} size={32} user={user} />
                      <span className="us-row-title" style={{ flex: 1 }}>{user.displayName || user.username}</span>
                      <button type="button" className="us-btn ghost sm" onClick={() => handleUnblock(user.id)}>
                        <UserX size={13} /> {t("Unblock")}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>

            <DeleteAccountSection username={me?.username} hasPassword={hasPassword} onDeleted={() => onLogout?.()} />
          </div>
        );

      case "privacy":
        return (
          <PrivacySettingsSection
            activitySection={(
                <section className="us-section">
                  <h4 className="us-section-label">{t("Activity Status")}</h4>
                  <div className="us-card stack">
                    {activity?.isElectron && (
                      <>
                        <SettingRow
                          icon={Monitor}
                          title={t("Game activity")}
                          description={t("Show friends what game you're playing")}
                        >
                          <Toggle
                            value={activity?.settings?.show_game_activity !== false}
                            onChange={(v) => activity?.updateSettings?.({ show_game_activity: v })}
                            label={t("Game activity")}
                          />
                        </SettingRow>
                        <SettingRow
                          icon={MonitorSpeaker}
                          title={t("App activity")}
                          description={t("Show friends what apps you have open")}
                        >
                          <Toggle
                            value={activity?.settings?.show_app_activity !== false}
                            onChange={(v) => activity?.updateSettings?.({ show_app_activity: v })}
                            label={t("App activity")}
                          />
                        </SettingRow>
                        <SettingRow
                          icon={Globe}
                          title={t("Browser activity")}
                          description={t("Show friends when you're browsing the web")}
                        >
                          <Toggle
                            value={activity?.settings?.show_browser === true}
                            onChange={(v) => activity?.updateSettings?.({ show_browser: v })}
                            label={t("Browser activity")}
                          />
                        </SettingRow>
                      </>
                    )}
                    <SettingRow
                      icon={MonitorSpeaker}
                      title={t("Descall usage time")}
                      description={t("Track and show time spent in Descall")}
                    >
                      <Toggle
                        value={activity?.settings?.show_descall_time !== false}
                        onChange={(v) => activity?.updateSettings?.({ show_descall_time: v })}
                        label={t("Descall usage time")}
                      />
                    </SettingRow>
                  </div>
                  {!activity?.isElectron && (
                    <p className="us-row-desc g-activity-footnote">
                      {t("Install the Descall desktop app to share game and app activity automatically.")}
                    </p>
                  )}
                </section>
            )}
          />
        );

      case "shop":
        return (
          <div className="us-tab">
            <Suspense fallback={null}>
              <ShopPanel
                equipped={equipped}
                onEquippedChange={handleEquippedChange}
                balance={me?.descoinBalance || 0}
                me={me}
                onBalanceChange={(next) => {
                  if (typeof next === "number" && me) {
                    onProfileUpdated?.({ ...me, descoinBalance: next });
                  }
                }}
              />
            </Suspense>
          </div>
        );

      case "badges":
        return (
          <Suspense fallback={null}>
            <BadgeSettingsTab me={me} />
          </Suspense>
        );

      case "streaks":
        return (
          <div className="us-tab">
            <Suspense fallback={null}>
              <StreaksPane me={me ? { id: me.id, name: me.display_name || me.displayName || me.username, username: me.username, avatarUrl: me.avatarUrl || me.avatar_url } : null} />
            </Suspense>
          </div>
        );

      case "wallet":
        return (
          <div className="us-tab">
            <Suspense fallback={null}>
              <WalletSettingsTab />
            </Suspense>
          </div>
        );

      case "promo":
        return (
          <Suspense fallback={null}>
            <PromoSettingsTab />
          </Suspense>
        );

      case "premium":
        return (
          <Suspense fallback={null}>
            <PremiumSettingsTab />
          </Suspense>
        );

      case "appearance":
        return (
          <AppearancePane
            layout={isMobile ? "iphone" : isTabletLayout() ? "ipad" : "desktop"}
            ownedThemes={ownedThemes}
            equippedThemeKey={equippedThemeKey}
            onPickBaseTheme={handlePickBaseTheme}
            onPickPremiumTheme={handlePickPremiumTheme}
            onOpenShop={() => openTab("shop")}
          />
        );

      case "notifications":
        return (
          <div className="us-tab g-notif">
            <Suspense fallback={null}>
              <NotifyCenter
                deviceSection={
            <section className="us-section">
              <h4 className="us-section-label">{t("rg3.center.deviceTitle")}</h4>
              <p className="us-lead">{appShell ? t("uset.lead.notificationsApp") : t("Control desktop and browser alerts.")}</p>
              <div className="us-card stack">
                <SettingRow
                  icon={Bell}
                  title={t("Message notifications")}
                  description={t("Private messages, group messages and mentions")}
                >
                  <Toggle
                    value={msgNotifications}
                    onChange={setMsgNotifications}
                    label={t("Message notifications")}
                  />
                </SettingRow>
                {iosPush && iosPushPermission && iosPushPermission !== "granted" && (
                  <SettingRow
                    icon={AlertTriangle}
                    title={t("iPhone notifications are off")}
                    description={
                      iosPushPermission === "denied"
                        ? t("Turn them on in iPhone Settings → Descall → Notifications.")
                        : t("Allow notifications to get messages while Descall is closed.")
                    }
                  >
                    {iosPushPermission === "prompt" && (
                      <button type="button" className="us-btn primary" onClick={handleIosPushAllow}>
                        {t("Allow")}
                      </button>
                    )}
                  </SettingRow>
                )}
                <SettingRow
                  icon={Mic}
                  title={t("Call notifications")}
                  description={t("Incoming voice and video calls")}
                >
                  <Toggle
                    value={callNotifications}
                    onChange={setCallNotifications}
                    label={t("Call notifications")}
                  />
                </SettingRow>
                <SettingRow
                  icon={AtSign}
                  title={t("msg4.notify.mentionSetting")}
                  description={t("msg4.notify.mentionSettingDesc")}
                >
                  <Toggle
                    value={mentionNotifications}
                    onChange={setMentionNotifications}
                    label={t("msg4.notify.mentionSetting")}
                  />
                </SettingRow>
                <SettingRow
                  icon={Eye}
                  title={t("msg4.notify.previewSetting")}
                  description={previewError || t("msg5.preview.settingDesc")}
                >
                  <Toggle
                    value={notificationPreviews}
                    onChange={changeNotificationPreviews}
                    label={t("msg4.notify.previewSetting")}
                  />
                </SettingRow>
                <SettingRow
                  icon={Mail}
                  title={t("msg5.reengage.email")}
                  description={t("msg5.reengage.emailDesc")}
                >
                  <Toggle
                    value={emailNotify}
                    onChange={(next) => changeReengagePref("email", next)}
                    label={t("msg5.reengage.email")}
                    disabled={reengageLoad !== "ready"}
                  />
                </SettingRow>
              </div>
              {reengageLoad === "failed" ? (
                <p className="us-row-desc" role="alert" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span>{t("uset.notify.loadFailed")}</span>
                  <button type="button" className="us-btn" onClick={() => setReengageNonce((n) => n + 1)}>
                    {t("uset.profile.retry")}
                  </button>
                </p>
              ) : null}
              <p className="us-row-desc g-activity-footnote">{t("msg4.notify.perChatHint")}</p>
            </section>
                }
              />
            </Suspense>
          </div>
        );

      case "desktop":
        return <DesktopUpdatePane />;

      case "shortcuts":
        return <VoiceShortcutsPane />;

      case "licenses":
        return (
          <div className="us-tab">
            <p className="us-lead">{t("settings.licensesDesc")}</p>
            <section className="us-section">
              {/* One grouped card, rows split by hairlines (same card as every settings page). */}
              <div className="us-card licenses-list">
                <div className="licenses-item">
                  <strong>Twemoji</strong>
                  {t("Flag graphics: Twemoji, © Twitter, Inc. and other contributors, licensed under CC-BY 4.0.")}{" "}
                  <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer noopener">
                    creativecommons.org/licenses/by/4.0
                  </a>
                </div>
                <div className="licenses-item">
                  <strong>country-flag-emoji-polyfill</strong>
                  {t("Flag font subset: country-flag-emoji-polyfill, MIT licence.")}
                </div>
                <div className="licenses-item">
                  <strong>Inter</strong>
                  {t("Interface font: Inter, SIL Open Font License 1.1.")}
                </div>
                <div className="licenses-item">
                  <strong>Lucide</strong>
                  {t("Icons: Lucide, ISC licence.")}
                </div>
              </div>
            </section>
          </div>
        );

      case "language":
        return (
          <div className="us-tab">
            <p className="us-lead">{t("settings.languageDesc")}</p>
            <section className="us-section">
              <h4 className="us-section-label">{t("settings.appLanguage")}</h4>
              {/* One grouped list (name, native name, check on the selected row), like iOS. */}
              <div className="us-card stack us-lang-list" role="radiogroup" aria-label={t("settings.appLanguage")}>
                {locales.map((opt) => {
                  const selected = locale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="us-row g-privacy-link"
                      onClick={() => setLocale(opt.id)}
                    >
                      <span className="us-row-copy">
                        <span className="us-row-title">{languageLabel(opt.id, locale)}</span>
                        <span className="us-row-desc">{opt.nativeLabel}</span>
                      </span>
                      {selected ? <Check size={18} className="us-lang-check" /> : null}
                    </button>
                  );
                })}
              </div>
              <p className="us-row-desc" style={{ marginTop: 14 }}>
                {t("settings.autoDetectHint")}{" "}
                ({t("Detected from your device")}: {languageLabel(deviceDefault, locale)})
              </p>
            </section>
          </div>
        );

      case "voice":
        return (
          <div className="us-tab">
            <p className="us-lead">{appShell ? t("uset.lead.voiceApp") : t("Pick the devices used for calls on this browser.")}</p>
            <section className="us-section">
              <div className="us-card us-form">
                <label className="us-field">
                  <span><Mic size={13} /> {t("Microphone")}</span>
                  <select value={selectedAudioIn} onChange={(e) => setSelectedAudioIn(e.target.value)}>
                    <option value="">{t("System default")}</option>
                    {audioInputs.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Microphone ${d.deviceId.slice(0, 6)}`}
                      </option>
                    ))}
                  </select>
                </label>
                {IOS_NATIVE ? (
                  // iPhone app: WKWebView lists no outputs; the native router does (earpiece / speaker / Bluetooth).
                  <IosCallOutputField />
                ) : (
                  <label className="us-field">
                    <span><Headphones size={13} /> {t("Speaker")}</span>
                    <select value={selectedAudioOut} onChange={(e) => setSelectedAudioOut(e.target.value)}>
                      <option value="">{t("System default")}</option>
                      {audioOutputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Speaker ${d.deviceId.slice(0, 6)}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="us-field">
                  <span><Camera size={13} /> {t("Camera")}</span>
                  <select value={selectedVideoIn} onChange={(e) => setSelectedVideoIn(e.target.value)}>
                    <option value="">{t("System default")}</option>
                    {videoInputs.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Camera ${d.deviceId.slice(0, 6)}`}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="us-btn ghost" onClick={refreshDevices}>
                  <RefreshCw size={14} /> {t("Refresh devices")}
                </button>
              </div>
            </section>

            <section className="us-section">
              <h4 className="us-section-label">{t("Noise suppression")}</h4>
              <div className="us-card stack">
                <SettingRow
                  icon={Waveform}
                  title={t("AI noise suppression")}
                  description={t("Cleans up keyboard, fan and background noise.")}
                >
                  <div className="us-btn-row">
                    {[
                      ["off", "Noise: off"],
                      ["on", "Noise: on"],
                      ["strong", "Noise: strong"],
                    ].map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`us-btn ${voiceProfile.noiseMode === mode ? "primary" : "ghost"}`}
                        onClick={() => patchVoice({ noiseMode: mode })}
                      >
                        {t(label)}
                      </button>
                    ))}
                  </div>
                </SettingRow>
                {/* UI audit #38: a plain status line aligned with the row text; the
                    engine name stays out of the copy (hover title only). */}
                {voiceProfile.noiseMode !== "off" ? (
                  <p className="us-row-desc us-row-status" title={noiseEngine || undefined}>
                    {noiseEngine ? t("Noise suppression is on") : t("Ready")}
                  </p>
                ) : null}
                <SettingRow
                  icon={Headphones}
                  title={t("Echo cancellation")}
                  description={t("Removes echo from speakers. Leave this on unless you are using headphones and the processing sounds hollow.")}
                >
                  <Toggle
                    value={voiceProfile.echoCancellation !== false}
                    onChange={(value) => patchVoice({ echoCancellation: value })}
                    label={t("Echo cancellation")}
                  />
                </SettingRow>
                <SettingRow
                  icon={Volume2}
                  title={t("Auto gain control")}
                  description={t("Keeps your voice at an even level.")}
                >
                  <Toggle
                    value={voiceProfile.autoGainControl !== false}
                    onChange={(value) => patchVoice({ autoGainControl: value })}
                    label={t("Auto gain control")}
                  />
                </SettingRow>
                <label className="us-field us-field-inset">
                  <span>{t("Input sensitivity")}</span>
                  <RangeSlider
                    min={0}
                    max={100}
                    value={Number(voiceProfile.inputSensitivity) || 0}
                    onChange={(value) => patchVoice({ inputSensitivity: Math.round(value) })}
                    label={t("Input sensitivity")}
                    valueText={`${Math.round(Number(voiceProfile.inputSensitivity) || 0)}%`}
                  />
                </label>
                <p className="us-row-desc us-field-inset-hint">
                  {t("Raise this if people miss quiet speech. Lower it if background noise lights the ring.")}
                </p>
              </div>
            </section>

            <JoinSoundSettings SettingRow={SettingRow} Toggle={Toggle} />

            <section className="us-section">
              <h4 className="us-section-label">{t("Microphone test")}</h4>
              <div className="us-card us-mic-test">
                <div className="us-mic-bar">
                  <div
                    className="us-mic-fill"
                    style={{ width: `${Math.min((micTestLevel * 100) / 255, 100)}%` }}
                  />
                </div>
                <SettingRow
                  icon={Headphones}
                  title={t("Hear yourself")}
                  description={t("Plays your mic back while the test is running. Use headphones.")}
                >
                  <Toggle value={hearYourself} onChange={setHearYourself} label={t("Hear yourself")} />
                </SettingRow>
                <div className="us-btn-row">
                  {!micTesting ? (
                    <button type="button" className="us-btn primary" onClick={startMicTest}>
                      <Mic size={14} /> {t("Test mic")}
                    </button>
                  ) : (
                    <button type="button" className="us-btn ghost" onClick={stopMicTest}>
                      {t("Stop")}
                    </button>
                  )}
                </div>
              </div>
            </section>

            {electronApp ? (
              <section className="us-section">
                <h4 className="us-section-label">{t("Push-to-talk")}</h4>
                <div className="us-card stack">
                  <SettingRow
                    icon={Mic}
                    title={t("Push-to-talk")}
                    description={t("Hold the key to talk while Descall is focused.")}
                  >
                    <Toggle
                      value={Boolean(voiceProfile.pushToTalk)}
                      onChange={(value) => patchVoice({ pushToTalk: value })}
                      label={t("Push-to-talk")}
                    />
                  </SettingRow>
                  {voiceProfile.pushToTalk ? (
                    <label className="us-field">
                      <span>{t("Push-to-talk key")}</span>
                      <select
                        value={voiceProfile.pttAccelerator}
                        onChange={(event) => patchVoice({ pttAccelerator: event.target.value })}
                      >
                        {PTT_ACCELERATORS.map((item) => (
                          <option key={item.id} value={item.id}>{item.label}</option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>
              </section>
            ) : null}
            {/* The old Ses Efektleri tab (owner, 29 Nov 2026): its two switches live here now. */}
            <section className="us-section" data-testid="voice-app-sounds">
              <h4 className="us-section-label">{t("settings.soundEffects")}</h4>
              <div className="us-card stack">
                <SettingRow
                  icon={Bell}
                  title={t("Message sounds")}
                  description={t("Play a sound when a new message arrives")}
                >
                  <Toggle value={msgSounds} onChange={handleMsgSounds} label={t("Message sounds")} />
                </SettingRow>
                <SettingRow
                  icon={Volume2}
                  title={t("Call sounds")}
                  description={t("Ring and call connection sounds")}
                >
                  <Toggle value={callSounds} onChange={handleCallSounds} label={t("Call sounds")} />
                </SettingRow>
              </div>
            </section>
          </div>
        );

      default:
        return null;
    }
  };

  const panelRef = useRef(null);
  const menuPaneRef = useRef(null);
  const detailPaneRef = useRef(null);
  // Desktop dialog: focus starts on the selected section, Tab stays inside, the app
  // behind is inert, focus goes back to the opener on close (WCAG 2.4.3).
  useModalFocus(true, panelRef, {
    enabled: !isMobile,
    initialFocus: () => panelRef.current?.querySelector(".s3-row.sel"),
  });

  // iOS edge swipe-back. Section → menu runs the header ‹ (backToMenu) with the
  // live menu sliding in underneath; on the menu itself it runs the same close
  // as the ✕ and the app underneath is the previous screen.
  useEdgeSwipeBack({
    enabled: isMobile && mobileDetail,
    onBack: backToMenu,
    surfaceRef: detailPaneRef,
    underlayRef: menuPaneRef,
    priority: 30,
  });
  // Device safe-area changes the header's real height. Pin the wallet to that
  // measured bottom so a Dynamic Island inset cannot open a gap under it.
  useLayoutEffect(() => {
    const main = detailPaneRef.current;
    if (!glassShell || !isMobile || activeTab !== "shop" || !mobileDetail || !main) return undefined;
    const header = main.querySelector(".us-main-header");
    if (!header) return undefined;
    const apply = () => {
      const h = Math.round(header.getBoundingClientRect().height);
      if (h > 0) main.style.setProperty("--g-shop-header-h", `${h}px`);
    };
    apply();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(apply) : null;
    ro?.observe(header);
    return () => {
      ro?.disconnect();
      main.style.removeProperty("--g-shop-header-h");
    };
  }, [glassShell, isMobile, activeTab, mobileDetail]);
  // Every close (Escape, ✕, a click on the dim, the swipe back) goes through one request:
  // unsaved profile edits ask first instead of vanishing (lib/settingsClose.js).
  // Only edits made in the Profil tab during this visit count (a draft that lags a status
  // changed elsewhere must not make every close ask).
  const profileVisitedRef = useRef(false);
  if (activeTab === "profile") profileVisitedRef.current = true;
  const profileDirtyNow = profileVisitedRef.current && profileDraftDirty({ displayName, bio, customStatus }, me);
  const closeAskingRef = useRef(false);
  const requestClose = useCallback(async () => {
    if (closeAskingRef.current) return;
    if (profileDirtyNow) {
      closeAskingRef.current = true;
      try {
        const discard = await confirmAction({
          title: t("uset.unsaved.title"),
          message: t("uset.unsaved.body"),
          confirmLabel: t("uset.unsaved.discard"),
          cancelLabel: t("uset.unsaved.keep"),
          danger: true,
        });
        if (!discard) return;
      } finally {
        closeAskingRef.current = false;
      }
    }
    onClose?.();
  }, [profileDirtyNow, onClose, t]);
  // Settings owns its Escape. A dialog or overlay above it (username change, a confirm, the
  // crop, the media picker, the badge vault) takes the key first and Settings stays open.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (nestedOverlayOpen(panelRef.current)) return;
      e.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);
  useEdgeSwipeBack({
    // With unsaved edits the swipe is off: the ✕ asks before closing instead.
    enabled: isMobile && !mobileDetail && !profileDirtyNow,
    onBack: requestClose,
    surfaceRef: panelRef,
    getUnderlay: settingsUnderlay,
    // Same dim as the sheet backdrop so the hand-over is seamless.
    dimOpacity: 0.45,
    // AnimatePresence plays the sheet exit after close, keep it hidden until it unmounts.
    persistUntilUnmount: true,
    priority: 20,
  });

  const handleShellClick = (e) => {
    // Close only on the Settings backdrop itself. Layers portaled to <body> (the photo /
    // banner picker, the crop dialog, the username modal) still bubble their React clicks
    // up here; a click on their own backdrop closes them and must not close Settings too.
    if (!shellClickClosesSettings(e, panelRef.current)) return;
    requestClose();
  };

  const desktopFade = reduceMotion
    ? { duration: 0.1, ease: "linear" }
    : { duration: 0.18, ease: "easeOut" };
  const shellVariants = isMobile
    ? {
        // Mobile sheet: dim backdrop in parallel with the slide-up panel
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
        },
        exit: {
          opacity: 0,
          transition: { duration: 0.18, ease: [0.4, 0, 1, 1], delay: 0.04 },
        },
      }
    : {
        // Desktop: the dim fades in and out together with the card. It used to
        // run first ("beforeChildren": ~200 ms of dark, empty window before the
        // card) and last ("afterChildren": the window stayed dark after the
        // card was gone), with a curve that reached 50% in one frame, so the
        // whole window read as a hard flash to black on open and close.
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: desktopFade },
        exit: { opacity: 0, transition: desktopFade },
      };

  // Mobile: full-screen sheet from the bottom (clearly visible).
  // Desktop: centered card scale + rise (a plain fade with reduced motion).
  const panelVariants = isMobile
    ? {
        hidden: { y: "100%" },
        visible: {
          y: 0,
          transition: { type: "spring", stiffness: 420, damping: 36, mass: 0.9 },
        },
        exit: {
          y: "100%",
          transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
        },
      }
    : reduceMotion
    ? {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: desktopFade },
        exit: { opacity: 0, transition: desktopFade },
      }
    : {
        hidden: { opacity: 0, scale: 0.92, y: 24 },
        visible: {
          opacity: 1,
          scale: 1,
          y: 0,
          transition: { type: "spring", stiffness: 380, damping: 30, mass: 0.85 },
        },
        exit: {
          opacity: 0,
          scale: 0.96,
          y: 14,
          transition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
        },
      };

  return (
    <motion.div
      ref={ref}
      className={`user-settings-shell ${isMobile ? "is-mobile" : "is-desktop"}${glassShell && isMobile ? " g-settings" : ""}${glassShell && isMobile && !mobileDetail ? " g-settings-menu" : ""}`}
      variants={shellVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      onClick={handleShellClick}
    >
    <motion.div
      ref={panelRef}
      className={`user-settings ${isMobile ? "is-mobile" : "is-desktop"}${!isMobile && activeTab === "shop" ? " is-shop-open" : ""}${glassShell && isMobile ? " g-settings" : ""}${glassShell && isMobile && activeTab === "shop" && mobileDetail ? " g-shop-open" : ""}${glassProfileEdit ? " g-profile-edit" : ""}${!isMobile ? ` s3-shell${isTabletLayout() ? " s3-tablet" : ""}` : ""}${activeTab === "appearance" && (!isMobile || mobileDetail) ? " s3-tab-v3" : ""}${activeTab === "security" && pkCenter ? " is-pk-center" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={t("settings.title")}
      variants={panelVariants}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Sidebar / mobile menu */}
      {!isMobile ? (
      <aside ref={menuPaneRef} className="us-sidebar s3 s3-side visible">
        <div className="s3-side-pad" aria-hidden="true" />
        <div className="s3-side-scroll">
          <SettingsProfileCard
            me={me}
            avatarUrl={avatarUrl}
            status={myStatus}
            isAdmin={isUserAdmin(me)}
            size={64}
            onOpen={() => openTab("overview")}
            onEdit={() => openTab("profile")}
          />
          <nav aria-label={t("Settings sections")}>
            {navGroups.map((group) => (
              <div key={group.label} className="s3-side-group">
                <div className="s3-sec">{group.label}</div>
                <div className="s3-group">
                  {group.items.map((item) => {
                    const [icon, color] = S3_NAV_TILES[item.id] || ["settings", "gray"];
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`s3-row${active ? " sel" : ""}`}
                        data-nav={item.id}
                        aria-current={active ? "page" : undefined}
                        onClick={() => openTab(item.id)}
                      >
                        <span className={`s3-ico c-${color}`} aria-hidden="true">
                          {item.id === "premium" ? <PremiumGlyph plan="plus" mono size={18} /> : <S3Glyph name={icon} size={18} stroke={2.1} />}
                        </span>
                        <span className="lab">
                          <b>{item.label}</b>
                        </span>
                        {item.id === "promo" && promoUnseen ? (
                          <span role="img" className="s3-count tnum" aria-label={promoUnseen === 1 ? t("promo.navWaitingOne") : t("promo.navWaiting", { n: promoUnseen })}>{promoUnseen}</span>
                        ) : null}
                        {item.id === "language" ? <span className="val">{getLocaleMeta(locale)?.name || locale}</span> : null}
                        {active ? null : <S3Chevron />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
          <div className="s3-group s3-side-out">
            <button type="button" className="s3-row noico tone-red center" onClick={handleLogoutClick}>
              <span className="lab">
                <b>{t("settings.logOut")}</b>
              </span>
            </button>
          </div>
        </div>
      </aside>
      ) : (
      <aside ref={menuPaneRef} className={`us-sidebar ${showMenu ? "visible" : "hidden"}`}>
        <div className="us-sidebar-top">
          <div className="us-sidebar-brand">
            <div>
              <h2>{t("Settings")}</h2>
              <p>{t("Manage your Descall account")}</p>
            </div>
            {isMobile && (
              <button type="button" className={`us-icon-btn${glassShell ? " g-settings-close" : ""}`} onClick={requestClose} aria-label={t("Close")}>
                <X size={20} />
              </button>
            )}
          </div>

          <SettingsProfileCard
            me={me}
            avatarUrl={avatarUrl}
            status={myStatus}
            isAdmin={isUserAdmin(me)}
            size={72}
            variant="ios"
            onOpen={() => openTab("overview")}
            onEdit={() => openTab("profile")}
          />
        </div>

        <nav className="us-nav" aria-label={t("Settings sections")}>
          {navGroups.map((group) => (
            <div key={group.label} className="us-nav-group">
              <div className="us-nav-group-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id && (!isMobile || mobileDetail);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`us-nav-item ${active ? "active" : ""}`}
                    data-nav={item.id}
                    onClick={() => openTab(item.id)}
                  >
                    {(() => {
                      const [glyph, color] = S3_NAV_TILES[item.id] || [];
                      return glyph ? (
                        <span className="us-nav-ico" style={{ background: S3_TILE_HEX[color] || S3_TILE_HEX.gray, color: "#fff" }}>
                          {item.id === "premium" ? <PremiumGlyph plan="plus" mono size={18} /> : <S3Glyph name={glyph} size={18} stroke={2.1} />}
                        </span>
                      ) : (
                        <span className="us-nav-ico">
                          <Icon size={18} />
                        </span>
                      );
                    })()}
                    <span className="us-nav-copy">
                      <span className="us-nav-label">{item.label}</span>
                      {isMobile && <span className={`us-nav-hint${item.id === "promo" && promoCount ? " is-promo-new" : ""}`}>{item.id === "promo" && promoCount ? (promoCount === 1 ? t("promo.navWaitingOne") : t("promo.navWaiting", { n: promoCount })) : item.hint}</span>}
                    </span>
                    {item.id === "promo" && promoUnseen ? <span role="img" className="us-nav-count tnum" aria-label={promoUnseen === 1 ? t("promo.navWaitingOne") : t("promo.navWaiting", { n: promoUnseen })}>{promoUnseen}</span> : null}
                    {isMobile && glassShell && item.id === "language" ? (
                      <span className="us-nav-value">{getLocaleMeta(locale)?.name || locale}</span>
                    ) : isMobile ? (
                      <ChevronRight size={16} className="us-chevron" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="us-sidebar-foot">
          <button type="button" className="us-logout" onClick={handleLogoutClick}>
            <LogOut size={16} />
            {t("settings.logOut")}
          </button>
        </div>
      </aside>
      )}

      {/* Detail pane */}
      <section ref={detailPaneRef} className={`us-main ${showDetail ? "visible" : "hidden"}`}>
        {/* UI audit #152: desktop keeps the same left-aligned page title as every
            other settings page; only the phone sheet uses the centred nav bar. */}
        {activeTab === "appearance" && isMobile ? (
          <>
            <header className="us-main-header s3-nav">
              <span className="l">
                {isMobile ? (
                  <button type="button" className="s3-back" onClick={backToMenu}>
                    <S3Glyph name="chevl" size={22} stroke={2.4} />
                    <span>{t("Settings")}</span>
                  </button>
                ) : null}
              </span>
              <h3 className="t">{tabTitles[activeTab]}</h3>
              <span className="r" />
            </header>
          </>
        ) : (
        <header className="us-main-header">
          {glassProfileEdit ? (
            <button type="button" className="g-profile-cancel" onClick={backToMenu}>
              {t("Cancel")}
            </button>
          ) : isMobile ? (
            /* UI audit #46: every subpage uses the same iOS "‹ Ayarlar" text back
               as Görünüm, not a filled circle on some pages. */
            <button type="button" className="s3-back us-text-back" onClick={backToMenu} aria-label={t("Back")}>
              <S3Glyph name="chevl" size={22} stroke={2.4} />
              <span>{t("Settings")}</span>
            </button>
          ) : (
            <div className="us-main-heading">
              <h3>{tabTitles[activeTab]}</h3>
            </div>
          )}
          {isMobile && <h3 className="us-mobile-title">{tabTitles[activeTab]}</h3>}
          {glassProfileEdit ? (
            <button
              type="button"
              className="g-profile-save"
              onClick={handleSaveProfile}
              disabled={savingProfile}
            >
              {savingProfile ? t("Saving…") : profileSaved ? t("Saved") : t("Save")}
            </button>
          ) : (
            <button type="button" className={`us-icon-btn${glassShell && isMobile ? " g-settings-close" : ""}`} onClick={requestClose} aria-label={t("Close settings")}>
              <X size={20} />
            </button>
          )}
        </header>
        )}

        {glassShell && isMobile && activeTab === "shop" && mobileDetail ? (
          <div className="g-shop-chrome" />
        ) : null}

        <div className="us-main-body">
          {/* The pane never waits for an animation to finish before it shows the tab (owner
              report Dec 2026: on iPhone, Seri ve görevler / Cüzdan / Mağaza / Descall+ stayed
              blank). It used AnimatePresence mode="wait" with an opacity exit: while animations
              were paused (another app's picture in picture, app idle) the old tab's exit never
              completed, so the new tab never mounted. Now the keyed pane mounts at once and only
              slides in (transform, no opacity), so a paused animation can never hide it. */}
          <div key={activeTab} className="us-main-scroll us-pane-in">
              {/* UI audit #40 / #152: Hesabım and Görünüm get the same left-aligned
                  page title as every other desktop settings page. */}
              {!isMobile && !(activeTab === "security" && pkCenter) && (
                <h3 className="us-page-title">{tabTitles[activeTab]}</h3>
              )}
              <ErrorBoundary scope="pane" resetKey={activeTab}>
                {renderTab()}
              </ErrorBoundary>
          </div>
        </div>
      </section>
    </motion.div>
    <AnimatePresence>
      {avatarCropSrc ? (
        <ImageCropModal
          key="avatar-crop"
          imageSrc={avatarCropSrc}
          aspect={1}
          cropShape="round"
          title={t("Adjust profile photo")}
          confirmLabel={t("Save photo")}
          outputMimeType="image/jpeg"
          outputFileName="avatar.jpg"
          maxOutputSize={1024}
          onCancel={() => setAvatarCropSrc("")}
          onConfirm={persistAvatarFile}
        />
      ) : null}
      {bannerCropSrc ? (
        <ImageCropModal
          key="banner-crop"
          imageSrc={bannerCropSrc}
          aspect={3}
          cropShape="rect"
          title={t("Adjust banner")}
          confirmLabel={t("Save banner")}
          outputMimeType="image/jpeg"
          outputFileName="banner.jpg"
          maxOutputSize={1500}
          onCancel={() => setBannerCropSrc("")}
          onConfirm={persistBannerFile}
        />
      ) : null}
      {mediaPicker ? (
        <ProfileMediaPicker
          key="profile-media-picker"
          initialTarget={mediaPicker}
          isMobile={isMobile}
          user={me}
          displayName={displayName}
          avatarUrl={avatarUrl || me?.avatarUrl || ""}
          bannerUrl={effectiveBannerUrl || ""}
          onClose={closeMediaPicker}
          onSave={savePickedMedia}
        />
      ) : null}
      {usernameModalOpen && !usernameLocked ? (
        <UsernameChangeModal
          key="username-change"
          currentUsername={me?.username || ""}
          onClose={() => setUsernameModalOpen(false)}
          onChanged={handleUsernameChanged}
        />
      ) : null}
    </AnimatePresence>
    </motion.div>
  );
});

export default UserPanel;
