/*
 * "Yeni neler var" dialog of the Tauri desktop app (4.6.0, owner pick draft B "Solda sürüm
 * listesi", docs/design/whats-new/). Left: the new version, then every version the user skipped
 * (newest first); right: the selected version's own page (Yeni / Daha iyi / Düzeltmeler).
 * mode "update" = opened after an update (from -> to), mode "browse" = Settings > Desktop app >
 * Release notes (the current version and everything before it). Rules: lib/whatsNew.js.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import Modal from "../ui/Modal";
import CloseButton from "../ui/CloseButton.jsx";
import { WnIcon } from "./whatsNewIcons.jsx";
import "../../styles/whats-new.css";
import { compareVersions, groupItems, noteCopy, pagesBetween, stepVersion, visibleAt } from "../../lib/whatsNew.js";

const KIND_KEY = { new: "wn.kindNew", better: "wn.kindBetter", fix: "wn.kindFix" };
const SEC_KEY = { new: "wn.secNew", better: "wn.secBetter", fix: "wn.secFix" };

function formatDate(iso, locale) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!m) return "";
  try {
    return new Intl.DateTimeFormat(locale || "en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))),
    );
  } catch {
    return iso;
  }
}

/** The two groups of the left list for a mode. */
export function listGroups(notes, { mode, from, to, current }) {
  if (mode === "update") {
    const { current: top, skipped, all } = pagesBetween(notes, from, to);
    const head = top || all[0] || null;
    return { head, rest: head === top ? skipped : all.slice(1) };
  }
  const all = visibleAt(notes, current).filter((n) => !current || compareVersions(n.version, current) <= 0);
  return { head: all[0] || null, rest: all.slice(1) };
}

export default function WhatsNewDialog({ open, notes, mode = "update", from, to, current, initial, onClose }) {
  const { t, locale } = useLocale();
  const { head, rest } = useMemo(() => listGroups(notes, { mode, from, to, current }), [notes, mode, from, to, current]);
  const order = useMemo(() => [head, ...rest].filter(Boolean).map((n) => n.version), [head, rest]);
  const [selected, setSelected] = useState(() => (initial && order.includes(initial) ? initial : order[0] || null));
  const pageRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (open) setSelected(initial && order.includes(initial) ? initial : order[0] || null);
  }, [open, initial, order]);

  useEffect(() => {
    if (pageRef.current) pageRef.current.scrollTop = 0;
    const row = listRef.current?.querySelector?.(`[data-version="${selected}"]`);
    row?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  const note = useMemo(() => [head, ...rest].find((n) => n && n.version === selected) || head, [head, rest, selected]);

  const onKeyDown = useCallback(
    (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();
      const next = stepVersion(order, selected, e.key === "ArrowUp" ? -1 : 1);
      if (next) {
        setSelected(next);
        listRef.current?.querySelector?.(`[data-version="${next}"]`)?.focus?.();
      }
    },
    [order, selected],
  );

  if (!head || !note) return null;

  const copy = noteCopy(note, locale);
  const isHead = note === head;
  const date = formatDate(note.date, locale);
  let eyebrow;
  if (mode === "update") eyebrow = t(isHead && note.version === to ? "wn.eyebrowNew" : "wn.eyebrowSkipped", { date });
  else eyebrow = t(isHead ? "wn.eyebrowCurrent" : "wn.eyebrowOlder", { date });
  const idx = order.indexOf(note.version);
  const nextVersion = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : null;

  const row = (n) => {
    const on = n.version === note.version;
    const count = noteCopy(n, locale).items.length;
    return (
      <button
        key={n.version}
        type="button"
        role="tab"
        id={`wn-tab-${n.version}`}
        aria-selected={on}
        aria-controls="wn-page"
        tabIndex={on ? 0 : -1}
        data-version={n.version}
        className={`wn-row${on ? " is-on" : ""}`}
        onClick={() => setSelected(n.version)}
      >
        <span className="wn-row-main">
          <span className="wn-row-v">{n.version}</span>
          <span className="wn-row-d">{formatDate(n.date, locale)}</span>
        </span>
        <span className="wn-row-n">{t("wn.changes", { count })}</span>
      </button>
    );
  };

  return (
    <Modal open={open} onClose={onClose} className="wn-card">
      <div className="wn" onKeyDown={onKeyDown}>
        <aside className="wn-side">
          <h2 className="wn-title">{t(mode === "update" ? "wn.title" : "wn.browseTitle")}</h2>
          <p className="wn-sub">{mode === "update" && from ? t("wn.updated", { from, to }) : t("wn.browseSub")}</p>
          <div className="wn-list" role="tablist" aria-orientation="vertical" aria-label={t("wn.listLabel")} ref={listRef}>
            <div className="wn-grp">{t(mode === "update" ? "wn.groupNew" : "wn.groupCurrent")}</div>
            {row(head)}
            {rest.length ? (
              <>
                <div className="wn-grp">{mode === "update" ? t("wn.groupSkipped", { count: rest.length }) : t("wn.groupOlder")}</div>
                {rest.map(row)}
              </>
            ) : null}
          </div>
          {order.length > 1 ? <p className="wn-keys">{t("wn.keysHint")}</p> : null}
        </aside>
        <section className="wn-body">
          <CloseButton className="wn-x" onClick={onClose} label={t("wn.close")} />
          <div className="wn-page" id="wn-page" role="tabpanel" aria-labelledby={`wn-tab-${note.version}`} ref={pageRef} tabIndex={-1}>
            <div className={`wn-hero${isHead ? "" : " is-older"}`}>
              <div className="wn-eyebrow">{eyebrow}</div>
              <h3 className="wn-hero-title">{copy.title}</h3>
              <p className="wn-hero-sub">{t("wn.heroLine", { version: note.version, summary: copy.summary })}</p>
              <span className="wn-glyph">
                <WnIcon name={note.hero} size={72} weight="fill" />
              </span>
            </div>
            {groupItems(copy.items).map((g) => (
              <div className="wn-sec" key={g.kind}>
                <h4 className="wn-sec-h">{t(SEC_KEY[g.kind])}</h4>
                <ul className="wn-items">
                  {g.items.map((it, i) => (
                    <li className="wn-item" key={`${g.kind}-${i}`}>
                      <span className="wn-item-ic">
                        <WnIcon name={it.icon} size={20} />
                      </span>
                      <span className="wn-item-tx">
                        <span className="wn-item-t">
                          {it.title} <span className={`wn-kind is-${g.kind}`}>{t(KIND_KEY[g.kind])}</span>
                        </span>
                        <span className="wn-item-d">{it.text}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <footer className="wn-ft">
            <span className="wn-hint">{t("wn.reopenHint")}</span>
            {nextVersion ? (
              <button type="button" className="wn-btn" onClick={() => setSelected(nextVersion)}>
                {t("wn.next", { version: nextVersion })}
              </button>
            ) : null}
            <button type="button" className="wn-btn is-pri" onClick={onClose}>
              {t("wn.done")}
            </button>
          </footer>
        </section>
      </div>
    </Modal>
  );
}
