/**
 * Server Settings desk (server menu v2, owner pick draft A "Discord'a en yakın",
 * docs/design/server-menu-v2/draft-a.*): desktop / web / Electron. One full-window view
 * with the grouped left menu from lib/serverSettingsNav.js and the page on the right.
 *
 * The right pane shows the existing server forms in their `embedded` mode (no scrim, no
 * close; Escape and focus belong to the desk): Genel Bakış / Etkileşim = ServerSettingsModal,
 * Roller = ServerRolesModal (roles v2 page, blocks leaving while it has unsaved edits), Topluluk / Keşif / Özel bağlantı / Güvenlik =
 * ServerCommunityModal (each page shows only its own section; one instance, so drafts
 * stay while you switch between them), Kurallar = the rules
 * screening editor (rules/RulesSettings.jsx RulesSettingsPane), Davetler =
 * ServerInviteModal, Denetim kaydı / Yasaklar = ServerModerationModal. Action pages
 * (Emoji ve çıkartmalar, Google'da göster, Sahipliği devret, Sunucuyu sil) call
 * `onAction(kind)`; the sidebar runs the same code it ran before. Permissions come only
 * from the nav model (same gates as before the move).
 */
import { Suspense, lazy, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  ArrowRightLeft, Ban, BookOpen, Compass, Globe, Hash, Link2, ScrollText, Search, Settings, Shield, ShieldCheck,
  Smile, Trash2, UserPlus, Users, X, Zap,
} from "../../ui/Icon.jsx";
import { useT } from "../../../context/LocaleContext";
import useEscapeClose from "../../../hooks/useEscapeClose";
import { leaveBlocked } from "../../../lib/unsavedGuard";
import useModalFocus from "../../../hooks/useModalFocus";
import { desktopPaneOf, settingsGroupsFor, settingsPage } from "../../../lib/serverSettingsNav.js";
import { serverDisplayName } from "../../../lib/serverL10n.js";
import { userTextLang } from "../../../lib/userTextLang";
import ServerSettingsModal from "../ServerSettingsModal";
import ServerRolesModal from "../ServerRolesModal";
import ServerCommunityModal from "../ServerCommunityModal";
import ServerModerationModal from "../ServerModerationModal";
import ServerInviteModal from "../ServerInviteModal";
import { OwnershipTransferModal } from "../OwnershipTransfer";
import "../../../styles/server-menu-v2.css";

// Kurallar (rules screening editor) loads with the page, like the stand-alone rules desk did.
const PublicPageDesk = lazy(() => import("../publicPage/PublicPageDesk"));
const ServerDeletePane = lazy(() => import("./ServerDeletePane.jsx"));
const ServerExpressionsPanel = lazy(() => import("../expressions/ServerExpressionsPanel.jsx"));
const RulesSettingsPane = lazy(() => import("../rules/RulesSettings.jsx").then((m) => ({ default: m.RulesSettingsPane })));

const NAV_ICONS = {
  settings: Settings,
  roles: Shield,
  emoji: Smile,
  channel: Hash,
  engagement: Zap,
  globe: Globe,
  rules: BookOpen,
  compass: Compass,
  search: Search,
  link: Link2,
  members: Users,
  invite: UserPlus,
  shieldCheck: ShieldCheck,
  audit: ScrollText,
  ban: Ban,
  transfer: ArrowRightLeft,
  delete: Trash2,
};

function prefersReducedMotion() {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      || document.documentElement.classList.contains("reduce-motion");
  } catch {
    return false;
  }
}

export default function ServerSettingsDesk({
  server,
  page,
  onPage,
  onClose,
  onAction,
  onServerUpdated,
  onRolesChanged,
  onTransferred,
  onDeleteServer,
  stacked = false,
}) {
  const t = useT();
  const rootRef = useRef(null);
  const paneRef = useRef(null);
  const groups = useMemo(() => settingsGroupsFor(server, "desktop"), [server]);
  const current = settingsPage(page);
  const pane = desktopPaneOf(page);
  const anchor = current?.desktop?.anchor || null;

  // A page with unsaved edits (Roller, roles v2) keeps the desk open: its bar shakes instead.
  const guardedClose = () => {
    if (leaveBlocked("close")) return;
    onClose?.();
  };
  useEscapeClose(guardedClose, { enabled: !stacked });
  useModalFocus(!stacked, rootRef, { allowTextFocus: false });

  // Pages that share a form (Topluluk / Kurallar / Keşif / ...) scroll to their part of it.
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const behavior = prefersReducedMotion() ? "auto" : "smooth";
    if (!anchor) {
      el.scrollTo?.({ top: 0, behavior: "auto" });
      return;
    }
    const raf = requestAnimationFrame(() => {
      const target = el.querySelector(`[data-smv2-anchor="${anchor}"]`);
      if (!target) return;
      const top = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 16;
      el.scrollTo?.({ top: Math.max(0, top), behavior });
      target.classList.add("smv2-flash");
      setTimeout(() => target.classList.remove("smv2-flash"), 1200);
    });
    return () => cancelAnimationFrame(raf);
  }, [page, anchor]);

  const pick = (p) => {
    if (p.id !== page && leaveBlocked("page")) return;
    if (p.desktop?.action) {
      onAction?.(p.desktop.action, p);
      return;
    }
    onPage?.(p.id);
  };

  const renderPane = () => {
    if (!server) return null;
    const [embed, tab] = String(pane || "").split(":");
    if (embed === "overview") {
      return (
        <ServerSettingsModal
          embedded
          server={server}
          stacked={stacked}
          onClose={onClose}
          onServerUpdated={onServerUpdated}
          onRequestTransfer={() => onPage?.("tr")}
          onRequestDelete={() => onPage?.("del")}
        />
      );
    }
    if (embed === "roles") return <ServerRolesModal embedded server={server} onClose={onClose} onRolesChanged={onRolesChanged} />;
    if (embed === "community") {
      return (
        <ServerCommunityModal
          embedded
          section={current?.desktop?.section || null}
          server={server}
          onClose={onClose}
          onServerUpdated={onServerUpdated}
          onOpenRules={() => onPage?.("ru")}
          onOpenPublicPage={() => onPage?.("pub")}
        />
      );
    }
    if (embed === "rules") {
      return (
        <Suspense fallback={<div className="rsc-loading" aria-busy="true" />}>
          <RulesSettingsPane server={server} onServerUpdated={onServerUpdated} />
        </Suspense>
      );
    }
    if (embed === "invites") return <ServerInviteModal embedded server={server} onClose={onClose} onServerUpdated={onServerUpdated} />;
    if (embed === "expressions") {
      // Emoji and stickers stay inside Server Settings (owner report: the row used to close
      // the settings and open the side panel next to the chat).
      return (
        <Suspense fallback={null}>
          <ServerExpressionsPanel embedded server={server} onClose={onClose} />
        </Suspense>
      );
    }
    if (embed === "publicPage") {
      return (
        <Suspense fallback={null}>
          <PublicPageDesk server={server} mode="embedded" onClose={onClose} />
        </Suspense>
      );
    }
    if (embed === "transfer") {
      return (
        <OwnershipTransferModal
          embedded
          server={server}
          onClose={() => onPage?.("ov")}
          onTransferred={(info) => onTransferred?.({ ...info, server })}
        />
      );
    }
    if (embed === "delete") {
      return (
        <Suspense fallback={null}>
          <ServerDeletePane server={server} onCancel={() => onPage?.("ov")} onDelete={(name, password) => onDeleteServer?.(server, name, password)} />
        </Suspense>
      );
    }
    if (embed === "moderation") return <ServerModerationModal embedded server={server} initialTab={tab || "bans"} onClose={onClose} />;
    return null;
  };

  if (typeof document === "undefined") return null;
  const name = serverDisplayName(server);

  return createPortal(
    <motion.div
      className={`smv2-desk-scrim${stacked ? " is-stacked-under" : ""}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
    >
      <motion.div
        ref={rootRef}
        className="smv2-desk"
        role="dialog"
        aria-modal="true"
        aria-label={t("smv2.title")}
        data-testid="smv2-desk"
        tabIndex={-1}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 10 }}
        transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <nav className="smv2-nav" aria-label={t("smv2.navLabel")}>
          <div className="smv2-nav-scroll">
            {groups.map((g, gi) => (
              <div key={g.id} className={`smv2-nav-group is-${g.id}`}>
                {g.id === "danger" ? <div className="smv2-nav-sep" role="separator" /> : null}
                {g.label ? (
                  <div className="smv2-nav-label" lang={gi === 0 ? userTextLang(name) : undefined}>
                    {gi === 0 && g.id === "server" ? name : t(g.label)}
                  </div>
                ) : null}
                {g.pages.map((p) => {
                  const Icon = NAV_ICONS[p.icon] || Settings;
                  const on = p.id === page;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`smv2-nav-item${on ? " is-on" : ""}${p.danger ? " is-danger" : ""}`}
                      aria-current={on ? "page" : undefined}
                      data-smv2-page={p.id}
                      onClick={() => pick(p)}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>{t(p.label)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </nav>
        <section className="smv2-pane" ref={paneRef} aria-labelledby="smv2-pane-title">
          <div className={`smv2-pane-inner${pane === "publicPage" ? " is-wide" : pane === "roles" ? " is-roles" : ""}`}>
            <h2 id="smv2-pane-title" className={`smv2-pane-title${pane === "publicPage" || pane === "transfer" ? " is-hidden" : ""}`}>{current ? t(current.label) : t("smv2.title")}</h2>
            <div className={`smv2-pane-body is-${String(pane || "").replace(":", "-")}`}>{renderPane()}</div>
          </div>
        </section>
        <div className="smv2-close">
          <button type="button" className="smv2-close-btn" onClick={guardedClose} aria-label={t("smv2.close")} data-testid="smv2-close">
            <X size={18} />
          </button>
          <span aria-hidden="true">{t("smv2.esc")}</span>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
}
