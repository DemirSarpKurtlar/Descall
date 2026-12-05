import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ban, ChevronLeft, ChevronRight, Coins, FolderSearch, Gift, Mail, MoreHorizontal, RefreshCw, Search, Timer, UserX, Users } from "../ui/Icon.jsx";
import { adminFetch } from "../../api/adminHttp";
import { Avatar } from "../ui/Avatar";
import RippleButton from "../ui/RippleButton";
import { SkeletonLine } from "../ui/Skeleton";
import { useLocale } from "../../context/LocaleContext";
import { formatAppDateTime, formatTimeAgo, intlLocaleTag } from "../../lib/datetime";
import { useAdminPerms } from "./dossier/adminPerms.js";
import DossierMenu from "./dossier/DossierMenu.jsx";
import { UserActionHost } from "./dossier/UserActionDialogs.jsx";
import { rowMenuItems } from "./dossier/dossierModel.js";
import "../../styles/admin-dossier.css";

const ROW_ICONS = { open: FolderSearch, wallet: Coins, timeout: Timer, ban: Ban, kick: UserX, gift: Gift };

/** "⋯" on a row: the same dialogs as the user file (Kullanıcı dosyası quick actions). */
function RowMenu({ user, items, onPick }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  if (!items.length) return null;
  return (
    <>
      <button
        type="button"
        ref={ref}
        className={`dir-more${open ? " is-open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("dossier.rowMenu", { user: `@${user.username}` })}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        data-testid={`dir-more-${user.id}`}
      >
        <MoreHorizontal size={18} />
      </button>
      <DossierMenu
        open={open}
        anchorRef={ref}
        onClose={() => setOpen(false)}
        label={t("dossier.rowMenu", { user: `@${user.username}` })}
        width={230}
        testId="dir-row-menu"
        items={items.map((id) => ({
          id,
          label: t(`dossier.row_${id}`),
          icon: ROW_ICONS[id],
          danger: id === "ban",
          onSelect: () => onPick(id),
        }))}
      />
    </>
  );
}

const FILTERS = [
  { id: "all", label: "admin.directoryFilterAll" },
  { id: "online", label: "admin.directoryOnline" },
  { id: "admin", label: "admin.directoryAdmins" },
  { id: "banned", label: "admin.directoryBanned" },
  { id: "timeout", label: "admin.directoryTimeout" },
  { id: "new", label: "admin.directoryNew" },
  { id: "deleting", label: "admin.directoryDeleting" },
];

function presenceLabel(status, t) {
  if (status === "idle") return t("Idle");
  if (status === "dnd") return t("Do Not Disturb");
  if (status === "invisible") return t("Invisible");
  if (status === "offline") return t("Offline");
  return t("Online Now");
}

function formatCount(value, locale) {
  return new Intl.NumberFormat(intlLocaleTag(locale)).format(Number(value) || 0);
}

function providerLabel(provider) {
  if (provider === "google") return "Google";
  if (provider === "apple") return "Apple";
  return "";
}

export default function AdminUserDirectory({ onOpenPerson }) {
  const { t, locale } = useLocale();
  const perms = useAdminPerms();
  const rowItems = useMemo(() => rowMenuItems(perms).filter((id) => id !== "open" || onOpenPerson), [perms, onOpenPerson]);
  const [quick, setQuick] = useState(null);
  const [quickNote, setQuickNote] = useState(null);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const queryRef = useRef("");
  useEffect(() => {
    const handle = setTimeout(() => {
      const next = draft.trim();
      if (next === queryRef.current) return;
      queryRef.current = next;
      setQuery(next);
      setPage(0);
    }, 220);
    return () => clearTimeout(handle);
  }, [draft]);

  // Only the latest request may write: a slow answer for an older search
  // ("al") must not replace the list of a newer one ("ali").
  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "40",
        sort,
        filter,
      });
      if (query) params.set("q", query);
      const next = await adminFetch(`/directory?${params.toString()}`);
      if (seq !== loadSeqRef.current) return;
      setData(next);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err?.message || t("admin.directoryLoadError"));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [page, sort, filter, query, t]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const summary = data?.summary || {};
  const users = data?.users || [];
  const filtered = Number(data?.filtered) || 0;
  const pages = Math.max(1, Number(data?.pages) || 1);
  const from = filtered === 0 ? 0 : page * 40 + 1;
  const to = Math.min(filtered, page * 40 + users.length);
  const total = Number(summary.total ?? data?.total) || 0;

  const pickFilter = (id) => {
    setFilter(id);
    setPage(0);
  };

  const stats = [
    { id: "online", label: t("admin.directoryOnline"), value: summary.online },
    { id: "admin", label: t("admin.directoryAdmins"), value: summary.admins },
    { id: "banned", label: t("admin.directoryBanned"), value: summary.banned },
    { id: "timeout", label: t("admin.directoryTimeout"), value: summary.timeouts },
    { id: "new", label: t("admin.directoryNew"), value: summary.fresh },
    { id: "deleting", label: t("admin.directoryDeleting"), value: summary.deleting },
  ];

  return (
    <section className="admin-section admin-section-full user-directory">
      <div className="dir-hero">
        <div>
          <p className="dir-kicker">
            <Users size={14} />
            {t("admin.users")}
          </p>
          <h2 className="dir-total">{loading && !data ? <SkeletonLine width={120} height={42} /> : formatCount(total, locale)}</h2>
          <p className="muted">{t("admin.directorySubtitle")}</p>
        </div>
        <RippleButton type="button" onClick={() => load()} disabled={loading} className="refresh-btn">
          <RefreshCw size={16} className={loading ? "spin" : ""} />
          {t("common.refresh")}
        </RippleButton>
      </div>

      <div className="dir-stats" role="tablist" aria-label={t("admin.users")}>
        {stats.map((stat) => (
          <button
            key={stat.id}
            type="button"
            role="tab"
            aria-selected={filter === stat.id}
            className={`dir-stat${filter === stat.id ? " is-on" : ""}`}
            onClick={() => pickFilter(filter === stat.id ? "all" : stat.id)}
          >
            <span>{stat.label}</span>
            <strong>{data ? formatCount(stat.value, locale) : "—"}</strong>
          </button>
        ))}
      </div>

      <div className="dir-tools">
        <label className="dir-search">
          <Search size={16} />
          <input
            className="admin-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("admin.directorySearch")}
            aria-label={t("admin.directorySearch")}
          />
        </label>
        <div className="dir-filters">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dir-chip${filter === item.id ? " is-on" : ""}`}
              onClick={() => pickFilter(item.id)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <label className="dir-sort">
          <span>{t("admin.directorySort")}</span>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(0);
            }}
          >
            <option value="name">{t("admin.directorySortName")}</option>
            <option value="newest">{t("admin.directorySortNewest")}</option>
            <option value="seen">{t("admin.directorySortSeen")}</option>
          </select>
        </label>
      </div>

      {error ? (
        <div className="admin-error-banner">
          <span>{error}</span>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="dir-list" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="dir-row is-skeleton">
              <SkeletonLine width={44} height={44} />
              <SkeletonLine width="70%" />
            </div>
          ))}
        </div>
      ) : null}

      {data && users.length === 0 ? (
        <div className="dir-empty">
          <Users size={28} />
          <h3>{t("admin.directoryEmptyTitle")}</h3>
          <p>{t("admin.directoryEmptyBody")}</p>
        </div>
      ) : null}

      {users.length > 0 ? (
        <ol className={`dir-list${loading ? " is-loading" : ""}`}>
          {users.map((user) => {
            const name = user.displayName || user.username || "—";
            const provider = providerLabel(user.provider);
            const seen = user.lastSeen
              ? formatTimeAgo(user.lastSeen, t, undefined, locale) || formatAppDateTime(user.lastSeen, locale)
              : t("admin.directoryNever");
            return (
              <li key={user.id} className={rowItems.length ? "dir-li has-more" : "dir-li"}>
                <button type="button" className="dir-row" onClick={() => onOpenPerson?.(user.id)}>
                  <span className={`dir-avatar${user.isOnline ? " is-on" : ""}`}>
                    <Avatar
                      name={name}
                      size={44}
                      animate="never"
                      user={{ avatarUrl: user.avatarUrl, username: user.username }}
                    />
                    <i className={`dir-dot is-${user.status || "offline"}`} />
                  </span>
                  <span className="dir-id">
                    <strong>{name}</strong>
                    <em>@{user.username}</em>
                  </span>
                  <span className="dir-mail">
                    <Mail size={13} />
                    {user.email || "—"}
                  </span>
                  <span className="dir-badges">
                    {user.isOnline ? <i className={`is-${user.status || "online"}`}>{presenceLabel(user.status, t)}</i> : null}
                    {user.isAdmin ? <i className="is-admin">{t("admin.adminBadge")}</i> : null}
                    {user.banned ? <i className="is-ban">{t("admin.directoryBanned")}</i> : null}
                    {user.timedOut ? <i className="is-time">{t("admin.directoryTimeout")}</i> : null}
                    {user.pendingDeletion ? <i className="is-del">{t("admin.directoryPendingDelete")}</i> : null}
                    {user.twoFactor ? <i>2FA</i> : null}
                    {provider ? <i>{provider}</i> : null}
                  </span>
                  <span className="dir-when">
                    <b>{t("admin.directoryJoined")}</b>
                    <small>{user.createdAt ? formatAppDateTime(user.createdAt, locale) : "—"}</small>
                  </span>
                  <span className="dir-when">
                    <b>{t("admin.directoryLastSeen")}</b>
                    <small>{seen}</small>
                  </span>
                  <ChevronRight size={16} className="dir-chevron" />
                </button>
                <RowMenu
                  user={user}
                  items={rowItems}
                  onPick={(id) => {
                    if (id === "open") onOpenPerson?.(user.id);
                    else setQuick({ id, user: { id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl, isAdmin: Boolean(user.isAdmin) } });
                  }}
                />
              </li>
            );
          })}
        </ol>
      ) : null}

      {quickNote ? (
        <div className="dsr-toast" role="status">
          <span>{quickNote}</span>
        </div>
      ) : null}
      {quick ? (
        <UserActionHost
          action={quick.id}
          user={quick.user}
          can={perms.can}
          onClose={() => setQuick(null)}
          onDone={(message) => {
            setQuick(null);
            setQuickNote(message);
            setTimeout(() => setQuickNote(null), 5000);
            load().catch(() => {});
          }}
        />
      ) : null}

      {data ? (
        <div className="dir-pager">
          <span>{t("admin.directoryRange", { from: formatCount(from, locale), to: formatCount(to, locale), total: formatCount(filtered, locale) })}</span>
          <div>
            <button type="button" onClick={() => setPage((n) => Math.max(0, n - 1))} disabled={page <= 0 || loading} aria-label={t("admin.directoryPrev")}>
              <ChevronLeft size={16} />
            </button>
            <em>{page + 1} / {pages}</em>
            <button type="button" onClick={() => setPage((n) => n + 1)} disabled={page + 1 >= pages || loading} aria-label={t("admin.directoryNext")}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
