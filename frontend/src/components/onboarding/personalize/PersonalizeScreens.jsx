/**
 * The screens of "Deneyimini kişiselleştir" (draft A): purposes, games, topics, help,
 * results (with the preview), done. Render only; state lives in PersonalizeFlow.
 */
import { useMemo, useState } from "react";
import * as Icons from "../../ui/Icon";
import { Check, Search, Plus, Volume2, Hash, ShieldCheck, Users, ArrowRight, SlidersHorizontal, Info, Keyboard } from "../../ui/Icon";
import { formatList, formatNumber } from "../../../i18n/format";
import { BannerArt, GameArt, ServerArt } from "./IsvArt";
import {
  MAX_PURPOSES,
  OTHER_TEXT_MAX,
  PURPOSE_ICONS,
  TOPIC_ICONS,
  TOPIC_SERVER,
  filterGames,
  reasonLine,
} from "../../../lib/interestServers";

function Glyph({ name, size = 18, weight }) {
  const C = Icons[name] || Info;
  return <C size={size} weight={weight} aria-hidden="true" />;
}

function Tick({ on }) {
  return (
    <span className={`isv-tick${on ? " is-on" : ""}`} aria-hidden="true">
      {on ? <Check size={13} weight="bold" /> : null}
    </span>
  );
}

export function Head({ eyebrow, title, sub, id }) {
  return (
    <header className="isv-head">
      {eyebrow ? <p className="isv-eyebrow">{eyebrow}</p> : null}
      <h1 className="isv-title" id={id} tabIndex={-1}>
        {title}
      </h1>
      {sub ? <p className="isv-sub">{sub}</p> : null}
    </header>
  );
}

// ---- 1. purposes ---------------------------------------------------------------------

export function PurposesScreen({ t, questions, answers, onToggle }) {
  const list = questions?.purposes || [];
  return (
    <div className="isv-opts" role="group" aria-label={t("isv.purposes.title")}>
      {list.map((id) => {
        const on = answers.purposes.includes(id);
        const full = !on && answers.purposes.length >= MAX_PURPOSES;
        return (
          <button
            key={id}
            type="button"
            className={`isv-opt isv-tone-${id}${on ? " is-on" : ""}`}
            aria-pressed={on}
            aria-disabled={full || undefined}
            onClick={() => onToggle(id)}
          >
            <span className="isv-opt-ic">
              <Glyph name={PURPOSE_ICONS[id]} size={18} />
            </span>
            <span className="isv-opt-text">
              <span className="isv-opt-t">{t(`isv.purpose.${id}.t`)}</span>
              <span className="isv-opt-s">{t(`isv.purpose.${id}.s`)}</span>
            </span>
            <Tick on={on} />
          </button>
        );
      })}
    </div>
  );
}

// ---- 2. games ------------------------------------------------------------------------

export function GamesScreen({ t, questions, answers, onToggle, onNoGames, onOther }) {
  const [genre, setGenre] = useState("all");
  const [query, setQuery] = useState("");
  const [otherOpen, setOtherOpen] = useState(Boolean(answers.other));
  const games = useMemo(() => filterGames(questions?.games || [], { genre, query }), [questions, genre, query]);
  const genres = ["all", ...(questions?.genres || [])];
  return (
    <div className="isv-games">
      <div className="isv-filter">
        <div className="isv-tabs" role="tablist" aria-label={t("isv.games.genres")}>
          {genres.map((g) => (
            <button key={g} type="button" role="tab" aria-selected={genre === g} className={`isv-chip${genre === g ? " is-on" : ""}`} onClick={() => setGenre(g)}>
              {g === "all" ? t("isv.games.all") : t(`isv.genre.${g}`)}
            </button>
          ))}
        </div>
        <label className="isv-search">
          <Search size={14} aria-hidden="true" />
          <input type="search" value={query} placeholder={t("isv.games.search")} aria-label={t("isv.games.search")} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {games.length ? (
        <div className="isv-tiles">
          {games.map((g) => {
            const on = answers.games.includes(g.id);
            return (
              <button key={g.id} type="button" className={`isv-tile${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => onToggle(g.id)}>
                <GameArt id={g.id} genre={g.genre} className="isv-tile-art" />
                <span className="isv-tile-name">{g.name}</span>
                {on ? (
                  <span className="isv-tile-check" aria-hidden="true">
                    <Check size={11} weight="bold" />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="isv-empty">{t("isv.games.empty", { q: query })}</p>
      )}
      <div className="isv-more-row">
        <button type="button" className={`isv-chip isv-chip-line${otherOpen ? " is-on" : ""}`} aria-expanded={otherOpen} onClick={() => setOtherOpen((v) => !v)}>
          <Plus size={13} aria-hidden="true" /> {t("isv.games.other")}
        </button>
        <button type="button" className={`isv-chip isv-chip-line${answers.noGames ? " is-on" : ""}`} aria-pressed={answers.noGames} onClick={() => onNoGames(!answers.noGames)}>
          {answers.noGames ? <Check size={13} weight="bold" aria-hidden="true" /> : null} {t("isv.games.noGames")}
        </button>
      </div>
      {otherOpen ? (
        <div className="isv-other">
          <input
            type="text"
            className="isv-input"
            maxLength={OTHER_TEXT_MAX}
            value={answers.other?.text || ""}
            placeholder={t("isv.games.otherPlaceholder")}
            aria-label={t("isv.games.otherPlaceholder")}
            onChange={(e) => onOther({ text: e.target.value, genre: answers.other?.genre || null })}
          />
          <div className="isv-other-genres" role="group" aria-label={t("isv.games.otherGenre")}>
            <span className="isv-other-label">{t("isv.games.otherGenre")}</span>
            {(questions?.genres || []).map((g) => {
              const on = answers.other?.genre === g;
              return (
                <button key={g} type="button" className={`isv-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => onOther({ text: answers.other?.text || "", genre: on ? null : g })}>
                  {t(`isv.genre.${g}`)}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---- 3. topics -----------------------------------------------------------------------

export function TopicsScreen({ t, questions, answers, onToggle, serverName, communityName }) {
  const list = (questions?.topics || []).map((x) => x.id);
  return (
    <div>
      <div className="isv-topics" role="group" aria-label={t("isv.topics.title")}>
        {list.map((id) => {
          const on = answers.topics.includes(id);
          const target = TOPIC_SERVER[id];
          const sub = (target && serverName(target)) || communityName;
          return (
            <button key={id} type="button" className={`isv-topic${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => onToggle(id)}>
              <span className="isv-topic-ic">
                <Glyph name={TOPIC_ICONS[id]} size={16} />
              </span>
              <span className="isv-topic-t">{t(`isv.topic.${id}.t`)}</span>
              <span className="isv-topic-s">{sub}</span>
              <Tick on={on} />
            </button>
          );
        })}
      </div>
      {answers.topics.includes("film") ? (
        <p className="isv-note">
          <Info size={14} aria-hidden="true" />
          <span>{t("isv.topics.filmNote", { name: communityName })}</span>
        </p>
      ) : null}
    </div>
  );
}

// ---- 4. help -------------------------------------------------------------------------

export function Privacy({ t, short }) {
  return (
    <p className="isv-privacy">
      <ShieldCheck size={15} aria-hidden="true" />
      <span>{short ? t("isv.privacy.short") : <><strong>{t("isv.privacy.strong")}</strong> {t("isv.privacy.body")}</>}</span>
    </p>
  );
}

export function HelpScreen({ t, answers, onPick, help, isMobile }) {
  const yes = answers.help === true;
  const no = answers.help === false;
  return (
    <div>
      <div className="isv-help" role="radiogroup" aria-label={t("isv.help.title")}>
        <button type="button" role="radio" aria-checked={yes} className={`isv-help-card${yes ? " is-on" : ""}`} onClick={() => onPick(true)}>
          <span className="isv-help-top">
            <ServerArt serverKey="help" iconUrl={help?.iconUrl} size={34} className="isv-help-icon" />
            <Tick on={yes} />
          </span>
          <span className="isv-help-t">{t("isv.help.yes.t")}</span>
          <span className="isv-help-s">{t("isv.help.yes.s")}</span>
          {help && (yes || !isMobile) ? (
            <span className="isv-help-chans">
              {help.text.slice(0, 2).map((name) => (
                <span key={name} className="isv-help-chan">
                  <Hash size={12} aria-hidden="true" /> {name}
                </span>
              ))}
              {help.voice.slice(0, 1).map((name) => (
                <span key={name} className="isv-help-chan">
                  <Volume2 size={12} aria-hidden="true" /> {name}
                </span>
              ))}
            </span>
          ) : null}
        </button>
        <button type="button" role="radio" aria-checked={no} className={`isv-help-card isv-help-no${no ? " is-on" : ""}`} onClick={() => onPick(false)}>
          <span className="isv-help-top">
            <span className="isv-help-glyph">
              <Keyboard size={16} aria-hidden="true" />
            </span>
            <Tick on={no} />
          </span>
          <span className="isv-help-t">{t("isv.help.no.t")}</span>
          {!isMobile || no ? <span className="isv-help-s">{t("isv.help.no.s")}</span> : null}
        </button>
      </div>
      <Privacy t={t} short={isMobile} />
    </div>
  );
}

// ---- 5. results ----------------------------------------------------------------------

function Stats({ t, locale, item }) {
  return (
    <span className="isv-stats">
      <span className="isv-dot" aria-hidden="true" />
      {t("isv.results.online", { n: formatNumber(item.online || 0, locale) })}
      <span className="isv-sep" aria-hidden="true">
        ·
      </span>
      <Volume2 size={11} aria-hidden="true" />
      {t("isv.results.inVoice", { n: formatNumber(item.inVoice || 0, locale) })}
    </span>
  );
}

function useReason(t, locale, gameNames) {
  return (reason) => {
    const r = reasonLine(reason, { t, gameName: (id) => gameNames.get(id) || id, list: (xs) => formatList(xs, locale) });
    return t(r.key, r.vars);
  };
}

function ServerSwitch({ t, item, on, onChange }) {
  const locked = item.locked || item.key === "community";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-disabled={locked || undefined}
      aria-label={t("isv.results.switchAria", { name: item.name })}
      className={`isv-switch${on ? " is-on" : ""}${locked ? " is-locked" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        if (!locked) onChange(!on);
      }}
    >
      <span className="isv-knob" aria-hidden="true" />
    </button>
  );
}

function Preview({ t, locale, item }) {
  if (!item) return null;
  return (
    <aside className="isv-preview" aria-label={t("isv.results.previewAria", { name: item.name })}>
      <div className="isv-preview-banner">
        <BannerArt serverKey={item.key} bannerUrl={item.bannerUrl} className="isv-preview-banner-art" />
        <ServerArt serverKey={item.key} iconUrl={item.iconUrl} size={44} className="isv-preview-icon" />
      </div>
      <div className="isv-preview-body">
        <p className="isv-preview-name">
          {item.name}
          <span className="isv-official">
            <ShieldCheck size={11} weight="fill" aria-hidden="true" /> {t("isv.results.official")}
          </span>
        </p>
        {item.description ? <p className="isv-preview-desc">{item.description}</p> : null}
        <Stats t={t} locale={locale} item={item} />
        <ul className="isv-chans">
          {item.text.slice(0, 4).map((c) => (
            <li key={c.id}>
              <Hash size={13} aria-hidden="true" /> {c.name}
            </li>
          ))}
          {item.voice.slice(0, 2).map((c) => (
            <li key={c.id}>
              <Volume2 size={13} aria-hidden="true" /> {c.name}
              {c.count ? (
                <span className="isv-voice-count">
                  {c.people.map((p, i) => (
                    <span key={i} className="isv-face" style={p.avatarUrl ? { backgroundImage: `url("${p.avatarUrl}")` } : undefined} aria-hidden="true">
                      {p.avatarUrl ? "" : String(p.name || "?").slice(0, 1).toUpperCase()}
                    </span>
                  ))}
                  <span className="isv-voice-n">{formatNumber(c.count, locale)}</span>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export function ResultsScreen({ t, locale, isMobile, suggestions, switches, onSwitch, focusId, onFocus, gameNames }) {
  const reasonText = useReason(t, locale, gameNames);
  const items = suggestions?.items || [];
  const main = items.filter((i) => i.section === "main");
  const more = items.filter((i) => i.section === "more");
  const focused = items.find((i) => i.serverId === focusId) || main[1] || main[0] || null;

  const row = (item) => {
    const on = Boolean(switches[item.serverId]) || item.locked || item.key === "community";
    const open = isMobile && focusId === item.serverId;
    return (
      <li key={item.serverId} className={`isv-row${focused?.serverId === item.serverId && !isMobile ? " is-focus" : ""}${open ? " is-open" : ""}`}>
        <div
          className="isv-row-main"
          role="button"
          tabIndex={0}
          aria-expanded={isMobile ? open : undefined}
          onClick={() => onFocus(isMobile && open ? null : item.serverId)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onFocus(isMobile && open ? null : item.serverId);
            }
          }}
        >
          <ServerArt serverKey={item.key} iconUrl={item.iconUrl} size={34} className="isv-row-icon" />
          <span className="isv-row-text">
            <span className="isv-row-name">
              {item.name}
              <ShieldCheck size={12} weight="fill" className="isv-row-badge" aria-label={t("isv.results.official")} />
            </span>
            <span className="isv-row-why">{item.joined && item.key !== "community" ? t("isv.results.joined") : reasonText(item.reason)}</span>
          </span>
          {!isMobile ? <Stats t={t} locale={locale} item={item} /> : null}
          <ServerSwitch t={t} item={item} on={on} onChange={(v) => onSwitch(item.serverId, v)} />
        </div>
        {open ? (
          <div className="isv-row-more">
            <Stats t={t} locale={locale} item={item} />
            <span className="isv-row-chips">
              {item.text.slice(0, 4).map((c) => (
                <span key={c.id} className="isv-chan-chip">
                  <Hash size={11} aria-hidden="true" /> {c.name}
                </span>
              ))}
            </span>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="isv-results">
      <div className="isv-list">
        <ul className="isv-rows">{main.map(row)}</ul>
        {more.length ? (
          <>
            <p className="isv-more-h">{t("isv.results.more")}</p>
            <ul className="isv-rows">{more.map(row)}</ul>
          </>
        ) : null}
      </div>
      {!isMobile ? <Preview t={t} locale={locale} item={focused} /> : null}
    </div>
  );
}

// ---- 6. done -------------------------------------------------------------------------

const ORBIT = [
  [-96, -30],
  [-10, -62],
  [80, -38],
  [-58, 38],
  [44, 44],
  [100, 20],
];

export function DoneScreen({ t, isMobile, joinedItems, count, failed, onHome, steps, firstWeek = true }) {
  return (
    <div className="isv-done">
      <div className="isv-orbit" aria-hidden="true">
        {joinedItems.slice(0, ORBIT.length).map((item, i) => (
          <span key={item.serverId} className="isv-orbit-item" style={{ "--x": `${ORBIT[i][0]}px`, "--y": `${ORBIT[i][1]}px`, "--i": i }}>
            <ServerArt serverKey={item.key} iconUrl={item.iconUrl} size={i % 2 ? 26 : 32} />
          </span>
        ))}
        <span className="isv-orbit-check">
          <Check size={26} weight="bold" />
        </span>
      </div>
      <p className="isv-eyebrow">{t("isv.done.eyebrow")}</p>
      <h1 className="isv-title isv-done-title" id="isv-title" tabIndex={-1}>
        {t("isv.done.title", { n: count })}
      </h1>
      <p className="isv-sub">{isMobile ? t("isv.done.bodyPhone") : t("isv.done.body")}</p>
      {failed > 0 ? <p className="isv-warn">{t("isv.done.partial", { n: failed })}</p> : null}
      {firstWeek ? (
      <div className="isv-next">
        <span className="isv-next-ic">
          <Users size={18} aria-hidden="true" />
        </span>
        <span className="isv-next-text">
          <span className="isv-next-t">{t("isv.done.nextTitle")}</span>
          <span className="isv-next-s">{t("isv.done.nextBody", { n: steps })}</span>
        </span>
        {!isMobile ? (
          <button type="button" className="isv-btn isv-btn-primary isv-btn-sm" onClick={onHome}>
            {t("isv.done.go")} <ArrowRight size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      ) : !isMobile ? (
        // Older accounts (no first-week plan): the desktop done screen has no footer bar, so
        // its one button closes the flow here.
        <button type="button" className="isv-btn isv-btn-primary isv-done-finish" data-testid="isv-done-finish" onClick={onHome}>
          {t("isv.done.finish")} <ArrowRight size={14} aria-hidden="true" />
        </button>
      ) : null}
      <p className="isv-foot">
        <SlidersHorizontal size={13} aria-hidden="true" /> {t("isv.done.footnote")}
      </p>
    </div>
  );
}

