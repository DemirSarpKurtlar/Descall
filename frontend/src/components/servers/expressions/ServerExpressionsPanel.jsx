/**
 * "Sunucu ifadeleri" side panel (server emoji draft C, docs/design/server-emoji/draft-c.*).
 * Desktop: docked next to the chat in the members slot (ChatPanel). Phone: a bottom sheet
 * through OverlayPortal. Sections:
 *   - boost ladder (50 / 100 / 150 / 250 + 60 stickers, boosts per step, slots left);
 *   - drop to create (an image dragged from the chat or a file: name, emoji or sticker, Ekle);
 *   - Son eklenenler (rename / delete, uses), "Tümünü yönet" lists everything with search;
 *   - 7-day archive banners with Geri al;
 *   - requests from #emoji-istekleri with votes, Ekle / dismiss.
 * Writes need MANAGE_EMOJIS_AND_STICKERS (the server checks; `limits.canManage` hides them).
 * Before the 20261206i migration archive / requests read empty and the drop card still works
 * for files.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import OverlayPortal from "../../ui/OverlayPortal";
import useModalFocus from "../../../hooks/useModalFocus";
import { Archive, Check, ImagePlus, Pencil, Smile, Trash2, Undo2, X, Zap, Search } from "../../ui/Icon";
import {
  createServerExpressionFromMessage,
  deleteServerExpression,
  dismissServerEmojiRequest,
  getServerEmojiRequests,
  getServerEmojis,
  getServerExpressionArchive,
  getServerStickers,
  restoreServerExpression,
  updateServerExpression,
  uploadServerExpression,
} from "../../../api/servers";
import { registerServerExpressions, isValidExpressionName } from "../../../lib/serverEmojis";
import {
  CHAT_IMAGE_MIME,
  errorKey,
  ladderView,
  matchesQuery,
  mergeRecent,
  readChatImageDrag,
  slotSummary,
  suggestExpressionName,
} from "../../../lib/serverExpressionsPanel";
import { formatRelativeTime } from "../../../i18n/format";
import { serverDisplayName } from "../../../lib/serverL10n.js";
import "../../../styles/server-expressions.css";

const ACCEPT = "image/png,image/gif,image/webp";

function hasDragData(e) {
  const types = [...(e.dataTransfer?.types || [])];
  return types.includes(CHAT_IMAGE_MIME) || types.includes("Files");
}

function Ladder({ emojiLimits, stickerLimits, t }) {
  const steps = ladderView(emojiLimits);
  const sum = slotSummary(emojiLimits, stickerLimits);
  return (
    <div className="sxp-ladder" data-testid="sxp-ladder">
      <div className="sxp-row sxp-ladder-head">
        <Zap size={15} />
        <span>{sum.boostCount > 0 ? t("sxp.ladder.head", { n: sum.boostCount, level: sum.level }) : t("sxp.ladder.headNone")}</span>
        <span className="sxp-dim sxp-ml">{t("sxp.ladder.used", { used: sum.emojiUsed, slots: sum.emojiSlots })}</span>
      </div>
      <ol className="sxp-steps" style={{ "--sxp-steps": steps.length }}>
        {steps.map((s) => (
          <li key={s.level} className={`sxp-step${s.reached ? " is-ok" : ""}${s.current ? " is-cur" : ""}`}>
            <i aria-hidden="true">{s.reached ? <Check size={12} weight="bold" /> : null}</i>
            <b>{s.slotsLabel}</b>
            <span>{s.free ? t("sxp.ladder.free") : t("sxp.ladder.boosts", { n: s.boosts })}</span>
          </li>
        ))}
      </ol>
      <div className="sxp-dim sxp-ladder-foot">
        {sum.emojiLeft > 0 ? t("sxp.ladder.left", { n: sum.emojiLeft }) : t("sxp.ladder.full")}
        {" · "}
        {sum.stickersUnlocked
          ? t("sxp.ladder.stickers", { used: sum.stickerUsed, slots: sum.stickerSlots })
          : t("sxp.ladder.stickersLocked", { n: sum.stickerBoosts ?? 10 })}
      </div>
    </div>
  );
}

function DropCard({ draft, setDraft, busy, onAdd, onPickFile, stickersUnlocked, dragOver, t }) {
  if (!draft) {
    return (
      <div className={`sxp-drop is-idle${dragOver ? " is-over" : ""}`} data-testid="sxp-drop">
        <span className="sxp-drop-pv" aria-hidden="true"><ImagePlus size={24} /></span>
        <div className="sxp-grow">
          <div className="sxp-drop-t">{t("sxp.drop.idleTitle")}</div>
          <div className="sxp-dim sxp-small">{t("sxp.drop.idleHint")}</div>
        </div>
        <button type="button" className="sxp-btn is-ghost is-sm" onClick={onPickFile}>{t("sxp.drop.pick")}</button>
      </div>
    );
  }
  const nameOk = isValidExpressionName(draft.name);
  return (
    <div className={`sxp-drop${dragOver ? " is-over" : ""}`} data-testid="sxp-drop">
      <span className="sxp-drop-pv">{draft.previewUrl ? <img src={draft.previewUrl} alt="" draggable={false} /> : <ImagePlus size={24} />}</span>
      <div className="sxp-grow">
        <div className="sxp-drop-t">{draft.source === "chat" ? t("sxp.drop.fromChat") : t("sxp.drop.fromFile")}</div>
        <label className={`sxp-field is-name${nameOk || !draft.name ? "" : " is-bad"}`}>
          <span className="sxp-mono sxp-dim" aria-hidden="true">:</span>
          <input
            className="sxp-mono"
            value={draft.name}
            maxLength={32}
            onChange={(e) => setDraft({ ...draft, name: e.target.value.replace(/\s+/g, "_") })}
            aria-label={t("sxp.drop.name")}
            placeholder={t("sxp.drop.namePh")}
            spellCheck={false}
            autoComplete="off"
            data-testid="sxp-drop-name"
          />
          <span className="sxp-mono sxp-dim" aria-hidden="true">:</span>
        </label>
        <div className="sxp-row sxp-drop-actions">
          <div className="sxp-seg" role="radiogroup" aria-label={t("sxp.drop.kind")}>
            <button type="button" role="radio" aria-checked={draft.kind === "emoji"} className={draft.kind === "emoji" ? "is-on" : ""} onClick={() => setDraft({ ...draft, kind: "emoji" })}>{t("sxp.picker.emoji")}</button>
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === "sticker"}
              className={draft.kind === "sticker" ? "is-on" : ""}
              disabled={!stickersUnlocked}
              title={stickersUnlocked ? undefined : t("sxp.drop.stickersLocked")}
              onClick={() => setDraft({ ...draft, kind: "sticker" })}
            >
              {t("sxp.picker.sticker")}
            </button>
          </div>
          <button type="button" className="sxp-ibtn sxp-ml" onClick={() => setDraft(null)} disabled={busy} aria-label={t("sxp.drop.cancel")} title={t("sxp.drop.cancel")} data-testid="sxp-drop-cancel"><X size={15} /></button>
          <button type="button" className="sxp-btn is-sm" onClick={onAdd} disabled={busy || !nameOk} data-testid="sxp-drop-add">{t("sxp.drop.add")}</button>
        </div>
      </div>
    </div>
  );
}

function ItemRow({ item, manage, editing, onEdit, onCancelEdit, onRename, onDelete, busy, t, locale }) {
  const [name, setName] = useState(item.name);
  useEffect(() => { if (editing) setName(item.name); }, [editing, item.name]);
  const sticker = item.kind === "sticker";
  const who = item.createdBy?.displayName || item.createdBy?.username || "";
  const when = item.createdAt ? formatRelativeTime(item.createdAt, locale) : "";
  const uses = manage && typeof item.useCount === "number"
    ? t(sticker ? "sxp.recent.sends" : "sxp.recent.uses", { n: item.useCount })
    : "";
  const meta = [who, when, uses].filter(Boolean).join(" · ");
  return (
    <div className={`sxp-lrow${sticker ? " is-sticker" : ""}`} data-testid={`sxp-row-${item.name}`}>
      <img className="sxp-lrow-img" src={item.url} alt="" draggable={false} loading="lazy" />
      <div className="sxp-grow">
        {editing ? (
          <form className="sxp-row" onSubmit={(e) => { e.preventDefault(); onRename(name); }}>
            <input className="sxp-field sxp-mono is-inline" value={name} maxLength={32} autoFocus onChange={(e) => setName(e.target.value.replace(/\s+/g, "_"))} aria-label={t("sxp.drop.name")} spellCheck={false} />
            <button type="submit" className="sxp-ibtn is-ok" disabled={busy || !isValidExpressionName(name)} aria-label={t("sxp.recent.save")} title={t("sxp.recent.save")}><Check size={15} /></button>
            <button type="button" className="sxp-ibtn" onClick={onCancelEdit} aria-label={t("sxp.drop.cancel")} title={t("sxp.drop.cancel")}><X size={15} /></button>
          </form>
        ) : (
          <>
            <div className="sxp-mono sxp-lrow-name">
              {sticker ? item.name : `:${item.name}:`}
              {sticker ? <span className="sxp-chip is-xs">{t("sxp.picker.sticker")}</span> : null}
            </div>
            {meta ? <div className="sxp-dim sxp-small">{meta}</div> : null}
          </>
        )}
      </div>
      {manage && !editing ? (
        <>
          <button type="button" className="sxp-ibtn" onClick={onEdit} aria-label={t("sxp.recent.rename")} title={t("sxp.recent.rename")} disabled={busy}><Pencil size={14} /></button>
          <button type="button" className="sxp-ibtn is-bad" onClick={onDelete} aria-label={t("sxp.recent.del")} title={t("sxp.recent.del")} disabled={busy} data-testid={`sxp-del-${item.name}`}><Trash2 size={14} /></button>
        </>
      ) : null}
    </div>
  );
}

export function PanelBody({ server, socket, onClose, t, locale, embedded = false }) {
  const { toast } = useToast();
  const serverId = server?.id ? String(server.id) : null;
  const [data, setData] = useState({ loading: true, ready: true, emojis: [], stickers: [], emojiLimits: null, stickerLimits: null });
  const [archive, setArchive] = useState([]);
  const [requests, setRequests] = useState({ ready: true, channel: null, items: [], canManage: false });
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);
  const manage = Boolean(data.emojiLimits?.canManage);

  const load = useCallback(async () => {
    if (!serverId) return;
    try {
      const [em, st] = await Promise.all([getServerEmojis(serverId), getServerStickers(serverId)]);
      registerServerExpressions(serverId, "emoji", em?.emojis || []);
      registerServerExpressions(serverId, "sticker", st?.stickers || []);
      setData({ loading: false, ready: em?.ready !== false, emojis: em?.emojis || [], stickers: st?.stickers || [], emojiLimits: em?.limits || null, stickerLimits: st?.limits || null });
      const reqs = await getServerEmojiRequests(serverId).catch(() => null);
      if (reqs) setRequests({ ready: reqs.ready !== false, channel: reqs.channel || null, items: reqs.items || [], canManage: Boolean(reqs.canManage) });
      if (em?.limits?.canManage) {
        const [ae, as] = await Promise.all([
          getServerExpressionArchive(serverId, "emoji").catch(() => null),
          getServerExpressionArchive(serverId, "sticker").catch(() => null),
        ]);
        const items = [...(ae?.items || []), ...(as?.items || [])].filter((a) => a.daysLeft > 0);
        items.sort((a, b) => String(b.deletedAt || "").localeCompare(String(a.deletedAt || "")));
        setArchive(items);
      } else {
        setArchive([]);
      }
    } catch (err) {
      setData((d) => ({ ...d, loading: false }));
      if (err?.code !== "NOT_MEMBER") toast(t(errorKey(err?.code)), "error");
    }
  }, [serverId, t, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!socket || typeof socket.on !== "function" || !serverId) return undefined;
    let timer = null;
    const onUpdated = (p) => {
      if (String(p?.serverId || "") !== serverId) return;
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 300);
    };
    socket.on("server:emojis:updated", onUpdated);
    return () => {
      clearTimeout(timer);
      socket.off?.("server:emojis:updated", onUpdated);
    };
  }, [socket, serverId, load]);
  const blobUrl = draft?.previewUrl?.startsWith("blob:") ? draft.previewUrl : null;
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);

  const fail = (err) => toast(t(errorKey(err?.code || err?.body?.code)), "error");

  const takeFile = (file) => {
    if (!file) return;
    if (!/^image\/(png|gif|webp)$/.test(file.type || "")) {
      toast(t("sxp.err.bad_type"), "error");
      return;
    }
    setDraft({ source: "file", file, previewUrl: URL.createObjectURL(file), name: suggestExpressionName(file.name), kind: "emoji" });
  };
  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (!manage) return;
    const chat = readChatImageDrag(e.dataTransfer);
    if (chat) {
      if (chat.serverId !== serverId) {
        toast(t("sxp.err.otherServer"), "error");
        return;
      }
      setDraft({ source: "chat", chat, previewUrl: chat.url, name: suggestExpressionName(chat.name), kind: "emoji" });
      return;
    }
    takeFile(e.dataTransfer?.files?.[0]);
  };
  const add = async () => {
    if (!draft || !isValidExpressionName(draft.name)) return;
    setBusy(true);
    try {
      if (draft.source === "chat") {
        await createServerExpressionFromMessage(serverId, draft.kind, { channelId: draft.chat.channelId, messageId: draft.chat.messageId, name: draft.name });
      } else {
        await uploadServerExpression(serverId, draft.kind, draft.file, { name: draft.name });
      }
      toast(t(draft.kind === "sticker" ? "sxp.drop.addedSticker" : "sxp.drop.added", { name: draft.name }), "success");
      setDraft(null);
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const rename = async (item, name) => {
    setBusy(true);
    try {
      await updateServerExpression(serverId, item.kind, item.id, { name });
      setEditing(null);
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (item) => {
    setBusy(true);
    try {
      const res = await deleteServerExpression(serverId, item.kind, item.id);
      if (res?.archivedItem) setArchive((a) => [{ ...res.archivedItem, kind: item.kind, deletedAt: new Date().toISOString() }, ...a.filter((x) => x.id !== item.id)]);
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const restore = async (item) => {
    setBusy(true);
    try {
      await restoreServerExpression(serverId, item.kind, item.id);
      toast(t("sxp.arch.restored", { name: item.name }), "success");
      setArchive((a) => a.filter((x) => x.id !== item.id));
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const addRequest = async (req) => {
    if (!requests.channel) return;
    setBusy(true);
    try {
      await createServerExpressionFromMessage(serverId, "emoji", { channelId: requests.channel.id, messageId: req.messageId, name: req.name, fromRequest: true });
      toast(t("sxp.drop.added", { name: req.name }), "success");
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const dismissRequest = async (req) => {
    setBusy(true);
    try {
      await dismissServerEmojiRequest(serverId, req.messageId);
      setRequests((r) => ({ ...r, items: r.items.filter((x) => x.messageId !== req.messageId) }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => {
    const list = mergeRecent(data.emojis, data.stickers, showAll ? 0 : 3);
    return showAll && query.trim() ? list.filter((i) => matchesQuery(i.name, query)) : list;
  }, [data.emojis, data.stickers, showAll, query]);
  const total = data.emojis.length + data.stickers.length;
  const stickersUnlocked = Boolean(data.emojiLimits?.stickersUnlocked);

  return (
    <div
      className={`sxp-body${embedded ? " is-embedded" : ""}${dragOver ? " is-drag" : ""}`}
      onDragOver={(e) => {
        if (!manage || !hasDragData(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
      onDrop={onDrop}
    >
      {embedded ? null : <div className="sxp-hd">
        <Smile size={18} />
        <span className="sxp-hd-t">{t("sxp.title")}</span>
        {manage ? <span className="sxp-chip is-sm">{t("sxp.manager")}</span> : null}
        <button type="button" className="sxp-ibtn sxp-ml" onClick={onClose} aria-label={t("sxp.close")} title={t("sxp.close")} data-testid="sxp-close"><X size={15} /></button>
      </div>}
      <div className="sxp-scroll">
        {data.emojiLimits ? <Ladder emojiLimits={data.emojiLimits} stickerLimits={data.stickerLimits} t={t} /> : null}
        {!data.ready ? <p className="sxp-note">{t("sxp.notReady")}</p> : null}
        {manage && data.ready ? (
          <>
            <DropCard draft={draft} setDraft={setDraft} busy={busy} onAdd={add} onPickFile={() => fileRef.current?.click()} stickersUnlocked={stickersUnlocked} dragOver={dragOver} t={t} />
            <input ref={fileRef} type="file" accept={ACCEPT} hidden onChange={(e) => { takeFile(e.target.files?.[0]); e.target.value = ""; }} />
          </>
        ) : null}

        <div className="sxp-secl">
          <span>{showAll ? t("sxp.recent.allTitle", { n: total }) : t("sxp.recent.title")}</span>
          {total > 3 || showAll ? (
            <button type="button" className="sxp-link sxp-ml" onClick={() => { setShowAll(!showAll); setQuery(""); setEditing(null); }} data-testid="sxp-manage-all">
              {showAll ? t("sxp.recent.less") : t(manage ? "sxp.recent.all" : "sxp.recent.seeAll")}
            </button>
          ) : null}
        </div>
        {showAll ? (
          <label className="sxp-search is-panel">
            <Search size={14} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("sxp.recent.search")} aria-label={t("sxp.recent.search")} autoComplete="off" />
          </label>
        ) : null}
        <div className="sxp-list">
          {rows.map((item) => (
            <ItemRow
              key={`${item.kind}-${item.id}`}
              item={item}
              manage={manage}
              busy={busy}
              editing={editing === item.id}
              onEdit={() => setEditing(item.id)}
              onCancelEdit={() => setEditing(null)}
              onRename={(name) => rename(item, name)}
              onDelete={() => remove(item)}
              t={t}
              locale={locale}
            />
          ))}
          {!rows.length && !data.loading ? <p className="sxp-note">{t(manage ? "sxp.recent.emptyManage" : "sxp.recent.empty")}</p> : null}
        </div>

        {archive.map((a) => (
          <div key={`arch-${a.id}`} className="sxp-arch" data-testid={`sxp-arch-${a.name}`}>
            <Archive size={16} />
            <div className="sxp-grow">
              <b className="sxp-mono">{a.kind === "sticker" ? a.name : `:${a.name}:`}</b>
              {" "}
              {t("sxp.arch.line", { n: a.daysLeft })}
            </div>
            <button type="button" className="sxp-btn is-ghost is-sm" onClick={() => restore(a)} disabled={busy} data-testid={`sxp-restore-${a.name}`}>
              <Undo2 size={14} />{t("sxp.arch.undo")}
            </button>
          </div>
        ))}

        <div className="sxp-secl">
          <span>{t("sxp.req.title", { n: requests.items.length })}</span>
          {requests.channel ? <span className="sxp-link sxp-ml">#{requests.channel.name}</span> : null}
        </div>
        {requests.channel ? (
          requests.items.length ? (
            <div className="sxp-list">
              {requests.items.map((r) => (
                <div key={r.messageId} className="sxp-lrow" data-testid={`sxp-req-${r.name}`}>
                  {r.imageUrl ? <img className="sxp-lrow-img" src={r.imageUrl} alt="" draggable={false} loading="lazy" /> : <span className="sxp-lrow-img" />}
                  <div className="sxp-grow">
                    <div className="sxp-mono sxp-lrow-name">:{r.name}:</div>
                    <div className="sxp-dim sxp-small">
                      {[r.author?.displayName || r.author?.username || "", t("sxp.req.votes", { n: r.votes || 0 })].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  {manage && requests.canManage ? (
                    <>
                      <button type="button" className="sxp-ibtn" onClick={() => dismissRequest(r)} disabled={busy} aria-label={t("sxp.req.dismiss")} title={t("sxp.req.dismiss")}><X size={14} /></button>
                      <button type="button" className="sxp-btn is-sm" onClick={() => addRequest(r)} disabled={busy} data-testid={`sxp-req-add-${r.name}`}>{t("sxp.drop.add")}</button>
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="sxp-note">{t("sxp.req.empty", { channel: `#${requests.channel.name}` })}</p>
          )
        ) : (
          <p className="sxp-note">{t("sxp.req.noChannel", { channel: "#emoji-istekleri" })}</p>
        )}
      </div>
    </div>
  );
}

/** Desktop dock body (ChatPanel renders the aside). */
export default function ServerExpressionsPanel({ server, socket, onClose, embedded = false }) {
  const { t, locale } = useLocale();
  return <PanelBody server={server} socket={socket} onClose={onClose} t={t} locale={locale} embedded={embedded} />;
}

/** Phone: bottom sheet with its own scrim. */
export function ServerExpressionsSheet({ server, socket, onClose }) {
  const { t, locale } = useLocale();
  const ref = useRef(null);
  useModalFocus(true, ref, { allowTextFocus: false });
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <OverlayPortal>
      <motion.div className="sxp-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden="true" />
      <motion.div
        ref={ref}
        className="sxp-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t("sxp.sheetLabel", { server: serverDisplayName(server) || "" })}
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
      >
        <span className="sxp-grab" aria-hidden="true" />
        <PanelBody server={server} socket={socket} onClose={onClose} t={t} locale={locale} />
      </motion.div>
    </OverlayPortal>
  );
}
