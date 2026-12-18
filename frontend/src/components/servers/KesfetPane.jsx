import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Badge, Check, Flame, Frown, Loader2, LogIn, Search, Sparkles, Users, Zap } from "../ui/Icon.jsx";
import { useLocale, useT } from "../../context/LocaleContext";
import { discoverPublicServers, joinPublicServer } from "../../api/servers";
import { serverDisplayDescription, serverDisplayName } from "../../lib/serverL10n.js";
import { cssUrl } from "../../lib/cssUrl";
import {
  KESFET_DEFAULT_SORT, KESFET_PAGE, KESFET_SORTS, coverUrl, formatCount, isSearchShortcut, memberCount, mergePage,
  normalizeSort, paneState, summaryLine,
} from "../../lib/kesfet.js";
import { ServerIcon } from "./ServerIcon";
import "../../styles/kesfet.css";

const SORT_ICONS = { flame: Flame, sparkle: Sparkles, lightning: Zap };

/**
 * Sunucuya katıl > Keşfet, draft A "Kart vitrini" (docs/design/kesfet/draft-a-*.png).
 * variant "desk": inside the desktop JoinServerModal (search + sort chips on one row, count
 * line, two-column cards, Ctrl K). variant "hub": the phone / tablet hub page (chips under the
 * search, one column, no count line). Same data and rules (lib/kesfet.js) in both.
 */
export default function KesfetPane({ variant = "desk", onJoined, onUseInvite, onBusyChange }) {
  const t = useT();
  const { locale } = useLocale();
  const hub = variant === "hub";
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(KESFET_DEFAULT_SORT);
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [nextOffset, setNextOffset] = useState(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [joiningId, setJoiningId] = useState(null);
  const [joinError, setJoinError] = useState("");
  const [reload, setReload] = useState(0);
  const inputRef = useRef(null);
  const seq = useRef(0);

  useEffect(() => { onBusyChange?.(Boolean(joiningId)); }, [joiningId, onBusyChange]);

  useEffect(() => {
    const id = ++seq.current;
    const query = q.trim();
    setLoading(true);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const data = await discoverPublicServers({ q: query || undefined, limit: KESFET_PAGE, sort: normalizeSort(sort) });
        if (id !== seq.current) return;
        setList(data?.servers || []);
        setNextOffset(data?.nextOffset ?? null);
      } catch (err) {
        if (id !== seq.current) return;
        setList([]);
        setNextOffset(null);
        setError(err?.message || t("kesfet.errorTitle"));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, query ? 280 : 0);
    return () => clearTimeout(timer);
  }, [q, sort, reload, t]);

  const loadMore = useCallback(async () => {
    if (nextOffset == null || moreBusy) return;
    const id = seq.current;
    setMoreBusy(true);
    try {
      const data = await discoverPublicServers({ q: q.trim() || undefined, limit: KESFET_PAGE, sort: normalizeSort(sort), offset: nextOffset });
      if (id !== seq.current) return;
      setList((prev) => mergePage(prev, data?.servers || []));
      setNextOffset(data?.nextOffset ?? null);
    } catch (err) {
      if (id === seq.current) setJoinError(err?.message || t("kesfet.errorTitle"));
    } finally {
      setMoreBusy(false);
    }
  }, [nextOffset, moreBusy, q, sort, t]);

  // Ctrl K / Cmd K focuses the search while the pane is open (desktop only).
  useEffect(() => {
    if (hub) return undefined;
    const onKey = (e) => {
      if (!isSearchShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
      inputRef.current?.focus();
      inputRef.current?.select?.();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [hub]);

  const act = async (s) => {
    if (joiningId) return;
    if (s.isMember) { onJoined?.(s); return; }
    setJoiningId(s.id);
    setJoinError("");
    try {
      const data = await joinPublicServer(s.id);
      onJoined?.(data?.server || s);
    } catch (err) {
      setJoinError(err?.message || t("Failed to join server"));
      setJoiningId(null);
    }
  };

  const state = paneState({ loading, error, list, query: q });
  const line = summaryLine({ loading, query: q, count: list.length, hasMore: nextOffset != null, sort });
  const lineText = `${t(line.key, line.vars)}${line.subKey ? ` · ${t(line.subKey)}` : ""}`;

  const searchBox = (
    <label className="ksf-search">
      <Search size={16} />
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("kesfet.search")}
        aria-label={t("kesfet.searchLabel")}
        enterKeyHint="search"
      />
      {!hub ? <kbd>{t("kesfet.kbd")}</kbd> : null}
    </label>
  );
  const chips = (
    <div className="ksf-chips" role="radiogroup" aria-label={t("kesfet.sortLabel")}>
      {KESFET_SORTS.map((s) => {
        const on = normalizeSort(sort) === s.key;
        const Ico = SORT_ICONS[s.icon];
        return (
          <button key={s.key} type="button" role="radio" aria-checked={on} className={`ksf-chip${on ? " on" : ""}`} onClick={() => setSort(s.key)} data-sort={s.key}>
            <Ico size={13} weight={on ? "fill" : "regular"} />
            {t(s.label)}
          </button>
        );
      })}
    </div>
  );

  let body;
  if (state === "loading") {
    body = (
      <div className="ksf-grid" role="status" aria-busy="true" aria-label={t("kesfet.loading")}>
        {Array.from({ length: hub ? 3 : 4 }, (_, i) => (
          <div key={i} className="ksf-card is-skel" aria-hidden="true">
            <div className="ksf-ban ksf-sk" />
            <div className="ksf-body">
              <div className="ksf-top"><div className="ksf-ico ksf-sk-ico"><div className="ksf-sk" /></div></div>
              <div className="ksf-sk" style={{ height: 14, width: "60%", margin: "10px 0 8px" }} />
              <div className="ksf-sk" style={{ height: 11, width: "90%", marginBottom: 6 }} />
              <div className="ksf-sk" style={{ height: 11, width: "70%" }} />
              <div className="ksf-foot"><div className="ksf-sk" style={{ height: 12, width: 70 }} /><div className="ksf-sk" style={{ height: 34, width: 64, borderRadius: 10, marginLeft: "auto" }} /></div>
            </div>
          </div>
        ))}
      </div>
    );
  } else if (state === "list") {
    body = (
      <>
        <div className="ksf-grid">
          {list.map((s) => {
            const cover = coverUrl(s);
            const n = formatCount(memberCount(s), locale);
            const busy = joiningId === s.id;
            const desc = s.description ? serverDisplayDescription(s) : "";
            return (
              <article key={s.id} className="ksf-card" aria-label={t("kesfet.cardLabel", { name: serverDisplayName(s), n })} data-server-id={s.id}>
                <div className={`ksf-ban${cover ? "" : " is-none"}`} style={cover ? { backgroundImage: cssUrl(cover) } : undefined} />
                <div className="ksf-body">
                  <div className="ksf-top">
                    <div className="ksf-ico"><ServerIcon server={s} className="ksf-ico-img" fallbackClassName="ksf-ico-fb" /></div>
                    <div className="ksf-pills">
                      {s.isMember ? <span className="ksf-pill is-mem"><Check size={10} weight="bold" />{t("kesfet.member")}</span> : null}
                      {s.communityEnabled ? <span className="ksf-pill"><Badge size={10} weight="fill" />{t("kesfet.community")}</span> : null}
                    </div>
                  </div>
                  <div className="ksf-name" title={serverDisplayName(s)}>{serverDisplayName(s)}</div>
                  <div className="ksf-desc">{desc}</div>
                  <div className="ksf-foot">
                    <span className="ksf-meta"><Users size={13} />{t("kesfet.members", { n })}</span>
                    {s.isMember ? (
                      <button type="button" className="ksf-btn is-ghost" onClick={() => act(s)} disabled={Boolean(joiningId)}>
                        {t("kesfet.open")}<ArrowRight size={13} weight="bold" />
                      </button>
                    ) : (
                      <button type="button" className={`ksf-btn${busy ? " is-busy" : ""}`} onClick={() => act(s)} disabled={Boolean(joiningId)} aria-busy={busy || undefined}>
                        {busy ? <><Loader2 size={14} weight="bold" className="ksf-spin" />{t("kesfet.joining")}</> : t("kesfet.join")}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {nextOffset != null ? (
          <div className="ksf-more">
            <button type="button" className="ksf-btn is-ghost" onClick={loadMore} disabled={moreBusy}>
              {moreBusy ? <Loader2 size={14} weight="bold" className="ksf-spin" /> : <ArrowDown size={14} weight="bold" />}
              {moreBusy ? t("kesfet.loading") : t("kesfet.more")}
            </button>
          </div>
        ) : null}
      </>
    );
  } else {
    const noResults = state === "no-results";
    const failed = state === "error";
    body = (
      <div className="ksf-empty" role="status">
        <div className="ksf-empty-ico"><Frown size={30} /></div>
        <div className="ksf-empty-title">
          {failed ? t("kesfet.errorTitle") : noResults ? t("kesfet.noResultsTitle", { q: q.trim() }) : t("kesfet.emptyTitle")}
        </div>
        <div className="ksf-empty-sub">{failed ? error : noResults ? t("kesfet.noResultsSub") : t("kesfet.emptySub")}</div>
        <div className="ksf-empty-actions">
          {failed ? <button type="button" className="ksf-btn" onClick={() => setReload((n) => n + 1)}>{t("kesfet.retry")}</button> : null}
          {noResults ? <button type="button" className="ksf-btn is-ghost" onClick={() => { setQ(""); inputRef.current?.focus(); }}>{t("kesfet.clearSearch")}</button> : null}
          {(noResults || state === "empty") && onUseInvite ? (
            <button type="button" className="ksf-btn" onClick={onUseInvite}><LogIn size={14} weight="bold" />{t("kesfet.useInvite")}</button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className={`ksf ${hub ? "is-hub" : "is-desk"}`} data-state={state}>
      {hub ? (
        <>
          <div className="ksf-tool">{searchBox}</div>
          <div className="ksf-tool is-chips">{chips}</div>
        </>
      ) : (
        <>
          <div className="ksf-tool">{searchBox}{chips}</div>
          <div className="ksf-line">{lineText}</div>
        </>
      )}
      {joinError ? <p className="ksf-err" role="alert">{joinError}</p> : null}
      <div className={`ksf-scroll${state === "list" ? " is-list" : ""}`}>{body}</div>
    </div>
  );
}
