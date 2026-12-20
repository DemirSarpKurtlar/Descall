/**
 * Ayarlar › Gizlilik › Hikâyeler (draft B, docs/design/in-app-stories/draft-b-settings.png).
 *
 *   const story = useStorySettings();        // one GET /api/stories/settings per tab open
 *   <StorySettingsCard story={story} phone={isMobile} />   left column (desktop card / iPhone grouped list)
 *   <StoryWhoSees story={story} me={me} />                  "Başkaları ne görüyor" column card
 *
 * Audience is fixed: only accepted friends (lock + "Sabit"). "Hikâyemi gizle" picks friends
 * (max 200) in a GroupSheet; replies Arkadaşlar / Kapalı; muted people (from the settings answer
 * and the live feed) can be unmuted here; reply and new-story notification switches.
 * ready:false (backend before its migration) or a 404 = nothing renders; any other failure
 * shows one line with "Tekrar dene". Saves are optimistic and roll back with a toast.
 */
import { openCloseFriends, useCloseFriends } from "../../lib/closeFriends/store";
import { StarFill } from "../closeFriends/cfIcons.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GroupSheet from "../groups/GroupSheet";
import { Avatar } from "../ui/Avatar";
import { Check, ChevronRight, CircleDashed, EyeOff, Info, Lock, Pencil, Search, X } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { getStorySettings, saveStorySettings } from "../../api/stories";
import { getFriendsList } from "../../api/friends";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../lib/stories/model";
import { unmuteStories, useStoryFeed } from "../../lib/stories/store";
import { foldTr } from "../../lib/friendFilter.js";
import { resolveDisplayName } from "../../lib/userProfile";
import { showToast } from "../../lib/toastBus";
import { t as tRuntime } from "../../i18n/runtime";
import { RingSvg } from "./StoryRing.jsx";
import { S4gSeg, S4gSwitch } from "../settings/v4/PrivacyTabParts";
import YearPrivacyRow from "../yearRecap/YearPrivacyRow.jsx";

const MAX_HIDE = 200;

const idOf = (u) => String(u?.id ?? u?.userId ?? u ?? "");

function userList(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map((u) => (u && typeof u === "object" ? { ...u, id: idOf(u) } : { id: String(u) }))
    .filter((u) => u.id);
}

/** Loads the settings + friends once; save(patch) is optimistic with rollback. */
export function useStorySettings() {
  const [status, setStatus] = useState("loading"); // loading | ok | off | error
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [mutedRaw, setMutedRaw] = useState([]);
  const [known, setKnown] = useState([]);
  const [friends, setFriends] = useState(null);
  const alive = useRef(true);
  const feed = useStoryFeed();

  const load = useCallback(() => {
    setStatus("loading");
    getStorySettings()
      .then((r) => {
        if (!alive.current) return;
        if (!r || r.ready !== true) {
          setStatus("off");
          return;
        }
        setSettings(normalizeSettings(r));
        setMutedRaw(userList(r.muted || r.mutes));
        setKnown(userList(r.hideFromUsers || (Array.isArray(r.hideFrom) && typeof r.hideFrom[0] === "object" ? r.hideFrom : [])));
        setStatus("ok");
      })
      .catch((e) => {
        if (!alive.current) return;
        setStatus(e?.status === 404 || e?.code === "not_ready" || e?.status === 503 ? "off" : "error");
      });
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (status !== "ok" || friends) return;
    getFriendsList()
      .then((r) => {
        if (alive.current) setFriends(userList(r?.friends || r));
      })
      .catch(() => {
        if (alive.current) setFriends([]);
      });
  }, [status, friends]);

  const save = useCallback((patch) => {
    let before = null;
    setSettings((cur) => {
      before = cur;
      return { ...cur, ...patch };
    });
    return saveStorySettings(patch).catch(() => {
      if (before) setSettings(before);
      showToast(tRuntime("sto.err.save"), "error");
    });
  }, []);

  // Muted people: the settings answer plus whatever the live feed says (menus mute too).
  const muted = useMemo(() => {
    const map = new Map();
    for (const u of mutedRaw) map.set(u.id, u);
    for (const p of feed.feed?.people || []) {
      const id = idOf(p.user);
      if (p.muted) map.set(id, { ...(map.get(id) || {}), ...p.user, id });
      else if (map.has(id) && feed.ready) map.delete(id);
    }
    return [...map.values()];
  }, [mutedRaw, feed]);

  const unmute = useCallback((user) => {
    setMutedRaw((list) => list.filter((u) => u.id !== idOf(user)));
    void unmuteStories(idOf(user));
  }, []);

  const people = useMemo(() => {
    const map = new Map();
    for (const u of [...known, ...(friends || [])]) map.set(u.id, { ...(map.get(u.id) || {}), ...u });
    return map;
  }, [known, friends]);

  return { status, settings, friends, people, muted, save, unmute, reload: load };
}

function PersonPill({ user, onClick, label, testId }) {
  const name = resolveDisplayName(user) || user?.username || "";
  const body = (
    <>
      <Avatar name={name} size={20} user={user} frame={false} />
      <span className="sto-pill-n">{name}</span>
    </>
  );
  if (!onClick) return <span className="sto-pill" data-testid={testId}>{body}</span>;
  return (
    <button type="button" className="sto-pill is-btn" onClick={onClick} aria-label={label} title={label} data-testid={testId}>
      {body}
      <X size={12} className="sto-pill-x" aria-hidden="true" />
    </button>
  );
}

function namesLine(list, max = 2) {
  const names = list.map((u) => resolveDisplayName(u) || u.username).filter(Boolean);
  return names.slice(0, max).join(", ") + (names.length > max ? ` +${names.length - max}` : "");
}

/** Friend picker for "Hikâyemi gizle" (multi select, search, max 200). */
function HidePicker({ open, onClose, friends, selected, onSave }) {
  const { t } = useLocale();
  const [picked, setPicked] = useState(() => new Set(selected));
  const [query, setQuery] = useState("");
  const searchRef = useRef(null);
  useEffect(() => {
    if (open) {
      setPicked(new Set(selected));
      setQuery("");
    }
  }, [open, selected]);
  const q = foldTr(query.trim().replace(/^@/, ""));
  const list = (friends || []).filter((f) => !q || foldTr(`${resolveDisplayName(f) || ""} ${f.username || ""}`).includes(q));
  const full = picked.size >= MAX_HIDE;
  const toggle = (id) => {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_HIDE) next.add(id);
      return next;
    });
  };
  return (
    <GroupSheet
      open={open}
      onClose={onClose}
      title={t("sto.pick.title")}
      subtitle={t("sto.set.hideDesc")}
      closeLabel={t("sto.pick.close")}
      className="sto-pick-sheet"
      testId="sto-pick-sheet"
      initialFocusRef={searchRef}
    >
      <label className="s4g-pick-search">
        <Search size={16} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("sto.pick.search")}
          aria-label={t("sto.pick.search")}
          data-testid="sto-pick-search"
        />
      </label>
      <div className="s4g-pick-group">
        <div className="s4g-pick-h">{t("sto.pick.count", { n: picked.size })}</div>
        {list.length ? (
          <ul role="listbox" aria-multiselectable="true" aria-label={t("sto.pick.title")}>
            {list.map((f) => {
              const on = picked.has(f.id);
              const name = resolveDisplayName(f) || f.username;
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    className={`s4g-pick-row sto-pick-row${on ? " is-on" : ""}`}
                    disabled={!on && full}
                    onClick={() => toggle(f.id)}
                    data-testid={`sto-pick-${f.id}`}
                  >
                    <Avatar name={name} size={28} user={f} frame={false} />
                    <span className="s4g-pick-name">{name}</span>
                    <span className="sto-check" aria-hidden="true">{on ? <Check size={13} /> : null}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="s4g-hint">{t("sto.pick.empty")}</p>
        )}
      </div>
      {full ? <p className="s4g-hint">{t("sto.pick.max")}</p> : null}
      <div className="sto-pick-foot">
        <button type="button" className="s4g-btn is-ghost" onClick={onClose}>{t("sto.pick.cancel")}</button>
        <button
          type="button"
          className="s4g-btn is-pri"
          data-testid="sto-pick-save"
          onClick={() => {
            onSave([...picked]);
            onClose();
          }}
        >
          {t("sto.pick.save")}
        </button>
      </div>
    </GroupSheet>
  );
}

/** Muted list (phone row "Sessize aldıkların ›"). */
function MutedSheet({ open, onClose, muted, onUnmute }) {
  const { t } = useLocale();
  return (
    <GroupSheet open={open} onClose={onClose} title={t("sto.mutedList.title")} subtitle={t("sto.set.mutedDesc")} closeLabel={t("sto.pick.close")} className="sto-pick-sheet" testId="sto-muted-sheet">
      {muted.length ? (
        <div className="s4g-pick-group">
          <ul>
            {muted.map((u) => {
              const name = resolveDisplayName(u) || u.username;
              return (
                <li key={u.id}>
                  <button type="button" className="s4g-pick-row" onClick={() => onUnmute(u)} aria-label={t("sto.set.unmuteAria", { name })}>
                    <Avatar name={name} size={28} user={u} frame={false} />
                    <span className="s4g-pick-name">{name}</span>
                    <X size={15} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="s4g-hint">{t("sto.set.mutedNone")}</p>
      )}
    </GroupSheet>
  );
}

/** Replies choice (phone row "Yanıtlar ve tepkiler ›"). */
function RepliesSheet({ open, onClose, value, onChange }) {
  const { t } = useLocale();
  const opts = [
    ["friends", t("sto.set.repliesFriends")],
    ["off", t("sto.set.repliesOff")],
  ];
  return (
    <GroupSheet open={open} onClose={onClose} title={t("sto.set.replies")} subtitle={t("sto.set.repliesDesc")} closeLabel={t("sto.pick.close")} className="sto-pick-sheet" testId="sto-replies-sheet">
      <div className="s4g-pick-group">
        <ul role="radiogroup" aria-label={t("sto.set.replies")}>
          {opts.map(([v, label]) => (
            <li key={v}>
              <button
                type="button"
                role="radio"
                aria-checked={value === v}
                className={`s4g-pick-row sto-pick-row${value === v ? " is-on" : ""}`}
                onClick={() => {
                  onChange(v);
                  onClose();
                }}
              >
                <span className="s4g-pick-name">{label}</span>
                <span className="sto-check" aria-hidden="true">{value === v ? <Check size={13} /> : null}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </GroupSheet>
  );
}

export function StorySettingsCard({ story, phone = false }) {
  const { t } = useLocale();
  const [sheet, setSheet] = useState(null);
  const closeFriends = useCloseFriends();
  if (!story || story.status === "off" || story.status === "loading") return null;
  if (story.status === "error") {
    return (
      <section className="s4g-blk sto-set" data-testid="sto-settings">
        <div className="s4g-card">
          <div className="s4g-row">
            <div className="s4g-rl"><b>{t("sto.set.title")}</b><small>{t("sto.set.loadErr")}</small></div>
            <div className="s4g-ctl">
              <button type="button" className="s4g-btn is-ghost is-sm" onClick={story.reload}>{t("sto.set.retry")}</button>
            </div>
          </div>
        </div>
      </section>
    );
  }
  const { settings, people, muted, save, unmute, friends } = story;
  const hidden = settings.hideFrom.map((id) => people.get(id) || { id });
  const sheets = (
    <>
      <HidePicker open={sheet === "hide"} onClose={() => setSheet(null)} friends={friends} selected={settings.hideFrom} onSave={(ids) => save({ hideFrom: ids })} />
      <MutedSheet open={sheet === "muted"} onClose={() => setSheet(null)} muted={muted} onUnmute={unmute} />
      <RepliesSheet open={sheet === "replies"} onClose={() => setSheet(null)} value={settings.replies} onChange={(v) => save({ replies: v })} />
    </>
  );

  if (phone) {
    const navRow = (id, title, sub, testId) => (
      <button type="button" className="sto-pr is-nav" onClick={() => setSheet(id)} data-testid={testId}>
        <span className="sto-pr-t"><b>{title}</b>{sub ? <span>{sub}</span> : null}</span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    );
    return (
      <section className="sto-pset" data-testid="sto-settings" aria-labelledby="sto-pset-h">
        <div className="sto-pset-sec" id="sto-pset-h">{t("sto.set.title")}</div>
        <div className="sto-pset-card">
          <div className="sto-pr">
            <span className="sto-pr-t"><b>{t("sto.set.who")}</b><span>{t("sto.set.friendsOnly")}</span></span>
            <Lock size={15} weight="fill" aria-label={t("sto.set.fixed")} />
          </div>
          {closeFriends.ready ? (
            <button type="button" className="sto-pr is-nav clf-set-row" onClick={() => openCloseFriends()} data-testid="clf-settings-row">
              <span className="sto-pr-t"><b><StarFill size={14} className="clf-set-star" />{t("clf.settings.row")}</b><span>{closeFriends.count ? t("clf.settings.rowSub", { n: closeFriends.count }) : t("clf.settings.rowEmpty")}</span></span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ) : null}
          {navRow("hide", t("sto.set.hide"), hidden.length ? namesLine(hidden) : t("sto.set.hideNone"), "sto-row-hide")}
          {navRow("replies", t("sto.set.replies"), settings.replies === "off" ? t("sto.set.repliesOff") : t("sto.set.repliesFriends"), "sto-row-replies")}
          {navRow("muted", t("sto.set.muted"), muted.length ? namesLine(muted) : t("sto.set.mutedNone"), "sto-row-muted")}
        </div>
        <p className="sto-pset-note"><Info size={14} aria-hidden="true" />{t("sto.set.note")}</p>
        <div className="sto-pset-sec">{t("sto.set.notifSec")}</div>
        <div className="sto-pset-card">
          <div className="sto-pr">
            <span className="sto-pr-t"><b>{t("sto.set.notifyRepliesShort")}</b></span>
            <S4gSwitch on={settings.notifyReplies} onChange={(v) => save({ notifyReplies: v })} label={t("sto.set.notifyReplies")} testId="sto-sw-replies" />
          </div>
          <div className="sto-pr">
            <span className="sto-pr-t"><b>{t("sto.set.notifyNew")}</b><span>{settings.notifyNew ? t("sto.set.notifyNewOn") : t("sto.set.notifyNewOff")}</span></span>
            <S4gSwitch on={settings.notifyNew} onChange={(v) => save({ notifyNew: v })} label={t("sto.set.notifyNew")} testId="sto-sw-new" />
          </div>
          <YearPrivacyRow phone />
        </div>
        {sheets}
      </section>
    );
  }

  return (
    <section className="s4g-blk sto-set" data-testid="sto-settings" aria-labelledby="sto-set-h">
      <div className="s4g-card sto-card">
        <div className="sto-cr is-head">
          <span className="sto-tile" aria-hidden="true"><CircleDashed size={18} /></span>
          <div className="sto-ct"><b id="sto-set-h">{t("sto.set.title")}</b><span>{t("sto.set.sub")}</span></div>
        </div>
        <div className="sto-cr" data-testid="sto-row-who">
          <div className="sto-ct"><b>{t("sto.set.who")}</b><span>{t("sto.set.whoDesc")}</span></div>
          <div className="sto-optline">
            <span className="sto-radio" aria-hidden="true" />
            <b>{t("sto.set.friendsOnly")}</b>
            <span className="sto-lockchip"><Lock size={13} weight="fill" aria-hidden="true" />{t("sto.set.fixed")}</span>
          </div>
        </div>
        {closeFriends.ready ? (
          <div className="sto-cr" data-testid="clf-settings-row">
            <div className="sto-ct"><b>{t("clf.settings.row")}</b><span>{closeFriends.count ? t("clf.settings.rowSub", { n: closeFriends.count }) : t("clf.settings.rowEmpty")}</span></div>
            <div className="sto-pills">
              <button type="button" className="sto-pill is-btn clf-set-btn" onClick={() => openCloseFriends()} data-testid="clf-settings-edit">
                <StarFill size={13} />
                {t("clf.settings.manage")}
              </button>
            </div>
          </div>
        ) : null}
        <div className="sto-cr" data-testid="sto-row-hide">
          <div className="sto-ct"><b>{t("sto.set.hide")}</b><span>{t("sto.set.hideDesc")}</span></div>
          <div className="sto-pills">
            {hidden.slice(0, 2).map((u) => <PersonPill key={u.id} user={u} />)}
            {hidden.length > 2 ? <span className="sto-pill">{t("sto.set.more", { n: hidden.length - 2 })}</span> : null}
            <button type="button" className="sto-pill is-btn" onClick={() => setSheet("hide")} data-testid="sto-hide-edit">
              <Pencil size={13} aria-hidden="true" />
              {t("sto.set.edit")}
            </button>
          </div>
        </div>
        <div className="sto-cr" data-testid="sto-row-replies">
          <div className="sto-ct"><b>{t("sto.set.replies")}</b><span>{t("sto.set.repliesDesc")}</span></div>
          <S4gSeg
            label={t("sto.set.replies")}
            value={settings.replies}
            onChange={(v) => save({ replies: v })}
            className="sto-seg"
            options={[
              { value: "friends", label: t("sto.set.repliesFriends") },
              { value: "off", label: t("sto.set.repliesOff") },
            ]}
          />
        </div>
        <div className="sto-cr" data-testid="sto-row-muted">
          <div className="sto-ct"><b>{t("sto.set.muted")}</b><span>{t("sto.set.mutedDesc")}</span></div>
          <div className="sto-pills">
            {muted.length ? (
              muted.slice(0, 4).map((u) => (
                <PersonPill
                  key={u.id}
                  user={u}
                  onClick={() => unmute(u)}
                  label={t("sto.set.unmuteAria", { name: resolveDisplayName(u) || u.username || "" })}
                  testId={`sto-muted-${u.id}`}
                />
              ))
            ) : (
              <span className="sto-none">{t("sto.set.mutedNone")}</span>
            )}
            {muted.length > 4 ? (
              <button type="button" className="sto-pill is-btn" onClick={() => setSheet("muted")}>{t("sto.set.more", { n: muted.length - 4 })}</button>
            ) : null}
          </div>
        </div>
        <div className="sto-cr" data-testid="sto-row-notify">
          <div className="sto-ct"><b>{t("sto.set.notifyReplies")}</b><span>{t("sto.set.notifyRepliesDesc")}</span></div>
          <S4gSwitch on={settings.notifyReplies} onChange={(v) => save({ notifyReplies: v })} label={t("sto.set.notifyReplies")} testId="sto-sw-replies" />
        </div>
        <div className="sto-cr" data-testid="sto-row-notify-new">
          <div className="sto-ct"><b>{t("sto.set.notifyNew")}</b><span>{settings.notifyNew ? t("sto.set.notifyNewOn") : t("sto.set.notifyNewOff")}</span></div>
          <S4gSwitch on={settings.notifyNew} onChange={(v) => save({ notifyNew: v })} label={t("sto.set.notifyNew")} testId="sto-sw-new" />
        </div>
        <YearPrivacyRow />
      </div>
      {sheets}
    </section>
  );
}

/** "Başkaları ne görüyor" for stories: friend sees, server member / others never do. */
export function StoryWhoSees({ story, me }) {
  const { t } = useLocale();
  if (!story || story.status !== "ok") return null;
  const name = resolveDisplayName(me) || me?.username || "";
  const av = (ring) => (
    <span className="sto-pv-av">
      <Avatar name={name} size={34} user={me} frame={false} />
      {ring ? <RingSvg state="own" size={34} /> : null}
    </span>
  );
  const rows = [
    { id: "friend", ring: true, title: t("sto.who.friend"), desc: t("sto.who.friendDesc"), ok: true },
    { id: "member", ring: false, title: t("sto.who.member"), desc: t("sto.who.memberDesc"), ok: false },
    { id: "others", ring: false, title: t("sto.who.others"), desc: t("sto.who.memberDesc"), ok: false },
  ];
  return (
    <section className="s4g-card sto-who" aria-labelledby="sto-who-h" data-testid="sto-who">
      <h4 id="sto-who-h">{t("sto.who.title")}</h4>
      {rows.map((r) => (
        <div key={r.id} className="sto-pv" data-testid={`sto-who-${r.id}`}>
          {av(r.ring)}
          <div className="sto-pt"><b>{r.title}</b><span>{r.desc}</span></div>
          <span className={`sto-pill ${r.ok ? "is-ok" : "is-no"}`}>
            {r.ok ? <Check size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
            {r.ok ? t("sto.who.sees") : t("sto.who.cannot")}
          </span>
        </div>
      ))}
    </section>
  );
}
