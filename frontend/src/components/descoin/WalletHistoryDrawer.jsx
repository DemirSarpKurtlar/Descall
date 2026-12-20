/*
 * Wallet history (Cüzdan geçmişi): right-side drawer on desktop, bottom sheet on narrow
 * screens. GET /api/shop/ledger, newest first; call earnings are one receipt row per call
 * (ledger rows carry meta.callSession / meta.receipt). Opened from the end-of-call summary
 * at that call's receipt, which is highlighted and scrolled into view, and from
 * Settings › Cüzdan ve kazanç.
 *
 * Dec 2026 (owner screenshots, Tauri, pink theme): the drawer starts under the desktop title
 * bar (styles/call-coin-summary.css), follows the theme (glass on the --g-* palette, opaque
 * under a11y-solid / gd-lite / reduced transparency and in the desktop apps), groups rows by
 * day in themed grouped cards, and every ledger kind has its own icon (lib/walletLedgerKinds.js).
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLocale, useT } from "../../context/LocaleContext";
import { formatNumber, formatRelativeDay, formatTime } from "../../i18n/format.js";
import { groupWalletEntries } from "../../lib/callCoinPrefs.js";
import { groupWalletDays, walletRowKind } from "../../lib/walletLedgerKinds.js";
import {
  ArrowRightLeft,
  Bug,
  CalendarCheck,
  CircleSlash,
  Coins,
  Crown,
  Flame,
  Gift,
  HandWaving,
  Heart,
  History,
  ListChecks,
  MessageCircle,
  Mic,
  Package,
  Phone,
  PhoneIncoming,
  RefreshCw,
  Rocket,
  RotateCcw,
  Scale,
  ScreenShare,
  Send,
  ShieldCheck,
  ShieldWarning,
  ShoppingBag,
  Sparkle,
  Ticket,
  Trophy,
  Undo2,
  UserMinus,
  UserPlus,
  UsersThree,
  Volume2,
  Wallet,
  X,
} from "../ui/Icon.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import OverlayPortal from "../ui/OverlayPortal";

const ICONS = {
  ArrowRightLeft,
  Bug,
  CalendarCheck,
  CircleSlash,
  Coins,
  Crown,
  Flame,
  Gift,
  HandWaving,
  Heart,
  History,
  ListChecks,
  MessageCircle,
  Mic,
  Package,
  Phone,
  PhoneIncoming,
  RefreshCw,
  Rocket,
  RotateCcw,
  Scale,
  ScreenShare,
  Send,
  ShieldCheck,
  ShieldWarning,
  ShoppingBag,
  Sparkle,
  Ticket,
  Trophy,
  Undo2,
  UserMinus,
  UserPlus,
  UsersThree,
  Volume2,
};

export default function WalletHistoryDrawer({ open, receipt = null, sessionId = null, onClose, load, entries: given, now }) {
  const t = useT();
  const { locale } = useLocale();
  const titleId = useId();
  const subId = useId();
  const [state, setState] = useState({ status: given ? "ready" : "loading", rows: given ? groupWalletEntries(given) : [] });
  const listRef = useRef(null);
  const drawerRef = useRef(null);
  // Focus lands on the drawer itself (no ring: it is not a control), Tab stays inside,
  // focus returns to the opener.
  useModalFocus(open, drawerRef, { initialFocus: drawerRef });

  const fetchRows = useCallback(async () => {
    if (given) return;
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const fn = load || (await import("../../api/shop.js")).getDesCoinLedger;
      const res = await fn(200);
      setState({ status: "ready", rows: groupWalletEntries(res?.entries || []) });
    } catch {
      setState({ status: "error", rows: [] });
    }
  }, [given, load]);

  useEffect(() => {
    if (open) fetchRows();
  }, [open, fetchRows]);

  useEffect(() => {
    if (!open || state.status !== "ready") return;
    const el = listRef.current?.querySelector(".ccw-row.is-hit");
    el?.scrollIntoView?.({ block: "center" });
  }, [open, state.status]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  const fmt = (n) => formatNumber(Math.abs(Math.round(Number(n) || 0)), locale);
  const clock = (iso) => (iso ? formatTime(new Date(iso), locale) : "");
  const days = state.status === "ready" ? groupWalletDays(state.rows) : [];

  return (
    <OverlayPortal>
      <div className="ccw-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
        <aside className="ccw-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={subId} tabIndex={-1} ref={drawerRef}>
          <header className="ccw-hd">
            <span className="ccw-hd-ic" aria-hidden="true">
              <Wallet size={20} weight="fill" />
            </span>
            <div className="ccw-hd-t">
              <h2 id={titleId}>{t("coinpop.wallet.title")}</h2>
              <p id={subId}>{t("coinpop.wallet.sub")}</p>
            </div>
            <button type="button" className="ccw-x" onClick={onClose} aria-label={t("coinpop.close")}>
              <X size={16} weight="bold" />
            </button>
          </header>
          <div className="ccw-list" ref={listRef}>
            {state.status === "loading" ? (
              <div className="ccw-skel" role="status" aria-busy="true" aria-label={t("coinpop.wallet.loading")}>
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} className="ccw-skel-row">
                    <i />
                    <b />
                  </span>
                ))}
              </div>
            ) : null}
            {state.status === "error" ? (
              <div className="ccw-empty" role="alert">
                <span className="ccw-empty-ic" aria-hidden="true">
                  <Wallet size={22} />
                </span>
                <p>{t("coinpop.wallet.error")}</p>
                <button type="button" className="ccw-retry" onClick={fetchRows}>
                  {t("coinpop.wallet.retry")}
                </button>
              </div>
            ) : null}
            {state.status === "ready" && !state.rows.length ? (
              <div className="ccw-empty">
                <span className="ccw-empty-ic" aria-hidden="true">
                  <Coins size={22} />
                </span>
                <p>{t("coinpop.wallet.empty")}</p>
              </div>
            ) : null}
            {days.map((day) => (
              <section key={day.key || "none"} className="ccw-day">
                {day.at ? <h3 className="ccw-day-hd">{formatRelativeDay(day.at, locale, { now })}</h3> : null}
                <ul className="ccw-group">
                  {day.rows.map((r) => {
                    const hit = r.kind === "call" && ((sessionId && r.id === sessionId) || (receipt && r.receipt === receipt));
                    const plus = r.amount >= 0;
                    const kind = walletRowKind(r);
                    const Glyph = ICONS[kind.icon] || Coins;
                    const sub =
                      r.kind === "call"
                        ? r.voice && r.screen
                          ? t("coinpop.wallet.callSub", { v: fmt(r.voice), s: fmt(r.screen) })
                          : r.screen
                            ? t("coinpop.wallet.callSubScreen", { s: fmt(r.screen) })
                            : t("coinpop.wallet.callSubVoice", { v: fmt(r.voice) })
                        : null;
                    const detail = [r.kind === "call" && r.receipt ? t("coinpop.foot.receiptShort", { id: r.receipt }) : null, sub].filter(Boolean).join(" · ");
                    return (
                      <li
                        key={`${r.kind}:${r.id}`}
                        className={`ccw-row tone-${kind.tone}${hit ? " is-hit" : ""}`}
                        aria-current={hit ? "true" : undefined}
                        data-kind={r.kind === "call" ? "call" : r.shop2 ? `shop2:${r.shop2}` : r.reason}
                        data-icon={kind.icon}
                      >
                        <span className="ccw-ic" aria-hidden="true">
                          <Glyph size={17} />
                        </span>
                        <span className="ccw-t">
                          <span className="ccw-title">
                            <b>{t(kind.labelKey)}</b>
                            {hit ? <span className="ccw-chip">{t("coinpop.wallet.highlight")}</span> : null}
                          </span>
                          {detail ? <small className="ccw-sub">{detail}</small> : null}
                          <small className="ccw-when">{clock(r.at)}</small>
                        </span>
                        <span className="ccw-amt">
                          <em className={plus ? "is-in" : "is-out"}>
                            {plus ? "+" : "-"}
                            {fmt(r.amount)}
                          </em>
                          {r.balanceAfter != null ? <small>{t("coinpop.wallet.balanceAfter", { n: fmt(r.balanceAfter) })}</small> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </aside>
      </div>
    </OverlayPortal>
  );
}
