/**
 * Composer picker parts for server emoji and stickers (draft C, docs/design/server-emoji/draft-c.*).
 * Rendered inside the existing `.emoji-picker` of MessageComposer (desktop popover and the
 * phone sheet share it):
 *   - ExpressionTabs: Emoji / Çıkartma / GIF + close;
 *   - ExpressionSearch: one field over this server, the other servers and the standard set;
 *   - ServerEmojiSections: Favoriler, this server, other servers (Descall+ badge, locked without it);
 *   - StickerPacks: the Çıkartma tab, split into packs (Favoriler, servers, Descall), 3 columns on phones;
 *   - PickerFooter: the hovered item with its server and the Favoride toggle.
 * Pure rules live in lib/serverExpressionsPanel.js.
 */
import { useMemo, useState, useSyncExternalStore } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { Search, Smile, Star, Sticker, GifIcon, X, Lock } from "../../ui/Icon";
import { expressionsOfServer, serverExpressionsVersion, subscribeServerExpressions } from "../../../lib/serverEmojis";
import { isFavorite, matchesQuery, pickerSections, serverInitials, stickerPacks } from "../../../lib/serverExpressionsPanel";
import { toggleFavorite, useExpressionLibrary } from "../../../hooks/useExpressionLibrary";
import { useToast } from "../../../context/ToastContext";
import "../../../styles/server-expressions.css";

export function ExpressionTabs({ tab, onTab, onGif, onClose }) {
  const { t } = useLocale();
  return (
    <div className="emoji-picker-header sxp-tabs" role="tablist" aria-label={t("Emojis")}>
      <button type="button" role="tab" aria-selected={tab === "emoji"} className={`sxp-tab${tab === "emoji" ? " is-on" : ""}`} onClick={() => onTab("emoji")} data-testid="sxp-tab-emoji">
        <Smile size={15} /><span>{t("sxp.picker.emoji")}</span>
      </button>
      <button type="button" role="tab" aria-selected={tab === "sticker"} className={`sxp-tab${tab === "sticker" ? " is-on" : ""}`} onClick={() => onTab("sticker")} data-testid="sxp-tab-sticker">
        <Sticker size={15} /><span>{t("sxp.picker.sticker")}</span>
      </button>
      {onGif ? (
        <button type="button" role="tab" aria-selected={false} className="sxp-tab" onClick={onGif} data-testid="sxp-tab-gif">
          <GifIcon size={15} /><span>{t("sxp.picker.gif")}</span>
        </button>
      ) : null}
      <button type="button" className="emoji-picker-close sxp-close" onClick={onClose} aria-label={t("Close")}><X size={14} /></button>
    </div>
  );
}

export function ExpressionSearch({ kind, value, onChange }) {
  const { t } = useLocale();
  const label = kind === "sticker" ? t("sxp.picker.searchSticker") : t("sxp.picker.search");
  return (
    <label className="sxp-search">
      <Search size={14} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} autoComplete="off" spellCheck={false} data-testid="sxp-search" />
    </label>
  );
}

function useLocalExpressions(serverId, kind) {
  const version = useSyncExternalStore(subscribeServerExpressions, serverExpressionsVersion, serverExpressionsVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (serverId ? expressionsOfServer(serverId, kind) : []), [serverId, kind, version]);
}

function SectionHead({ section, t }) {
  if (section.type === "fav") {
    return (
      <div className="sxp-secl">
        <Star size={13} /><span>{t("sxp.picker.favorites")}</span>
      </div>
    );
  }
  return (
    <div className="sxp-secl">
      {section.iconUrl ? <img className="sxp-sico" src={section.iconUrl} alt="" draggable={false} /> : <span className="sxp-sico" aria-hidden="true">{serverInitials(section.title)}</span>}
      <span className="sxp-secl-name">{section.title}</span>
      {section.type === "other" ? <span className="sxp-plus">{t("sxp.picker.plusBadge")}</span> : null}
      <span className="sxp-secl-n">{section.count}</span>
    </div>
  );
}

/** Emoji tab: Favoriler, this server, the other servers. Picks call onPick(item). */
export function ServerEmojiSections({ serverId, serverName, query = "", onPick, onHover }) {
  const { t } = useLocale();
  const lib = useExpressionLibrary(true);
  const local = useLocalExpressions(serverId, "emoji");
  const sections = useMemo(
    () => pickerSections({ kind: "emoji", serverId, serverName, local, mine: lib.mine, favorites: lib.favorites, plus: lib.plus, query }),
    [serverId, serverName, local, lib.mine, lib.favorites, lib.plus, query],
  );
  if (!sections.length) return null;
  return (
    <div className="sxp-sections" data-testid="sxp-emoji-sections">
      {sections.map((sec) => (
        <div key={sec.key} className={`emoji-category sxp-section is-${sec.type}${sec.locked ? " is-locked" : ""}`}>
          <SectionHead section={sec} t={t} />
          {sec.locked ? <p className="sxp-lock-note"><Lock size={12} />{t("sxp.picker.plusOnly")}</p> : null}
          <div className="emoji-grid sxp-egrid">
            {sec.items.map((it) => (
              <button
                key={`${sec.key}-${it.id}`}
                type="button"
                className="emoji-btn sxp-ebtn"
                disabled={sec.locked}
                onClick={() => onPick?.(it)}
                onMouseEnter={() => onHover?.({ ...it, sectionTitle: sec.type === "fav" ? "" : sec.title })}
                onFocus={() => onHover?.({ ...it, sectionTitle: sec.type === "fav" ? "" : sec.title })}
                title={`:${it.name}:`}
                aria-label={`:${it.name}:`}
                data-testid={`sxp-emoji-${it.name}`}
              >
                <img src={it.url} alt="" draggable={false} loading="lazy" decoding="async" />
                {it.animated ? <span className="sxp-gifb" aria-hidden="true">{t("sxp.picker.gif")}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Çıkartma tab: pack chips (Favoriler, this server, other servers, Descall) and a grid.
 * `builtin` = [{ id, token, src, label }] (lib/descallStickers.js); a server sticker sends its token.
 */
export function StickerPacks({ serverId, serverName, query = "", builtin = [], onSend, onHover, disabled = false }) {
  const { t } = useLocale();
  const { toast } = useToast();
  const lib = useExpressionLibrary(true);
  const local = useLocalExpressions(serverId, "sticker");
  const sections = useMemo(
    () => pickerSections({ kind: "sticker", serverId, serverName, local, mine: lib.mine, favorites: lib.favorites, plus: lib.plus, query }),
    [serverId, serverName, local, lib.mine, lib.favorites, lib.plus, query],
  );
  const builtinShown = useMemo(() => builtin.filter((s) => matchesQuery(t(s.label), query) || matchesQuery(s.id, query)), [builtin, query, t]);
  const packs = useMemo(() => stickerPacks(sections, { builtinCount: builtinShown.length }), [sections, builtinShown.length]);
  const [picked, setPicked] = useState(null);
  const firstFull = packs.find((p) => p.count > 0)?.key || "descall";
  const active = packs.some((p) => p.key === picked && p.count > 0) ? picked : firstFull;
  const section = sections.find((s) => s.key === active) || null;
  const star = async (it) => {
    const on = !isFavorite(lib.favorites, "sticker", it.id);
    const res = await toggleFavorite("sticker", it.id, on);
    if (!res.ok) toast(t(res.code === "favorites_full" ? "sxp.err.favorites_full" : "sxp.err.generic"), "error");
  };
  return (
    <div className="sxp-stickers" data-testid="sxp-sticker-tab">
      <div className="sxp-packs" role="tablist" aria-label={t("sxp.picker.sticker")}>
        {packs.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={p.key === active}
            className={`sxp-pack${p.key === active ? " is-on" : ""}`}
            disabled={p.count === 0}
            onClick={() => setPicked(p.key)}
            data-testid={`sxp-pack-${p.type}`}
          >
            {p.type === "fav" ? <Star size={13} /> : null}
            <span>{p.type === "fav" ? t("sxp.picker.favorites") : p.title}</span>
            {p.type === "server" ? <span className="sxp-pack-n">{p.count}</span> : null}
            {p.type === "other" ? <span className="sxp-plus is-sm">{t("sxp.picker.plusShort")}</span> : null}
          </button>
        ))}
      </div>
      {section?.locked ? <p className="sxp-lock-note"><Lock size={12} />{t("sxp.picker.plusOnly")}</p> : null}
      <div className="sxp-sgrid">
        {active === "descall"
          ? builtinShown.map((st) => (
            <div key={st.id} className="sxp-stile">
              <button type="button" className="sxp-sbtn" onClick={() => onSend?.(st.token)} disabled={disabled} title={t(st.label)} aria-label={t(st.label)} data-testid={`sxp-ds-${st.id}`}>
                <img src={st.src} alt="" draggable={false} />
              </button>
            </div>
          ))
          : (section?.items || []).map((it) => {
            const fav = isFavorite(lib.favorites, "sticker", it.id);
            return (
              <div key={it.id} className="sxp-stile">
                <button
                  type="button"
                  className="sxp-sbtn"
                  onClick={() => onSend?.(it.token)}
                  onMouseEnter={() => onHover?.({ ...it, sectionTitle: section.type === "fav" ? "" : section.title })}
                  onFocus={() => onHover?.({ ...it, sectionTitle: section.type === "fav" ? "" : section.title })}
                  disabled={disabled || it.locked}
                  title={it.description || it.name}
                  aria-label={it.description || it.name}
                  data-testid={`sxp-sticker-${it.name}`}
                >
                  <img src={it.url} alt="" draggable={false} loading="lazy" decoding="async" />
                </button>
                {lib.favoritesReady && !it.locked ? (
                  <button type="button" className={`sxp-star${fav ? " is-on" : ""}`} onClick={() => star(it)} aria-pressed={fav} aria-label={fav ? t("sxp.picker.unfav") : t("sxp.picker.fav")} title={fav ? t("sxp.picker.unfav") : t("sxp.picker.fav")}>
                    <Star size={13} weight={fav ? "fill" : "regular"} />
                  </button>
                ) : null}
              </div>
            );
          })}
      </div>
      {active !== "descall" && section && !section.items.length ? <p className="sxp-empty">{t("sxp.picker.empty")}</p> : null}
    </div>
  );
}

/** Hovered item: image, :name:, server, Favoride toggle (emoji are pinned here). */
export function PickerFooter({ item, kind = "emoji" }) {
  const { t } = useLocale();
  const { toast } = useToast();
  const lib = useExpressionLibrary(true);
  if (!item) return null;
  const fav = isFavorite(lib.favorites, kind, item.id);
  const flip = async () => {
    const res = await toggleFavorite(kind, item.id, !fav);
    if (!res.ok) toast(t(res.code === "favorites_full" ? "sxp.err.favorites_full" : "sxp.err.generic"), "error");
  };
  return (
    <div className="sxp-pfoot" data-testid="sxp-footer">
      <img src={item.url} alt="" draggable={false} />
      <div className="sxp-pfoot-t">
        <span className="sxp-mono">{kind === "emoji" ? `:${item.name}:` : item.name}</span>
        {item.sectionTitle ? <span className="sxp-dim"> · {item.sectionTitle}</span> : null}
      </div>
      {lib.favoritesReady && !item.locked ? (
        <button type="button" className={`sxp-chip${fav ? " is-on" : ""}`} onClick={flip} aria-pressed={fav} data-testid="sxp-fav-toggle">
          <Star size={13} weight={fav ? "fill" : "regular"} />
          <span>{fav ? t("sxp.picker.unfav") : t("sxp.picker.fav")}</span>
        </button>
      ) : null}
    </div>
  );
}
