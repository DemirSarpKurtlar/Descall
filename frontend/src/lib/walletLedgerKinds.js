/*
 * Wallet history (Cüzdan geçmişi) rows: label, icon and tone per ledger kind, and the
 * day sections of the drawer. Pure, shared by components/descoin/WalletHistoryDrawer.jsx
 * and its selftest. Every reason the DesCoin ledger can hold (the CHECK list of
 * supabase/migrations/20261125f_descoin_ledger_reasons.sql plus the *_REASON constants of
 * backend/lib) has its own label key and its own icon; anything else is "other" (Coins).
 *
 * Icons are names of components/ui/Icon.jsx exports (Phosphor). Tones:
 *   earn   activity earnings (talking, screen share, messages, calls)   green
 *   reward rewards and gifts (daily, streaks, invites, promo codes)     gold
 *   plus   Descall+                                                     violet
 *   team   from the Descall team (grants, bug bounty, corrections)      brand
 *   back   money coming back (refunds, recalled gifts)                  brand
 *   spend  spending (shop, gifts sent, streak restore)                  neutral
 *   loss   a reward taken back                                          red
 */

export const WALLET_REASON_KINDS = Object.freeze({
  voice_activity: { icon: "Mic", tone: "earn" },
  screenshare_activity: { icon: "ScreenShare", tone: "earn" },
  message_activity: { icon: "MessageCircle", tone: "earn" },
  winback_call: { icon: "PhoneIncoming", tone: "earn" },
  daily_claim: { icon: "Gift", tone: "reward" },
  streak_bonus: { icon: "CalendarCheck", tone: "reward" },
  reengage_task: { icon: "ListChecks", tone: "reward" },
  onboarding_reward: { icon: "Rocket", tone: "reward" },
  referral_invite: { icon: "UserPlus", tone: "reward" },
  referral_welcome: { icon: "HandWaving", tone: "reward" },
  referral_milestone: { icon: "Trophy", tone: "reward" },
  promo: { icon: "Ticket", tone: "reward" },
  winback_gift: { icon: "Heart", tone: "reward" },
  dm_streak_milestone: { icon: "Flame", tone: "reward" },
  daily_wheel: { icon: "Sparkle", tone: "reward" },
  premium_gift: { icon: "Crown", tone: "plus" },
  admin_grant: { icon: "ShieldCheck", tone: "team" },
  bug_bounty: { icon: "Bug", tone: "team" },
  reconcile_adjust: { icon: "Scale", tone: "team" },
  shop_refund: { icon: "RotateCcw", tone: "back" },
  shop_purchase: { icon: "ShoppingBag", tone: "spend" },
  dm_streak_restore: { icon: "History", tone: "spend" },
  admin_revoke: { icon: "ShieldWarning", tone: "loss" },
  referral_revoke: { icon: "UserMinus", tone: "loss" },
  bug_bounty_revoke: { icon: "CircleSlash", tone: "loss" },
});

/* Market 2.0 rows (lib/callCoinPrefs.js shop2Kind) read better with their own icon. */
export const WALLET_SHOP2_KINDS = Object.freeze({
  gift: { icon: "Send", tone: "spend" },
  refresh: { icon: "RefreshCw", tone: "spend" },
  giftRecall: { icon: "Undo2", tone: "back" },
  giftOverlap: { icon: "ArrowRightLeft", tone: "back" },
  setRecall: { icon: "Package", tone: "back" },
});

/* A grouped call receipt (one row per call): DM, group call or server voice channel. */
export const WALLET_CALL_ICONS = Object.freeze({ dm: "Phone", group: "UsersThree", server: "Volume2" });

const OTHER = Object.freeze({ icon: "Coins", tone: "reward" });

/**
 * Label key, icon and tone of one row of lib/callCoinPrefs.js groupWalletEntries().
 * Spending of an unknown reason reads neutral, never gold.
 */
export function walletRowKind(row) {
  if (!row || typeof row !== "object") return { labelKey: "coinpop.wallet.reason.other", ...OTHER };
  if (row.kind === "call") {
    return { labelKey: "coinpop.wallet.call", icon: WALLET_CALL_ICONS[row.context] || WALLET_CALL_ICONS.dm, tone: "earn" };
  }
  if (row.shop2 && WALLET_SHOP2_KINDS[row.shop2]) {
    return { labelKey: `coinpop.wallet.shop2.${row.shop2}`, ...WALLET_SHOP2_KINDS[row.shop2] };
  }
  const known = Object.prototype.hasOwnProperty.call(WALLET_REASON_KINDS, row.reason) ? WALLET_REASON_KINDS[row.reason] : null;
  if (known) return { labelKey: `coinpop.wallet.reason.${row.reason}`, ...known };
  const out = Number(row.amount) < 0;
  return { labelKey: "coinpop.wallet.reason.other", icon: OTHER.icon, tone: out ? "spend" : OTHER.tone };
}

/** Local calendar day of an ISO time ("2026-12-13"), "" when missing. */
export function walletDayKey(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Consecutive rows of the same local day become one section, newest first (the ledger
 * order is kept). Rows without a time go into a section with key "".
 */
export function groupWalletDays(rows = []) {
  const out = [];
  for (const r of rows || []) {
    const key = walletDayKey(r?.at);
    const last = out[out.length - 1];
    if (last && last.key === key) last.rows.push(r);
    else out.push({ key, at: r?.at || null, rows: [r] });
  }
  return out;
}
