/**
 * Ayarlar › Gizlilik › "Asla paylaşılmayacak uygulamalar" (desktop shells only).
 * Chips of the listed apps + "Uygulama ekle", which opens a glass sheet to pick from the apps
 * open right now, the apps in your activity history and every app / game Descall can detect.
 * Matching is on the detected identity (the app / game name of the process database), so only
 * names Descall can detect are offered. The list is applied on the device before anything is
 * sent (hooks/useActivity.js) and checked again on the server (lib/privacyRules.mjs).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import GroupSheet from "../../groups/GroupSheet";
import { useLocale } from "../../../context/LocaleContext";
import { appHue, searchApps } from "../../../lib/privacyTab";
import { activityName } from "../../../lib/activityStats.js";
import { MAX_HIDDEN_APPS, appKey } from "../../../../backend/lib/privacyRules.mjs";
import { Briefcase, Clapperboard, Code2, Gamepad2, Globe, MessageCircle, Monitor, Music, Palette, Plus, Search, X } from "../../ui/Icon.jsx";

let knownAppsPromise = null;
/** Every app / game name Descall can detect (the process database, loaded on demand). */
function loadKnownApps() {
  if (!knownAppsPromise) {
    knownAppsPromise = import("../../../lib/processDatabase")
      .then(({ PROCESS_DB }) => {
        const byName = new Map();
        for (const entry of Object.values(PROCESS_DB || {})) {
          if (!entry?.name || entry.category === "terminal") continue;
          if (!byName.has(entry.name)) byName.set(entry.name, { name: entry.name, type: entry.type });
        }
        return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
      })
      .catch(() => {
        knownAppsPromise = null;
        return [];
      });
  }
  return knownAppsPromise;
}

// The tile shows what kind of app it is with the app's own icon set (process database
// type), never a made-up letter logo.
const TYPE_ICON = {
  game: Gamepad2,
  launcher: Gamepad2,
  music: Music,
  dev: Code2,
  browser: Globe,
  productivity: Briefcase,
  communication: MessageCircle,
  media: Clapperboard,
  creative: Palette,
};

function AppTile({ name, types }) {
  const Glyph = TYPE_ICON[types?.get(appKey(name))] || Monitor;
  return (
    <span className="s4g-ap" style={{ "--s4g-hue": appHue(name) }} aria-hidden="true">
      <Glyph size={13} />
    </span>
  );
}

export default function PrivacyTabApps({ hiddenApps = [], onChange, runningApps = [], history = [], disabled = false, notReady = false }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [known, setKnown] = useState([]);
  const searchRef = useRef(null);
  const full = hiddenApps.length >= MAX_HIDDEN_APPS;

  // Loaded with the tab (not only with the sheet) so the listed chips get their icons.
  useEffect(() => {
    let live = true;
    loadKnownApps().then((list) => {
      if (live) setKnown(list);
    });
    return () => {
      live = false;
    };
  }, []);

  const knownKeys = useMemo(() => new Set(known.map((a) => appKey(a.name))), [known]);
  const types = useMemo(() => {
    const map = new Map();
    for (const a of known) if (a?.name && a.type) map.set(appKey(a.name), a.type);
    for (const a of runningApps || []) if (a?.name && a.type) map.set(appKey(a.name), a.type);
    return map;
  }, [known, runningApps]);
  const fromHistory = useMemo(() => {
    const out = [];
    const seen = new Set();
    for (const row of history || []) {
      if (row?.is_manual || row?.app_type === "manual") continue;
      const name = row?.app_name || activityName(row);
      const key = appKey(name);
      if (!key || seen.has(key) || key === appKey("Descall")) continue;
      // Only names the scanner can detect (the history keeps what was detected).
      if (knownKeys.size && !knownKeys.has(key)) continue;
      seen.add(key);
      out.push({ name, type: row.app_type });
    }
    return out.slice(0, 12);
  }, [history, knownKeys]);

  const q = query.trim();
  const running = searchApps(runningApps, q, hiddenApps, 12);
  const recent = searchApps(fromHistory, q, [...hiddenApps, ...running.map((a) => a.name)], 12);
  const all = q ? searchApps(known, q, [...hiddenApps, ...running.map((a) => a.name), ...recent.map((a) => a.name)], 40) : [];

  const add = (name) => {
    if (full) return;
    onChange?.([...hiddenApps, name]);
  };
  const remove = (name) => onChange?.(hiddenApps.filter((n) => appKey(n) !== appKey(name)));

  const group = (title, list, testId) =>
    list.length ? (
      <div className="s4g-pick-group" data-testid={testId}>
        <div className="s4g-pick-h">{title}</div>
        <ul>
          {list.map((app) => (
            <li key={app.name}>
              <button type="button" className="s4g-pick-row" onClick={() => add(app.name)} disabled={full}>
                <AppTile name={app.name} types={types} />
                <span className="s4g-pick-name">{app.name}</span>
                <Plus size={16} aria-hidden="true" />
                <span className="s4g-sr">{t("s4g.never.addOne", { name: app.name })}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <div className="s4g-never" data-testid="s4g-never">
      <div className="s4g-sub-h" id="s4g-never-title">{t("s4g.never.title")}</div>
      <div className="s4g-xchips" role="list" aria-labelledby="s4g-never-title">
        {hiddenApps.map((name) => (
          <span key={name} className="s4g-xchip" role="listitem" data-testid="s4g-never-chip">
            <AppTile name={name} types={types} />
            <span className="s4g-xchip-n">{name}</span>
            <button type="button" onClick={() => remove(name)} disabled={disabled} aria-label={t("s4g.never.remove", { name })}>
              <X size={13} aria-hidden="true" />
            </button>
          </span>
        ))}
        <button
          type="button"
          className="s4g-xadd"
          onClick={() => { setQuery(""); setOpen(true); }}
          disabled={disabled || full}
          data-testid="s4g-never-add"
        >
          <Plus size={14} aria-hidden="true" />
          {t("s4g.never.add")}
        </button>
      </div>
      {notReady ? <p className="s4g-hint s4g-never-note">{t("s4g.err.notReady")}</p> : null}
      {!notReady && !hiddenApps.length ? <p className="s4g-hint s4g-never-note">{t("s4g.never.empty")}</p> : null}
      {full ? <p className="s4g-hint s4g-never-note">{t("s4g.never.full", { n: MAX_HIDDEN_APPS })}</p> : null}

      <GroupSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("s4g.pick.title")}
        subtitle={t("s4g.pick.sub")}
        closeLabel={t("Close")}
        className="s4g-apps-sheet"
        testId="s4g-apps-sheet"
        initialFocusRef={searchRef}
      >
        <label className="s4g-pick-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("s4g.pick.search")}
            aria-label={t("s4g.pick.search")}
            data-testid="s4g-apps-search"
          />
        </label>
        {hiddenApps.length ? (
          <div className="s4g-pick-group">
            <div className="s4g-pick-h">{t("s4g.pick.listed")}</div>
            <div className="s4g-xchips is-sheet">
              {hiddenApps.map((name) => (
                <span key={name} className="s4g-xchip">
                  <AppTile name={name} types={types} />
                  <span className="s4g-xchip-n">{name}</span>
                  <button type="button" onClick={() => remove(name)} aria-label={t("s4g.never.remove", { name })}>
                    <X size={13} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {group(t("s4g.pick.running"), running, "s4g-apps-running")}
        {group(t("s4g.pick.recent"), recent, "s4g-apps-recent")}
        {group(t("s4g.pick.all"), all, "s4g-apps-all")}
        {!running.length && !recent.length && !all.length ? (
          <p className="s4g-hint s4g-pick-empty">{q ? t("s4g.pick.none", { q }) : t("s4g.pick.typeHint")}</p>
        ) : null}
      </GroupSheet>
    </div>
  );
}
