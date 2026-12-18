/* Roles v2 · İzinler tab: grouped single column (draft A) with B's search and "3 / 6 açık". */
import { useEffect, useMemo, useRef } from "react";
import { Crown, Eraser, Search, Users, AlertTriangle, Info, Lock } from "../../ui/Icon.jsx";
import { countOn, groupKeys, permDesc, permName, searchPermissionKeys } from "../../../lib/permissionCatalog";
import { GroupHead, PermText, Switch } from "./permUi";

const FIND_KEYS = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘ F" : "Ctrl F";

export default function PermissionList({
  t,
  keys,
  draft,
  base,
  isEveryone,
  fromEveryone,
  lockReason,
  editable,
  query,
  onQuery,
  onToggle,
  onClear,
  active,
}) {
  const inputRef = useRef(null);
  const flags = draft?.flags || {};
  const admin = Boolean(flags.ADMINISTRATOR);
  const groups = useMemo(() => groupKeys(keys), [keys]);
  const hits = useMemo(
    () => new Set(searchPermissionKeys(keys, query, (k) => ({ name: permName(t, k), desc: permDesc(t, k) }))),
    [keys, query, t]
  );
  const q = String(query || "").trim();

  // Ctrl / Cmd + F jumps to the permission search while this tab is open.
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === "f") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  const row = (k) => {
    const lock = lockReason(k);
    const changed = Boolean(base?.flags?.[k]) !== Boolean(flags[k]);
    const viaAdmin = admin && k !== "ADMINISTRATOR";
    const on = viaAdmin ? true : Boolean(flags[k]);
    const showEv = !viaAdmin && !on && fromEveryone.has(k);
    const warnMention = isEveryone && k === "MENTION_EVERYONE" && on;
    return (
      <div key={k} className={`rv2-p${changed ? " is-changed" : ""}${viaAdmin ? " is-via-admin" : ""}`} data-perm={k}>
        <PermText t={t} k={k} query={q} changed={changed}>
          {showEv ? (
            <span className="rv2-p-note"><Users size={12} aria-hidden="true" /> {t("rperm.ui.fromEveryone")}</span>
          ) : null}
          {viaAdmin ? (
            <span className="rv2-p-note is-admin"><Crown size={12} weight="fill" aria-hidden="true" /> {t("rperm.ui.viaAdmin")}</span>
          ) : null}
          {lock && !viaAdmin && editable ? (
            <span className="rv2-p-note"><Lock size={12} aria-hidden="true" /> {lock}</span>
          ) : null}
          {warnMention ? (
            <span className="rv2-p-warn" role="note"><AlertTriangle size={14} weight="fill" aria-hidden="true" /> {t("rperm.ui.everyoneMentionWarn")}</span>
          ) : null}
        </PermText>
        <Switch
          on={on}
          disabled={!editable || viaAdmin || Boolean(lock)}
          label={permName(t, k)}
          onChange={(v) => onToggle(k, v)}
          testId={`perm-${k}`}
        />
      </div>
    );
  };

  const visibleGroups = groups
    .map((g) => ({ ...g, shown: g.keys.filter((k) => hits.has(k)) }))
    .filter((g) => g.shown.length);
  const total = visibleGroups.reduce((n, g) => n + g.shown.length, 0);

  return (
    <div className="rv2-perms">
      <div className="rv2-toolbar">
        <label className="rv2-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); onQuery(""); } }}
            placeholder={t("rperm.ui.searchPerms")}
            aria-label={t("rperm.ui.searchPermsShort")}
            spellCheck={false}
            autoComplete="off"
            data-testid="perm-search"
          />
          <kbd className="rv2-kbd" aria-hidden="true">{FIND_KEYS}</kbd>
        </label>
        <button type="button" className="rv2-btn" onClick={onClear} disabled={!editable} data-testid="perm-clear">
          <Eraser size={14} aria-hidden="true" />
          {t("rperm.ui.clearPerms")}
        </button>
      </div>

      {isEveryone ? (
        <p className="rv2-info"><Info size={15} aria-hidden="true" /> {t("rperm.ui.everyoneNote")}</p>
      ) : null}
      {admin ? (
        <p className="rv2-info is-admin"><Crown size={15} weight="fill" aria-hidden="true" /> {t("rperm.ui.adminOnNote")}</p>
      ) : null}

      {q ? (
        <div className="rv2-results" role="status">
          {total ? (
            <>
              <b>{t("rperm.ui.results", { q, n: total })}</b>
              <span>{t("rperm.ui.resultsHint")}</span>
            </>
          ) : (
            <b>{t("rperm.ui.noResults", { q })}</b>
          )}
        </div>
      ) : null}

      {visibleGroups.map((g) => {
        if (g.id === "advanced") {
          const changed = Boolean(base?.flags?.ADMINISTRATOR) !== admin;
          const lock = lockReason("ADMINISTRATOR");
          return (
            <section key={g.id} className="rv2-group">
              <GroupHead t={t} group={g} showCount={false} />
              <div className={`rv2-adm${admin ? " is-on" : ""}${changed ? " is-changed" : ""}`} data-perm="ADMINISTRATOR">
                <span className="rv2-adm-ic" aria-hidden="true"><Crown size={22} weight="fill" /></span>
                <PermText t={t} k="ADMINISTRATOR" query={q} changed={changed}>
                  {lock && editable ? <span className="rv2-p-note"><Lock size={12} aria-hidden="true" /> {lock}</span> : null}
                </PermText>
                <Switch
                  on={admin}
                  danger
                  disabled={!editable || Boolean(lock)}
                  label={permName(t, "ADMINISTRATOR")}
                  onChange={(v) => onToggle("ADMINISTRATOR", v)}
                  testId="perm-ADMINISTRATOR"
                />
              </div>
            </section>
          );
        }
        const on = admin ? g.keys.length : countOn(g.keys, flags);
        return (
          <section key={g.id} className="rv2-group">
            <GroupHead t={t} group={g} count={on} total={g.keys.length} />
            {g.shown.map(row)}
          </section>
        );
      })}
    </div>
  );
}
