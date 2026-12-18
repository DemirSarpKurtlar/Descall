/**
 * Davet merdiveni entries of the desk-nav home column (draft A): the "Davet et" row with the
 * small progress (2/3 and a bar) and the mini card at the bottom ("Bağlantı rozetine 1
 * arkadaş kaldı"). Numbers from GET /api/invites/me?summary=1 (shared, one request a minute).
 * Styles: desk-nav-home.css (.dnav scope).
 */
import { useMemo } from "react";
import { useLocale, useT } from "../../../context/LocaleContext";
import { Gift } from "../../ui/Icon.jsx";
import { buildLadder } from "../../../lib/inviteLadder.js";
import { useInviteLadder } from "./ladderData.js";
import { miniText } from "./ladderText.js";

function useLadderSummary() {
  const { locale } = useLocale();
  const { data } = useInviteLadder("summary");
  const ladder = useMemo(() => (data ? buildLadder(data, { locale }) : null), [data, locale]);
  return { ladder, locale };
}

export function DeskInviteRow({ active = false, onOpen }) {
  const t = useT();
  const { ladder } = useLadderSummary();
  const p = ladder?.progress;
  let label = t("ivl.row");
  if (p && p.target) label = t("ivl.rowAria", { n: p.count, target: p.target });
  else if (p) label = t("ivl.rowAriaDone", { n: p.count });
  return (
    <button
      type="button"
      className={`dnav-nv${active ? " is-act" : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      onClick={() => onOpen?.()}
      data-testid="dnav-invite"
    >
      <Gift size={20} aria-hidden="true" />
      <span className="dnav-lb">{t("ivl.row")}</span>
      {p && p.target ? (
        <span className="dnav-prog" aria-hidden="true">
          {p.count}/{p.target}
          <span className="dnav-prog-bar"><i style={{ width: `${Math.round(p.pct * 100)}%` }} /></span>
        </span>
      ) : null}
    </button>
  );
}

export function DeskInviteMini({ onOpen }) {
  const t = useT();
  const { ladder, locale } = useLadderSummary();
  if (!ladder || !ladder.steps.length) return null;
  const tx = miniText(ladder, t, locale);
  if (!tx) return null;
  const pct = ladder.allDone ? 1 : ladder.progress.pct;
  return (
    <button type="button" className="dnav-ivmini" onClick={() => onOpen?.()} data-testid="dnav-invite-mini">
      <b>{tx.title}</b>
      <small>{tx.sub}</small>
      <span className="dnav-ivmini-tr" aria-hidden="true"><i style={{ width: `${Math.round(pct * 100)}%` }} /></span>
    </button>
  );
}
