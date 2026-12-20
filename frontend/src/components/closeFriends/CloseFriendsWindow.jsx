/**
 * Yakın arkadaşlar list window (close-friends draft A "Instagram gibi", screen 3,
 * docs/design/close-friends/draft-a.*): green tile + "Yakın arkadaşlar" + "Yalnızca sen
 * görürsün…" + close, search "Arkadaşlarında ara", green segmented tabs "Listen · n" /
 * "Öneriler" / "Tümü · n", sections LİSTEN and ÖNERİLER · EN ÇOK YAZIŞTIKLARIN with round green
 * checks, footer "n kişi seçili…" + green "Bitti". Desktop = 560 px window over the blurred app,
 * phones = bottom sheet. The checks edit a draft; "Bitti" saves the whole list (PUT /api/close-friends)
 * and closing without it keeps the stored list.
 *
 * Opened by `openCloseFriends()` (Arkadaşlar page header, composer "Listeyi düzenle", Ayarlar >
 * Gizlilik > Hikâyeler, the composer's empty "Yakın arkadaşlar" choice). StoryHost mounts it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import Avatar from "../ui/Avatar.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import { resolveDisplayName } from "../../lib/userProfile";
import { MAX_SIZE, TABS, sameIds, sectionsFor, toggleId } from "../../lib/closeFriends/model";
import { cachedCloseFriendsManage, loadCloseFriendsManage, saveCloseFriendsList } from "../../lib/closeFriends/store";
import { isPhoneLayout } from "../../lib/stories/layout.js";
import { showToast } from "../../lib/toastBus";
import { CfCheck, CfSearch, CfX, StarFill } from "./cfIcons.jsx";
import "../../styles/close-friends.css";

function Row({ person, onToggle, t, sub }) {
  const name = resolveDisplayName(person) || person.username || "";
  return (
    <button
      type="button"
      className={`clf-it${person.on ? " is-on" : ""}`}
      role="checkbox"
      aria-checked={person.on}
      aria-label={person.on ? t("clf.win.remove", { name }) : t("clf.win.add", { name })}
      onClick={() => onToggle(person)}
      data-testid={`clf-row-${person.username || person.id}`}
    >
      <Avatar user={person} name={name} imageUrl={person.avatarUrl || null} size={40} frame={false} animate="never" />
      <span className="clf-it-t">
        <b>{name}</b>
        <small>{sub}</small>
      </span>
      <span className={`clf-chk${person.on ? " on" : ""}`} aria-hidden="true">
        {person.on ? <CfCheck size={14} weight="bold" /> : null}
      </span>
    </button>
  );
}

export default function CloseFriendsWindow({ onClose, initialTab = "list" }) {
  const { t } = useLocale();
  const rootRef = useRef(null);
  const [phone] = useState(isPhoneLayout);
  const [data, setData] = useState(() => cachedCloseFriendsManage());
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState(TABS.includes(initialTab) ? initialTab : "list");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(() => (cachedCloseFriendsManage()?.list || []).map((p) => String(p.id).toLowerCase()));
  const [stored, setStored] = useState(draft);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState(null);
  const touched = useRef(false);

  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current?.querySelector(".clf-seg button[aria-selected='true']"), allowTextFocus: false, textFallback: false });

  const load = useCallback(() => {
    setFailed(false);
    loadCloseFriendsManage()
      .then((r) => {
        setData(r);
        const ids = (r.list || []).map((p) => String(p.id).toLowerCase());
        setStored(ids);
        if (!touched.current) setDraft(ids);
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const close = useCallback(() => {
    if (!saving) onClose?.();
  }, [onClose, saving]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  const max = data?.max || MAX_SIZE;
  const friends = data?.friends || [];
  const sections = useMemo(
    () => sectionsFor(tab, { friends, suggestions: data?.suggestions || [], draft, query, listOrder: stored }),
    [tab, friends, data?.suggestions, draft, query, stored],
  );

  const toggle = (person) => {
    const r = toggleId(draft, person.id, { max });
    if (!r.ok) {
      if (r.code === "full") setNote(t("clf.win.full", { n: max }));
      return;
    }
    touched.current = true;
    setNote(null);
    setDraft(r.ids);
  };

  const done = async () => {
    if (saving) return;
    if (sameIds(draft, stored)) {
      onClose?.();
      return;
    }
    setSaving(true);
    try {
      await saveCloseFriendsList(draft);
      showToast(t("clf.toast.saved"), "success", { subtitle: t("clf.toast.privateSub") });
      onClose?.();
    } catch (err) {
      setSaving(false);
      setNote(err?.code === "too_many" ? t("clf.win.full", { n: max }) : t("clf.toast.failed"));
    }
  };

  const secTitle = (key) => (key === "list" ? t("clf.win.secList") : key === "suggest" ? t("clf.win.secSuggest") : t("clf.win.secAll"));
  const subOf = (p, key) => (key === "suggest" && p.messages ? t("clf.win.messages", { n: p.messages }) : `@${p.username || ""}`);

  let body;
  if (!data && !failed) body = <div className="clf-empty" role="status"><span className="clf-spin" aria-hidden="true" />{t("clf.win.loading")}</div>;
  else if (failed && !data) {
    body = (
      <div className="clf-empty" role="alert">
        {t("clf.win.loadFailed")}
        <button type="button" className="clf-btn ghost sm" onClick={load}>{t("clf.win.retry")}</button>
      </div>
    );
  } else if (data && !data.ready) body = <div className="clf-empty">{t("clf.win.notReady")}</div>;
  else if (!friends.length) body = <div className="clf-empty">{t("clf.win.noFriends")}</div>;
  else if (!sections.length) {
    body = <div className="clf-empty">{query.trim() ? t("clf.win.emptySearch") : tab === "suggest" ? t("clf.win.emptySuggest") : t("clf.win.emptyList")}</div>;
  } else {
    body = sections.map((s) => (
      <div key={s.key} className="clf-sec" role="group" aria-label={secTitle(s.key)}>
        <div className="clf-gh">{secTitle(s.key)}</div>
        {s.people.map((p) => <Row key={p.id} person={p} onToggle={toggle} t={t} sub={subOf(p, s.key)} />)}
      </div>
    ));
  }

  const tabs = [
    { k: "list", label: t("clf.win.tabList", { n: draft.length }) },
    { k: "suggest", label: t("clf.win.tabSuggest") },
    { k: "all", label: t("clf.win.tabAll", { n: friends.length }) },
  ];

  return (
    <OverlayPortal>
      <div
        className={`clf-scrim${phone ? " is-phone" : ""}`}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        data-testid="clf-window-scrim"
      >
        <div ref={rootRef} className={`clf-lm clf-glass${phone ? " is-phone" : ""}`} role="dialog" aria-modal="true" aria-labelledby="clf-lm-title" tabIndex={-1} data-testid="clf-window">
          {phone ? <div className="clf-grab" aria-hidden="true" /> : null}
          <div className="clf-hd">
            <span className="clf-gtile" aria-hidden="true"><StarFill size={20} /></span>
            <div className="clf-hd-t">
              <h2 id="clf-lm-title">{t("clf.title")}</h2>
              <p>{t("clf.win.sub")}</p>
            </div>
            <button type="button" className="clf-x" onClick={close} aria-label={t("clf.win.close")} data-testid="clf-close">
              <CfX size={16} weight="bold" />
            </button>
          </div>
          <label className="clf-sr">
            <CfSearch size={15} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("clf.win.search")}
              aria-label={t("clf.win.search")}
              data-testid="clf-search"
            />
          </label>
          <div className="clf-tabs">
            <div className="clf-seg" role="tablist">
              {tabs.map((x) => (
                <button key={x.k} type="button" role="tab" aria-selected={tab === x.k} className={tab === x.k ? "on" : ""} onClick={() => setTab(x.k)} data-testid={`clf-tab-${x.k}`}>
                  {x.label}
                </button>
              ))}
            </div>
          </div>
          <div className="clf-lst">{body}</div>
          <div className="clf-ft">
            <small aria-live="polite">{note || t("clf.win.footer", { n: draft.length })}</small>
            <button type="button" className="clf-btn grn" onClick={done} disabled={saving || (data && !data.ready)} data-testid="clf-done">
              {saving ? t("clf.win.saving") : t("clf.win.done")}
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
