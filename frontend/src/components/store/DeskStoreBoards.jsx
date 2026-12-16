/**
 * Home page of the desktop Store under "Günün ürünleri" (owner pick desk-store-fill draft A
 * "Set panoları", docs/design/desk-store-fill/draft-a.*):
 *   - "Bu dönemin setleri": both rotation sets of the period as large panels (cover banner,
 *     SET chip, piece count, time left, name, one-line tagline; the pieces 3 x 3 with art,
 *     name, category, price or owned state; set price, discount, Üzerimde dene, Seti incele),
 *   - the closed night market as one strip (window, cards, flips, best discount, countdown),
 *     from what the server sends for the next night; no strip while a night is open.
 * Only what Market 2.0 sells now (lib/deskStore.js buildSetBoards / nightClosedInfo). Styles:
 * styles/desk-store.css (dst-board*, dst-pc*, dst-ngt*). Strings: dstore.boards.* / dstore.nightStrip.*.
 */
import { Check, Clock, Hanger, Layers, Moon } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, formatTime } from "../../i18n/format.js";
import { localText } from "../../lib/shop2Logic.js";
import { trPercentDative } from "../../lib/deskStore.js";
import { trLocativeTime } from "../../lib/trSuffix.js";
import Shop2Art from "../shop2/Shop2Art.jsx";
import { assetSrc } from "../shop2/Shop2Preview.jsx";
import { Price, useDuration, useItemLabels, useItemName, useRowKeys } from "./DeskStoreParts.jsx";

/** One piece of a set: art, name, category (rarity dot), price or owned / worn. */
function PieceRow({ entry, me, onOpen, rowRef, onKeyNav, index }) {
  const { t } = useLocale();
  const nameOf = useItemName();
  const labels = useItemLabels()(entry.item);
  const name = nameOf(entry.item);
  const state = entry.equipped ? t("dstore.card.equipped") : entry.owned ? t("dstore.card.owned") : null;
  return (
    <div
      ref={rowRef}
      className={`dst-pc${entry.owned ? " is-owned" : ""}`}
      role="button"
      tabIndex={0}
      data-store-piece={entry.id}
      data-store-source={entry.source}
      aria-label={state ? `${name}, ${state}` : name}
      onClick={() => onOpen?.(entry, "buy")}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen?.(entry, "buy");
          return;
        }
        onKeyNav?.(e, index);
      }}
    >
      <span className="dst-pc-art">
        {/* Banners fill their thumb (cover); the rest sit whole on the scaled stage. */}
        <Shop2Art item={entry.item} size="slot" fit={entry.category !== "banner"} me={me} />
      </span>
      <span className="dst-pc-tx">
        <span className="dst-pc-nm">{name}</span>
        <span className="dst-pc-meta">
          {/* Short slot label ("Çerçeve", "Ses kutusu"): the full category is in the title. */}
          <span className={`dst-rar is-${labels.rarityId}`} title={`${labels.category} · ${labels.rarity}`}><i /><span className="dst-rar-t">{t(`shop2.inv.slot.${entry.category}`)}</span></span>
          {entry.equipped ? (
            <span className="dst-state is-eq"><Check size={12} weight="bold" />{t("dstore.card.equipped")}</span>
          ) : entry.owned ? (
            <span className="dst-state">{t("dstore.card.owned")}</span>
          ) : (
            <Price price={entry.price} base={entry.base} />
          )}
        </span>
      </span>
    </div>
  );
}

/** One set panel. */
function SetBoard({ board, me, onOpen, onInspect, onTry }) {
  const { t, locale } = useLocale();
  const dur = useDuration();
  const { setRef, onKeyNav } = useRowKeys(board.pieces.length);
  const name = localText(board.name, locale);
  const tagline = board.tagline ? localText(board.tagline, locale) : "";
  const cover = board.cover ? assetSrc(board.cover, "asset") || assetSrc(board.cover) : null;
  const palette = board.palette?.length ? board.palette : ["#2B3470", "#141526"];
  const left = dur(board.endsAt);
  return (
    <article className="dst-board" aria-label={t("dstore.boards.setLabel", { name })} data-store-board={board.key}>
      <div className="dst-board-top">
        <span
          className="dst-board-art"
          aria-hidden="true"
          style={{ backgroundImage: [cover ? `url("${String(cover).replace(/"/g, "%22")}")` : null, `linear-gradient(135deg, ${palette[0]}, ${palette[palette.length - 1]})`].filter(Boolean).join(", ") }}
        />
        <span className="dst-board-shade" aria-hidden="true" />
        <div className="dst-board-eye">
          <span className="dst-bdg is-new">{t("dstore.hero.badge")}</span>
          {t("dstore.boards.pieces", { n: board.pieceCount || board.pieces.length })}
          {left ? <span className="dst-timer"><Clock size={12} />{t("dstore.boards.left", { time: left })}</span> : null}
        </div>
        <div className="dst-board-tx">
          <h3>{name}</h3>
          {tagline ? <p title={tagline}>{tagline}</p> : null}
        </div>
      </div>
      <div className="dst-board-pieces" role="list">
        {board.pieces.map((e, i) => (
          <div role="listitem" key={e.key} style={{ display: "contents" }}>
            <PieceRow entry={e} me={me} onOpen={onOpen} rowRef={setRef(i)} onKeyNav={onKeyNav} index={i} />
          </div>
        ))}
      </div>
      <div className="dst-board-foot">
        {board.complete ? (
          <span className="dst-board-own"><Check size={15} weight="bold" />{t("dstore.hero.allOwned")}</span>
        ) : (
          <>
            <Price price={board.pay} base={board.sum} big />
            {board.discountPct > 0 ? <span className="dst-save">{t("dstore.hero.save", { n: board.discountPct })}</span> : null}
          </>
        )}
        <span className="dst-grow" />
        <button type="button" className="dst-btn is-gho" onClick={() => onTry(board)} disabled={!board.detailLoaded} data-store-board-try="">
          <Hanger size={15} />{t("dstore.hero.try")}
        </button>
        <button type="button" className="dst-btn is-pri" onClick={() => onInspect(board)} data-store-board-inspect="">
          <Layers size={15} />{t("dstore.hero.inspect")}
        </button>
      </div>
    </article>
  );
}

/** "Bu dönemin setleri": section head + both panels (side by side when the store is wide). */
export function SetBoards({ boards, summary, endsAt, now, me, onOpen, onInspect, onTry }) {
  const { t } = useLocale();
  const dur = useDuration();
  if (!boards.length) return null;
  const left = dur(endsAt, now);
  return (
    <section aria-labelledby="dst-boards-h" data-store-boards="">
      <div className="dst-head">
        <Layers size={18} className="dst-ic" />
        <h2 className="dst-h2" id="dst-boards-h">{t("dstore.boards.title")}</h2>
        <span className="dst-cnt dst-boards-sub">{t("dstore.boards.sub", { sets: summary.sets, pieces: summary.pieces })}</span>
        <span className="dst-grow" />
        {left ? <span className="dst-cnt" data-store-boards-ends=""><Clock size={13} className="dst-ic" /> {t("dstore.boards.newSets", { time: left })}</span> : null}
      </div>
      <div className="dst-boards">
        {boards.map((b) => (
          <SetBoard key={b.key} board={b} me={me} onOpen={onOpen} onInspect={onInspect} onTry={onTry} />
        ))}
      </div>
    </section>
  );
}

/** The closed night market: when it opens, what it brings, countdown. */
export function NightStrip({ info, now }) {
  const { t, locale } = useLocale();
  const dur = useDuration();
  if (!info) return null;
  const tr = String(locale || "").toLowerCase().startsWith("tr");
  const from = formatTime(info.opensAt, locale);
  const to = info.closesAt ? formatTime(info.closesAt, locale) : null;
  const day = info.tonight ? "" : formatDate(info.opensAt, locale, { weekday: "long" });
  const timeVars = { time: from, timeLoc: tr ? trLocativeTime(from) : from, day };
  const title = info.tonight ? t("dstore.nightStrip.title", timeVars) : t("dstore.nightStrip.titleDay", timeVars);
  const parts = [];
  if (to) parts.push(info.tonight ? t("dstore.nightStrip.tonight", { from, to }) : t("dstore.nightStrip.window", { day, from, to }));
  let facts = "";
  if (info.cards && info.flips && info.discountMax) {
    facts = t("dstore.nightStrip.facts", { cards: info.cards, flips: info.flips, max: info.discountMax, maxDat: trPercentDative(info.discountMax) });
  } else if (info.cards && info.flips) {
    facts = t("dstore.nightStrip.factsNoMax", { cards: info.cards, flips: info.flips });
  }
  const sub = [parts.join(""), [facts, t("dstore.nightStrip.only")].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  const left = dur(info.opensAt, now);
  const deck = Math.min(8, info.cards || 6);
  return (
    <section className="dst-ngt" aria-label={t("dstore.night.title")} data-store-night-closed="">
      <span className="dst-ngt-ic" aria-hidden="true"><Moon size={20} /></span>
      <div className="dst-ngt-tx">
        <b>{title}</b>
        <small>{sub}</small>
      </div>
      <span className="dst-ngt-deck" aria-hidden="true">
        {Array.from({ length: deck }, (_, i) => <i key={i} style={{ "--i": i, "--mid": (deck - 1) / 2 }} />)}
      </span>
      {left ? (
        <span className="dst-ngt-count">
          <small>{t("dstore.nightStrip.opensIn")}</small>
          <b>{left}</b>
        </span>
      ) : null}
    </section>
  );
}
