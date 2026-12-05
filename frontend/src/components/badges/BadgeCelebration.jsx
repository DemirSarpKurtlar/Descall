// "Rozet kazandın" (owner pick: draft B "Kutlama", docs/design/badge-auto/draft-b.html).
// The screen darkens, light rays turn half a turn and stop, the collectible card flips from
// its back to its front, a few stars sparkle once. Several badges arrive as closed cards
// (one by one or "Hepsini aç"); a badge granted while the app was closed starts closed
// ("Bir rozetin var"). Share = story-size card (download / share sheet) or a badge card in a
// chat. Effects off / Reduce Motion = still card with a 200 ms fade. Rendered by
// SpecialBadgeHost for `via: "auto"` grants only (lib/badgeCelebration.js CELEBRATE_VIAS).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus.js";
import { Award, Calendar, ChevronRight, Clock, Copy, Download, Flame, Lock, MessageCircle, Moon, Phone, Share, Sparkles as SparkIcon, Users, X } from "../ui/Icon.jsx";
import { useBadgeCopy } from "./SpecialBadge.jsx";
import { ART_BY_ID, tierPalette } from "./specialBadgeArt.jsx";
import { BadgeCard, DescallTile, LockedNext, StoryPreview } from "./BadgeCelebrationParts.jsx";
import { formatSerial, holdersOf, useSpecialBadgeStore } from "../../lib/specialBadges";
import { motionLevel, nextLocked, openingMode, profileShareUrl, storyCardSvg, tierLook } from "../../lib/badgeCelebration.js";
import { formatDate, upper } from "../../i18n/format";
import { copyText } from "../../lib/copyText.js";
import "../../styles/badge-celebration.css";

const REASON_ICON = { ekim29: Calendar, yilbasi26: Calendar, yil1: Calendar, ilkarama: Phone, hergun: Flame, dost: Users, ilk100: Award, saat1000: Clock, gece: Moon };
const FLIP_STAGGER_MS = 420;

export default function BadgeCelebration({
  items = [],
  me = null,
  prefs = { celebrate: true, effects: true, sound: false, desktop: true },
  enabledAuto = [],
  owned = [],
  phone = false,
  reducedMotion = false,
  onClose,
  onWear,
  onProfile,
  onShareChat,
  onFlip,
  onShown,
  // Start state for the render selftest / design screenshots ("share", ids already flipped).
  initialView = "main",
  initialOpened = null,
}) {
  const { t, locale, name, desc, tierLabel, num } = useBadgeCopy();
  useSpecialBadgeStore(); // holder counts arrive with the catalog
  const still = motionLevel(prefs, { reducedMotion }) === "still";
  const [mode, setMode] = useState(() => openingMode(items));
  const [opened, setOpened] = useState(() => (Array.isArray(initialOpened)
    ? items.map((x) => x.id).filter((id) => initialOpened.includes(id))
    : openingMode(items) === "single" ? [items[0]?.id].filter(Boolean) : []));
  const [picked, setPicked] = useState(null);
  const [view, setView] = useState(initialView === "share" ? "share" : "main");
  const [busy, setBusy] = useState(false);
  const [shareMsg, setShareMsg] = useState("");
  const rootRef = useRef(null);
  const artRefs = useRef(new Map());
  const timers = useRef([]);
  const touch = useRef(null);

  // A new grant while the popup is open joins as a closed card.
  useEffect(() => {
    if (items.length >= 2 && mode !== "multi") setMode("multi");
  }, [items.length, mode]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // Tab stays in the popup, the app behind is inert, focus goes back to where it was on close.
  useModalFocus(true, rootRef, { initialFocus: rootRef });
  // Every card on screen counts as shown (this device stops, the others drop it).
  const idsKey = items.map((x) => x.id).join(",");
  useEffect(() => {
    if (idsKey) onShown?.(idsKey.split(","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  const ids = items.map((x) => x.id);
  const carRef = useRef(null);
  const allOpen = items.length > 0 && items.every((x) => opened.includes(x.id));
  const nextClosed = items.find((x) => !opened.includes(x.id)) || null;
  const pickedItem = items.find((x) => x.id === picked) || items[items.length - 1] || null;
  const focusItem = mode === "multi" ? (allOpen ? pickedItem : nextClosed) : items[0];

  // Phone carousel: the card to flip (or the picked one) sits in the middle.
  useEffect(() => {
    if (!phone || mode !== "multi" || !focusItem || !carRef.current) return;
    const node = carRef.current.querySelector(`[data-badge="${focusItem.id}"]`);
    node?.scrollIntoView?.({ inline: "center", block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [phone, mode, focusItem?.id, still]);

  const flip = useCallback((id) => {
    setOpened((list) => (list.includes(id) ? list : [...list, id]));
    if (mode === "closed") setMode("single");
    onFlip?.(id);
  }, [mode, onFlip]);

  const openAll = () => {
    const closed = items.filter((x) => !opened.includes(x.id));
    closed.forEach((x, i) => {
      timers.current.push(setTimeout(() => flip(x.id), still ? 0 : i * FLIP_STAGGER_MS));
    });
  };

  const close = useCallback(() => {
    if (busy) return;
    onClose?.();
  }, [busy, onClose]);

  const wear = async (id) => {
    if (!id || busy) return;
    setBusy(true);
    try {
      await onWear?.(id);
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (view === "share") setView("main");
      else close();
    }
  };
  const onTouchStart = (e) => {
    if (!phone || e.touches.length !== 1) return;
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start || !phone || view !== "main") return;
    const p = e.changedTouches?.[0];
    if (!p) return;
    if (p.clientY - start.y > 90 && Math.abs(p.clientX - start.x) < 60) close(); // pull down = Sonra
  };

  // ---- copy -----------------------------------------------------------------------------------------
  const serialOf = (item) => formatSerial(item?.serial);
  const tierOf = (id) => ART_BY_ID[id]?.tier || "nadir";
  const ribbonOf = (id) => upper(tierLabel(id), locale);
  const dateOf = (item) => formatDate(item?.grantedAt || Date.now(), locale, { day: "2-digit", month: "2-digit", year: "numeric" });
  const reasonText = (item) => {
    if (item?.reason?.key) {
      const v = t(item.reason.key, item.reason.vars);
      if (v && v !== item.reason.key) return v;
    }
    return desc(item?.id);
  };
  const fineOf = (item, key = "fine") => {
    const count = holdersOf(item.id);
    return count && count > 1
      ? t(`bcel.${key}`, { count, tier: tierLabel(item.id), serial: serialOf(item) })
      : t("bcel.fineNoCount", { tier: tierLabel(item.id), serial: serialOf(item) });
  };
  const cardProps = (item) => ({
    id: item.id,
    ribbon: ribbonOf(item.id),
    serial: serialOf(item),
    name: name(item.id),
    sub: t("bcel.cardAuto", { date: dateOf(item) }),
    footer: t("bcel.cardFooter"),
    tapLabel: t("bcel.tapFlip"),
    ariaLabel: t("bcel.aria.card", { name: name(item.id), tier: tierLabel(item.id), serial: serialOf(item) }),
    artRef: (el) => { if (el) artRefs.current.set(item.id, el); },
  });
  const cardState = (item) => (opened.includes(item.id) ? (still ? "open" : "flip") : "down");

  const next = useMemo(
    () => (phone ? null : nextLocked({ enabled: enabledAuto, owned, shown: ids, createdAt: me?.createdAt || null })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phone, enabledAuto, owned, ids.join(","), me?.createdAt],
  );

  // ---- share ----------------------------------------------------------------------------------------
  const shareUrl = profileShareUrl(me?.username);
  const shareItem = focusItem || items[0];
  const storyText = (item) => ({
    title: t("bcel.storyTitle", { name: me?.displayName || me?.username || "", badge: name(item.id) }),
    line: holdersOf(item.id) > 1
      ? t("bcel.storyLine", { tier: tierLabel(item.id), serial: serialOf(item), count: holdersOf(item.id) })
      : t("bcel.storyLineNoCount", { tier: tierLabel(item.id), serial: serialOf(item) }),
  });
  const storyBlob = async (item) => {
    const art = artRefs.current.get(item.id)?.querySelector("svg");
    const badgeSvg = art ? new XMLSerializer().serializeToString(art) : "";
    const { title, line } = storyText(item);
    const svg = storyCardSvg({
      badgeSvg,
      tier: tierOf(item.id),
      palette: tierPalette(item.id),
      ribbon: ribbonOf(item.id),
      serial: serialOf(item),
      name: name(item.id),
      sub: dateOf(item),
      title,
      line,
      url: shareUrl || "https://descall.com",
      footer: t("bcel.cardFooter"),
    });
    const img = new Image();
    const src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1920;
      canvas.getContext("2d").drawImage(img, 0, 0, 1080, 1920);
      return await new Promise((res) => canvas.toBlob(res, "image/png"));
    } finally {
      URL.revokeObjectURL(src);
    }
  };
  const flash = (msg) => {
    setShareMsg(msg);
    timers.current.push(setTimeout(() => setShareMsg(""), 2600));
  };
  const shareImage = async () => {
    if (!shareItem || busy) return;
    setBusy(true);
    try {
      const blob = await storyBlob(shareItem);
      if (!blob) throw new Error("no image");
      const filename = `descall-${shareItem.id}.png`;
      const file = typeof File !== "undefined" ? new File([blob], filename, { type: "image/png" }) : null;
      if (file && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        try {
          await navigator.share({ files: [file], text: storyText(shareItem).title, ...(shareUrl ? { url: shareUrl } : {}) });
          return;
        } catch (err) {
          if (err?.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      flash(t("bcel.shareSaved"));
    } catch {
      flash(t("bcel.shareFailed"));
    } finally {
      setBusy(false);
    }
  };
  const copyLink = async () => {
    if (!shareUrl) return;
    flash(t((await copyText(shareUrl)) ? "bcel.shareCopied" : "bcel.shareFailed"));
  };

  // ---- pieces -----------------------------------------------------------------------------------------
  const closeBtn = (
    <button type="button" className="bcel-close" onClick={close} aria-label={t("bcel.close")}>
      <X size={16} />
    </button>
  );
  const ReasonIcon = REASON_ICON[focusItem?.id] || SparkIcon;
  const heroSingle = (item) => (
    <div className="bcel-hero" key="open">
      <span className="bcel-chip"><DescallTile size={18} />{t("bcel.chipAuto")}</span>
      <h2 className="bcel-title" id="bcel-title">{t("bcel.title")}</h2>
      <div className="bcel-why"><ReasonIcon size={17} />{reasonText(item)}</div>
      <div className="bcel-fine">{fineOf(item, phone ? "fineShort" : "fine")}</div>
    </div>
  );
  const heroClosed = (item) => (
    <div className="bcel-hero" key="closed">
      <span className="bcel-chip is-plain"><Clock size={14} />{t("bcel.closedChip", { when: formatDate(item.grantedAt || Date.now(), locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })}</span>
      <h2 className="bcel-title" id="bcel-title">{t("bcel.closedTitle")}</h2>
      <div className="bcel-why"><SparkIcon size={16} />{t("bcel.closedWhy")}</div>
      <div className="bcel-fine">{t("bcel.closedFine")}</div>
    </div>
  );
  const shareBtn = (lg) => (
    <button type="button" className={`bcel-btn is-ghost${lg ? " is-lg" : ""}`} onClick={() => setView("share")}>
      <Share size={16} />{t("bcel.share")}
    </button>
  );

  let body;
  if (view === "share" && shareItem) {
    const { title, line } = storyText(shareItem);
    body = (
      <div className="bcel-share" role="group" aria-label={t("bcel.shareTitle")}>
        <StoryPreview card={cardProps(shareItem)} title={title} line={line} url={shareUrl || "https://descall.com"} />
        <div className="bcel-share-side">
          <h3>{t("bcel.shareTitle")}</h3>
          <button type="button" className="bcel-btn" onClick={shareImage} disabled={busy}>
            {typeof navigator !== "undefined" && navigator.share ? <Share size={16} /> : <Download size={16} />}
            {typeof navigator !== "undefined" && navigator.share ? t("bcel.shareNative") : t("bcel.shareDownload")}
          </button>
          {onShareChat ? (
            <button type="button" className="bcel-btn is-ghost" onClick={() => onShareChat(shareItem)}>
              <MessageCircle size={16} />{t("bcel.shareChat")}
            </button>
          ) : null}
          {shareUrl ? (
            <button type="button" className="bcel-btn is-ghost" onClick={copyLink}>
              <Copy size={16} />{t("bcel.shareCopy")}
            </button>
          ) : null}
          <button type="button" className="bcel-btn is-ghost" onClick={() => setView("main")}>{t("bcel.back")}</button>
          <div className="bcel-share-msg" role="status">{shareMsg}</div>
          <div className="bcel-share-note">{t("bcel.shareNote")}</div>
        </div>
      </div>
    );
  } else if (mode === "multi") {
    const total = items.length;
    const width = phone ? 190 : total <= 3 ? 236 : 180;
    const cards = items.map((item, index) => {
      const isFocus = focusItem?.id === item.id;
      // Desktop row of three: the middle card is the big one (draft B), the sides sit back.
      const isSide = !phone && total === 3 && index !== 1;
      const open = opened.includes(item.id);
      const flipIndex = opened.indexOf(item.id);
      return (
        <div
          key={item.id}
          className={`bcel-slot${isSide ? " is-side" : ""}${phone && isFocus ? " is-center" : ""}${allOpen ? " is-pick" : ""}${allOpen && isFocus ? " is-picked" : ""}`}
          onClick={allOpen ? () => setPicked(item.id) : undefined}
          data-badge={item.id}
        >
          <BadgeCard
            {...cardProps(item)}
            width={isSide ? Math.round(width * 186 / 236) : width}
            state={cardState(item)}
            delay={0}
            wobble={!still && isFocus && !open}
            sparkles={!still && open && flipIndex === opened.length - 1}
            sparkOffset={-0.35}
            onFlip={() => flip(item.id)}
            ariaLabel={open ? cardProps(item).ariaLabel : t("bcel.aria.closed")}
          />
          {!phone ? (
            <div className="bcel-slot-cap">
              {open
                ? <>{(() => { const I = REASON_ICON[item.id] || SparkIcon; return <I size={14} />; })()}{reasonText(item)}</>
                : <><Lock size={13} />{t("bcel.closedCap")}</>}
            </div>
          ) : null}
        </div>
      );
    });
    const prog = (
      <span className="bcel-prog" aria-live="polite">
        {items.map((x) => <i key={x.id} className={opened.includes(x.id) ? "is-on" : ""} />)}
        {t("bcel.progress", { opened: opened.length, total })}
      </span>
    );
    const wearLabel = allOpen && pickedItem ? t("bcel.wearThis", { name: name(pickedItem.id) }) : null;
    body = (
      <>
        <div className="bcel-hd">
          {prog}
          <h2 className="bcel-title" id="bcel-title">{allOpen ? t("bcel.allOpenTitle", { count: total }) : t("bcel.multiTitle", { count: total })}</h2>
          <div className="bcel-hd-sub">{allOpen ? t("bcel.pick") : t("bcel.multiSub")}</div>
        </div>
        {phone ? (
          <>
            <div
              ref={carRef}
              className="bcel-car"
              onScroll={(e) => {
                if (!allOpen) return;
                const el = e.currentTarget;
                const mid = el.scrollLeft + el.clientWidth / 2;
                let best = null;
                let bestD = Infinity;
                for (const node of el.querySelectorAll(".bcel-slot")) {
                  const d = Math.abs(node.offsetLeft + node.offsetWidth / 2 - mid);
                  if (d < bestD) { bestD = d; best = node.dataset.badge; }
                }
                if (best && best !== picked) setPicked(best);
              }}
            >
              {cards}
            </div>
            <div className="bcel-dots">
              {items.map((x) => (
                <button key={x.id} type="button" className={focusItem?.id === x.id ? "is-on" : ""} aria-label={t("bcel.aria.dot", { name: name(x.id) })} onClick={() => { setPicked(x.id); if (!opened.includes(x.id)) flip(x.id); }} />
              ))}
            </div>
            {allOpen && focusItem ? (
              <div className="bcel-hero" style={{ marginTop: 12 }}>
                <div className="bcel-why"><ReasonIcon size={16} />{reasonText(focusItem)}</div>
                <div className="bcel-fine">{t("bcel.swipe", { names: items.filter((x) => x.id !== focusItem.id).map((x) => name(x.id)).join(" · ") })}</div>
              </div>
            ) : null}
            <div className="bcel-pact">
              {allOpen ? (
                <>
                  <button type="button" className="bcel-btn" onClick={() => wear(pickedItem?.id)} disabled={busy}>{wearLabel}</button>
                  <div className="bcel-pact-row">{shareBtn(false)}<button type="button" className="bcel-btn is-ghost" onClick={close}>{t("bcel.later")}</button></div>
                </>
              ) : (
                <>
                  <button type="button" className="bcel-btn" onClick={() => nextClosed && flip(nextClosed.id)}>{t("bcel.flipNext")}</button>
                  <div className="bcel-pact-row">
                    <button type="button" className="bcel-btn is-ghost" onClick={openAll}>{t("bcel.openAll")}</button>
                    <button type="button" className="bcel-btn is-ghost" onClick={close}>{t("bcel.later")}</button>
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="bcel-trio">{cards}</div>
            <div className="bcel-cta" style={{ marginTop: 22 }}>
              {allOpen ? (
                <>
                  <button type="button" className="bcel-btn is-lg" onClick={() => wear(pickedItem?.id)} disabled={busy}>{wearLabel}</button>
                  {shareBtn(true)}
                  <button type="button" className="bcel-btn is-lg is-ghost" onClick={close}>{t("bcel.later")}</button>
                </>
              ) : (
                <>
                  <button type="button" className="bcel-btn is-lg" onClick={() => nextClosed && flip(nextClosed.id)}>{t("bcel.flipNext")}</button>
                  <button type="button" className="bcel-btn is-lg is-ghost" onClick={openAll}>{t("bcel.openAll")}</button>
                  <button type="button" className="bcel-btn is-lg is-ghost" onClick={close}>{t("bcel.later")}</button>
                </>
              )}
            </div>
          </>
        )}
      </>
    );
  } else if (items[0]) {
    const item = items[0];
    const closed = mode === "closed" && !opened.includes(item.id);
    body = (
      <>
        <BadgeCard
          {...cardProps(item)}
          width={phone ? 210 : 236}
          state={cardState(item)}
          delay={opened.includes(item.id) && mode === "single" && closedAtStart(items) ? 0 : 0.35}
          wobble={!still}
          sparkles={!still && !closed}
          sparkOffset={closedAtStart(items) ? -0.35 : 0}
          onFlip={() => flip(item.id)}
          ariaLabel={closed ? t("bcel.aria.closed") : cardProps(item).ariaLabel}
        />
        {closed ? heroClosed(item) : heroSingle(item)}
        {phone ? (
          <div className="bcel-pact">
            {closed ? (
              <>
                <button type="button" className="bcel-btn" onClick={() => flip(item.id)}>{t("bcel.flipCard")}</button>
                <button type="button" className="bcel-btn is-ghost" onClick={close}>{t("bcel.later")}</button>
              </>
            ) : (
              <>
                <button type="button" className="bcel-btn" onClick={() => wear(item.id)} disabled={busy}>{t("bcel.wear")}</button>
                <div className="bcel-pact-row">{shareBtn(false)}<button type="button" className="bcel-btn is-ghost" onClick={close}>{t("bcel.later")}</button></div>
              </>
            )}
          </div>
        ) : closed ? (
          <div className="bcel-cta">
            <button type="button" className="bcel-btn is-lg" onClick={() => flip(item.id)}>{t("bcel.flipCard")}</button>
            <button type="button" className="bcel-btn is-lg is-ghost" onClick={close}>{t("bcel.later")}</button>
          </div>
        ) : (
          <>
            <div className="bcel-cta">
              <button type="button" className="bcel-btn is-lg" onClick={() => wear(item.id)} disabled={busy}>{t("bcel.wear")}</button>
              {shareBtn(true)}
              <button type="button" className="bcel-btn is-lg is-ghost" onClick={close}>{t("bcel.later")}</button>
            </div>
            {onProfile ? (
              <button type="button" className="bcel-btn is-text bcel-profile" onClick={onProfile}>
                {t("bcel.profile")}<ChevronRight size={14} />
              </button>
            ) : null}
          </>
        )}
        {next && !closed ? (
          <LockedNext id={next.id} title={t("bcel.nextTitle")} name={name(next.id)} hint={t(`bcel.next.${next.id}`, next.vars)} progress={next.progress} />
        ) : null}
      </>
    );
  }

  const look = ART_BY_ID[focusItem?.id]?.tier || "nadir";
  const rayY = mode === "multi" ? (phone ? "calc(env(safe-area-inset-top, 0px) + 330px)" : "300px") : undefined;
  return (
    <OverlayPortal>
      <div className="bcel-root" data-testid="badge-celebration">
        <div className="bcel-scrim" onClick={close} aria-hidden="true" />
        <div className="bcel-wash" aria-hidden="true" />
        <div
          ref={rootRef}
          className={`bcel${phone ? " is-phone" : ""}${mode === "multi" ? " is-multi" : ""}${still ? " is-still" : ""} t-${look}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={view === "main" ? "bcel-title" : undefined}
          aria-label={view === "main" ? undefined : t("bcel.shareTitle")}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          style={{ ...(rayY ? { "--bcel-ray-y": rayY } : null), "--bcel-ray": tierLook(look).ray, "--bcel-gl": tierLook(look).glow }}
        >
          {closeBtn}
          <span className="bcel-bloom" aria-hidden="true" />
          <span className="bcel-rays" aria-hidden="true" style={mode === "closed" ? { animationDuration: "2.2s" } : undefined} />
          {body}
        </div>
      </div>
    </OverlayPortal>
  );
}

const closedAtStart = (items) => openingMode(items) === "closed";
