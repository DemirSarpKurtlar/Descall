/**
 * "Oda ayarları" (draft A, section 2): the owner's controls of a temporary room. Desktop = a
 * popover under the crown button of the room header; phone = a half sheet. Name (inline),
 * user limit, Açık / Kilitli, Odadakiler with Devret and Odadan çıkar, Davet et, Odayı kapat.
 * Every action is a REST call (routes/serverTempRooms.js); the live channel row comes back
 * through server:channel:updated.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import useModalFocus from "../../../hooks/useModalFocus";
import useEscapeClose from "../../../hooks/useEscapeClose";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { Avatar } from "../../ui/Avatar";
import { resolveDisplayName } from "../../../lib/userProfile";
import { confirmAction } from "../../../lib/glassConfirm";
import { foldTr } from "../../../lib/friendFilter.js";
import {
  closeTempRoom, getServerMembers, inviteToTempRoom, kickFromTempRoom, tempRoomInvitable, transferTempRoom, updateTempRoom,
} from "../../../api/servers";
import {
  Check, ChevronLeft, ChevronRight, Crown, Lock, LockOpen, Pencil, Search, Trash2, UserPlus, UserX, Users, X, EyeOff,
} from "../../ui/Icon.jsx";
import { errorKeyFor, ownerMay, sameId } from "../../../lib/tempVoiceRooms.js";
import { LimitStepper, OwnerCrown, Seg, Switch } from "./TempRoomBits.jsx";

const POP_W = 372;

function joinedText(t, member, now) {
  const at = Number(member?.joinedAt) || Date.parse(member?.joinedAt || "") || 0;
  if (!at) return t("tvr.pop.inRoom");
  const min = Math.floor((now - at) / 60000);
  return min < 1 ? t("tvr.pop.joinedNow") : t("tvr.pop.joinedMin", { n: min });
}

function InvitePicker({ t, server, room, members, meId, onBack, onInvited }) {
  const [all, setAll] = useState(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(null);
  // Ids the server would refuse (cannot see or join the creator); null = not known yet.
  const [refused, setRefused] = useState(null);
  const { toast } = useToast();
  useEffect(() => {
    let alive = true;
    getServerMembers(server.id).then((r) => alive && setAll(r?.members || r || [])).catch(() => alive && setAll([]));
    return () => { alive = false; };
  }, [server.id]);
  const seated = new Set((members || []).map((m) => String(m.id).toLowerCase()));
  const invited = new Set((room?.temp?.invited || []).map((id) => String(id).toLowerCase()));
  const people = (all || [])
    .map((m) => ({ ...(m.user || m), id: m.userId || m.user?.id || m.id }))
    .filter((u) => u?.id && !seated.has(String(u.id).toLowerCase()) && !sameId(u.id, meId));
  const idsKey = people.map((u) => String(u.id).toLowerCase()).sort().join(",");
  useEffect(() => {
    if (!idsKey) return undefined;
    let alive = true;
    const ids = idsKey.split(",");
    const chunks = [];
    for (let i = 0; i < ids.length && i < 200; i += 50) chunks.push(ids.slice(i, i + 50));
    Promise.all(chunks.map((c) => tempRoomInvitable(server.id, room.id, c)))
      .then((rs) => alive && setRefused(new Set(rs.flatMap((r) => r?.refused || []).map((id) => String(id).toLowerCase()))))
      .catch(() => alive && setRefused(new Set()));
    return () => { alive = false; };
  }, [server.id, room?.id, idsKey]);
  const isRefused = (u) => Boolean(refused && refused.has(String(u.id).toLowerCase()));
  const list = people
    .filter((u) => !q || foldTr(`${resolveDisplayName(u) || ""} ${u.username || ""}`).includes(foldTr(q)))
    // People the invite would accept first; the others stay listed, greyed, with the reason.
    .sort((a, b) => Number(isRefused(a)) - Number(isRefused(b)))
    .slice(0, 40);
  const send = async (u) => {
    if (busy || isRefused(u)) return;
    setBusy(u.id);
    try {
      await inviteToTempRoom(server.id, room.id, u.id);
      toast(t("tvr.pop.inviteSent"), "success", { subtitle: resolveDisplayName(u) || u.username });
      onInvited?.(u);
    } catch (e) {
      toast(t(errorKeyFor(e?.code)), "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="tvr-invite">
      <div className="tvr-row tvr-invite-head">
        <button type="button" className="tvr-btn is-ghost is-icon is-xs" aria-label={t("tvr.pop.inviteBack")} onClick={onBack}><ChevronLeft size={16} /></button>
        <div className="tvr-grow tvr-pop-t">{t("tvr.pop.inviteTitle")}</div>
      </div>
      <label className="tvr-inp is-search">
        <Search size={15} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("tvr.pop.inviteSearch")} aria-label={t("tvr.pop.inviteSearch")} />
      </label>
      <div className="tvr-invite-list">
        {all === null ? null : list.length === 0 ? <p className="tvr-dim tvr-invite-none">{t("tvr.pop.inviteNone")}</p> : list.map((u) => {
          const no = isRefused(u);
          const done = invited.has(String(u.id).toLowerCase());
          return (
            <div key={u.id} className={`tvr-person${no ? " is-off" : ""}`} data-testid="tvr-invite-person" data-refused={no ? "1" : undefined}>
              <Avatar name={resolveDisplayName(u) || u.username} size={30} user={u} />
              <div className="tvr-grow">
                <div className="tvr-person-nm">{resolveDisplayName(u) || u.username}</div>
                {no ? <div className="tvr-dim tvr-person-sub">{t("tvr.pop.inviteNoAccess")}</div> : null}
              </div>
              <button type="button" className="tvr-btn is-ghost is-xs" disabled={no || busy === u.id || done} aria-disabled={no || undefined} onClick={() => send(u)}>
                {done ? <Check size={14} /> : <UserPlus size={14} />}{t("tvr.pop.invite")}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function TempRoomPanel({ server, room, creator, members = [], meId, phone = false, anchorRect = null, onClose }) {
  const t = useT();
  const { toast } = useToast();
  const ref = useRef(null);
  const [name, setName] = useState(room?.name || "");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState("main");
  const [pos, setPos] = useState(null);
  const now = Date.now();
  // Focus the surface itself: no ring on the first control, no keyboard on phones.
  useModalFocus(true, ref, { allowTextFocus: false, initialFocus: () => ref.current });
  useEscapeClose(onClose);
  useEffect(() => { setName(room?.name || ""); }, [room?.name]);

  useLayoutEffect(() => {
    if (phone) return;
    const vw = window.innerWidth;
    const top = anchorRect ? anchorRect.bottom + 10 : 68;
    const right = anchorRect ? Math.max(12, vw - anchorRect.right - 6) : 22;
    setPos({ top, right: Math.min(right, vw - POP_W - 12) });
  }, [phone, anchorRect]);

  useEffect(() => {
    if (phone) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest?.("[data-tvr-owner-btn]")) onClose?.(); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [phone, onClose]);

  const isOwner = sameId(room?.temp?.ownerId, meId);
  const may = (a) => ownerMay(creator, a);
  const people = useMemo(() => {
    const list = (members || []).slice();
    list.sort((a, b) => (sameId(a.id, room?.temp?.ownerId) ? -1 : sameId(b.id, room?.temp?.ownerId) ? 1 : (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0)));
    return list;
  }, [members, room?.temp?.ownerId]);

  const run = async (fn, okText) => {
    if (busy) return null;
    setBusy(true);
    try {
      const r = await fn();
      if (okText) toast(okText, "success");
      return r;
    } catch (e) {
      toast(t(errorKeyFor(e?.code)), "error");
      return null;
    } finally {
      setBusy(false);
    }
  };
  const saveName = () => {
    const v = name.trim();
    if (!v || v === room.name) { setName(room.name); return; }
    void run(() => updateTempRoom(server.id, room.id, { name: v }), t("tvr.pop.renamed"));
  };
  const setLimit = (v) => void run(() => updateTempRoom(server.id, room.id, { userLimit: v }));
  const setLocked = (v) => void run(() => updateTempRoom(server.id, room.id, { locked: v === "locked" || v === true }));
  const setHidden = (v) => void run(() => updateTempRoom(server.id, room.id, { hidden: Boolean(v) }));
  const kick = (m) => void run(() => kickFromTempRoom(server.id, room.id, m.id), t("tvr.pop.kicked", { name: resolveDisplayName(m) || m.username }));
  const transfer = async (m) => {
    const who = resolveDisplayName(m) || m.username;
    const ok = await confirmAction({ title: t("tvr.pop.confirmTransferTitle"), message: t("tvr.pop.confirmTransferBody", { name: who }), confirmLabel: t("tvr.pop.transfer"), cancelLabel: t("tvr.set.cancel"), danger: false });
    if (!ok) return;
    const r = await run(() => transferTempRoom(server.id, room.id, m.id), t("tvr.pop.transferred", { name: who }));
    if (r) onClose?.();
  };
  const close = async () => {
    const ok = await confirmAction({ title: t("tvr.pop.confirmCloseTitle"), message: t("tvr.pop.confirmCloseBody"), confirmLabel: t("tvr.pop.closeRoom"), cancelLabel: t("tvr.set.cancel"), danger: true });
    if (!ok) return;
    const r = await run(() => closeTempRoom(server.id, room.id));
    if (r) onClose?.();
  };

  const locked = Boolean(room?.temp?.locked);
  const disabled = busy || !isOwner;
  const head = (
    <div className="tvr-row tvr-pop-head">
      <span className="tvr-crown-tile" aria-hidden="true"><Crown size={phone ? 20 : 18} weight="fill" /></span>
      <div className="tvr-grow">
        <div className="tvr-pop-t">{t("tvr.pop.title")}</div>
        <div className="tvr-dim tvr-pop-s">{isOwner ? t("tvr.pop.youOwn") : t("tvr.pop.ownedBy", { name: resolveDisplayName(people[0]) || "" })}</div>
      </div>
      {phone ? null : <button type="button" className="tvr-btn is-ghost is-icon is-xs" aria-label={t("tvr.set.close")} onClick={onClose}><X size={15} /></button>}
    </div>
  );

  const personRow = (m) => {
    const self = sameId(m.id, meId);
    const owner = sameId(m.id, room?.temp?.ownerId);
    const nm = resolveDisplayName(m) || m.username || "";
    const sub = self && owner ? t("tvr.pop.youOwner") : owner ? t("tvr.pop.owner") : m.speaking ? t("tvr.pop.speaking") : joinedText(t, m, now);
    return (
      <div key={m.id} className={phone ? "tvr-gi" : "tvr-person"}>
        <Avatar name={nm} size={phone ? 32 : 30} user={m} />
        <div className="tvr-grow">
          <div className="tvr-person-nm">{nm}</div>
          <div className="tvr-dim tvr-person-sub">{sub}</div>
        </div>
        {owner ? <OwnerCrown size={16} label={t("tvr.list.owner")} /> : null}
        {!owner && isOwner && may("transfer") ? (
          <button type="button" className="tvr-btn is-ghost is-xs is-gold" disabled={disabled} onClick={() => transfer(m)}><Crown size={14} weight="fill" />{t("tvr.pop.transfer")}</button>
        ) : null}
        {!owner && isOwner && may("kick") ? (
          <button type="button" className="tvr-btn is-dghost is-xs is-icon" disabled={disabled} aria-label={t("tvr.pop.kickA11y", { name: nm })} title={t("tvr.pop.kick")} onClick={() => kick(m)}><UserX size={14} /></button>
        ) : null}
      </div>
    );
  };

  if (phone) {
    return (
      <OverlayPortal>
        <div className="tvr-scrim is-sheet" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
          <div ref={ref} tabIndex={-1} className="tvr-sheet" role="dialog" aria-modal="true" aria-label={t("tvr.pop.title")}>
            <div className="tvr-grab" aria-hidden="true" />
            {view === "invite" ? (
              <InvitePicker t={t} server={server} room={room} members={members} meId={meId} onBack={() => setView("main")} onInvited={() => setView("main")} />
            ) : (
              <>
                {head}
                <div className="tvr-grp">
                  {may("rename") ? (
                    <div className="tvr-gi">
                      <span className="tvr-ico"><Pencil size={17} /></span>
                      <div className="tvr-grow">{t("tvr.pop.nameRow")}
                        <input className="tvr-gi-input" value={name} maxLength={100} disabled={disabled} aria-label={t("tvr.pop.name")} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                      </div>
                      <span className="tvr-gi-end" aria-hidden="true"><ChevronRight size={18} /></span>
                    </div>
                  ) : null}
                  {may("limit") ? (
                    <div className="tvr-gi">
                      <span className="tvr-ico"><Users size={17} /></span>
                      <div className="tvr-grow">{t("tvr.pop.limit")}</div>
                      <LimitStepper compact value={room?.userLimit || 0} disabled={disabled} unlimitedLabel={t("tvr.set.unlimited")} onChange={setLimit} />
                    </div>
                  ) : null}
                  {may("lock") ? (
                    <div className="tvr-gi">
                      <span className="tvr-ico"><Lock size={17} /></span>
                      <div className="tvr-grow">{t("tvr.pop.lockedRow")}<small>{t("tvr.pop.lockedRowSub")}</small></div>
                      <Switch checked={locked} disabled={disabled} label={t("tvr.pop.lockedRow")} onChange={setLocked} />
                    </div>
                  ) : null}
                  {may("hide") ? (
                    <div className="tvr-gi">
                      <span className="tvr-ico"><EyeOff size={17} /></span>
                      <div className="tvr-grow">{t("tvr.pop.hidden")}<small>{t("tvr.pop.hiddenHint")}</small></div>
                      <Switch checked={Boolean(room?.temp?.hidden)} disabled={disabled} label={t("tvr.pop.hidden")} onChange={setHidden} />
                    </div>
                  ) : null}
                </div>
                <div className="tvr-pcat">{t("tvr.pop.people", { n: people.length })}</div>
                <div className="tvr-grp">{people.filter((m) => !sameId(m.id, meId)).map(personRow)}</div>
                <div className="tvr-grp">
                  <button type="button" className="tvr-gi is-btn" disabled={disabled} onClick={() => setView("invite")}>
                    <span className="tvr-ico"><UserPlus size={17} /></span><div className="tvr-grow">{t("tvr.pop.invite")}</div><ChevronRight size={18} className="tvr-gi-chev" />
                  </button>
                </div>
                <div className="tvr-grp">
                  <button type="button" className="tvr-gi is-btn is-danger" disabled={disabled} onClick={close}>
                    <span className="tvr-ico"><Trash2 size={17} /></span><div className="tvr-grow">{t("tvr.pop.closeRoom")}<small>{t("tvr.pop.closeSub")}</small></div>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </OverlayPortal>
    );
  }

  return (
    <OverlayPortal>
      <div
        ref={ref}
        tabIndex={-1}
        className="tvr-pop"
        role="dialog"
        aria-label={t("tvr.pop.title")}
        style={pos ? { top: pos.top, right: pos.right } : { visibility: "hidden" }}
      >
        {view === "invite" ? (
          <InvitePicker t={t} server={server} room={room} members={members} meId={meId} onBack={() => setView("main")} onInvited={() => setView("main")} />
        ) : (
          <>
            {head}
            {may("rename") ? (
              <div className="tvr-fld">
                <span className="tvr-lab">{t("tvr.pop.name")}</span>
                <div className="tvr-inp is-focusable">
                  <input value={name} maxLength={100} disabled={disabled} aria-label={t("tvr.pop.name")} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveName(); }} onBlur={saveName} />
                  <button type="button" className="tvr-inp-end is-ok" aria-label={t("tvr.pop.nameSave")} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={saveName}><Check size={16} weight="bold" /></button>
                </div>
              </div>
            ) : null}
            {may("limit") || may("lock") ? (
              <div className="tvr-row tvr-pop-mid">
                {may("limit") ? (
                  <div className="tvr-fld">
                    <span className="tvr-lab">{t("tvr.pop.limit")}</span>
                    <LimitStepper value={room?.userLimit || 0} disabled={disabled} unlimitedLabel="0" onChange={setLimit} />
                  </div>
                ) : null}
                {may("lock") ? (
                  <div className="tvr-fld tvr-grow">
                    <span className="tvr-lab">{t("tvr.pop.access")}</span>
                    <Seg
                      label={t("tvr.pop.access")}
                      value={locked ? "locked" : "open"}
                      disabled={disabled}
                      onChange={setLocked}
                      options={[
                        { value: "open", label: t("tvr.pop.open"), icon: <LockOpen size={15} /> },
                        { value: "locked", label: t("tvr.pop.locked"), icon: <Lock size={15} /> },
                      ]}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            {may("lock") ? <p className="tvr-dim tvr-pop-hint">{t("tvr.pop.lockHint")}</p> : null}
            {may("hide") ? (
              <div className="tvr-row tvr-pop-hide">
                <div className="tvr-grow"><div className="tvr-person-nm">{t("tvr.pop.hidden")}</div><div className="tvr-dim tvr-person-sub">{t("tvr.pop.hiddenHint")}</div></div>
                <Switch checked={Boolean(room?.temp?.hidden)} disabled={disabled} label={t("tvr.pop.hidden")} onChange={setHidden} />
              </div>
            ) : null}
            <div className="tvr-sec-t">{t("tvr.pop.people", { n: people.length })}</div>
            <div className="tvr-people">{people.map(personRow)}</div>
            <div className="tvr-hr" />
            <div className="tvr-row">
              <button type="button" className="tvr-btn is-ghost is-sm" disabled={disabled} onClick={() => setView("invite")}><UserPlus size={15} />{t("tvr.pop.invite")}</button>
              <button type="button" className="tvr-btn is-dghost is-sm tvr-push" disabled={disabled} onClick={close}><Trash2 size={15} />{t("tvr.pop.closeRoom")}</button>
            </div>
          </>
        )}
      </div>
    </OverlayPortal>
  );
}

