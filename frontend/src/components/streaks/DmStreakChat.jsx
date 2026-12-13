import { useCallback, useMemo, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { useDmStreak, useDmStreaks } from "../../lib/dmStreakStore";
import { liveView, hoursMinutes, msUntil } from "../../lib/dmStreakModel";
import { resolveDisplayName } from "../../lib/userProfile";
import StreakHeaderChip from "./StreakHeaderChip.jsx";
import TodayCard from "./TodayCard.jsx";
import StreakRiskStrip from "./StreakRiskStrip.jsx";
import PokeButton from "./PokeButton.jsx";
import StreakSheet from "./StreakSheet.jsx";
import StreakCardPanel from "./StreakCardPanel.jsx";
import StreakRestoreSheet from "./StreakRestoreSheet.jsx";
import { firstWritesToday, lastOwnPokeAt, todayDismissKey } from "./streakUi";

function readHidden(key) {
  try {
    return window.localStorage?.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * ChatPanel glue for a 1:1 DM with a friend (never groups or server channels): the pieces of
 * the merged B + C design as ready elements, so ChatPanel only places them.
 *   chip     header chip (opens the streak card, or the restore screen when broken)
 *   poke     header Dürt (icon; B/C's yellow pill while the friend still has to write at risk)
 *   today    "Bugünün kartı" (alive, today open, not hidden for today)
 *   risk     B's risk strip above the composer (20:00 to 00:00, today open)
 *   overlays the streak card / restore sheet
 * A friend without a streak (day 0) gets only the Dürt button.
 */
export function useDmStreakChat({ peer, me, friends, messages, socket, isMobile = false }) {
  const { t } = useLocale();
  const { toast } = useToast();
  const peerId = peer?.id ? String(peer.id) : null;
  const meId = me?.id ? String(me.id) : null;
  const isFriend = Boolean(peerId && peerId !== meId && (friends || []).some((f) => f && String(f.id) === peerId));
  const raw = useDmStreak(isFriend ? peerId : null);
  const snap = useDmStreaks();
  const now = Date.now();
  const minute = Math.floor(now / 60000) + (snap.tick || 0) * 0;
  const view = useMemo(() => (raw ? liveView(raw, now) : null), [raw, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const [panel, setPanel] = useState(null); // "card" | "restore" | null
  const [hiddenKey, setHiddenKey] = useState(null);
  const firsts = useMemo(() => firstWritesToday(messages, meId, peerId, now), [messages, meId, peerId, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const pokeSeenAt = useMemo(() => lastOwnPokeAt(messages, meId), [messages, meId]);
  const peerName = peer ? resolveDisplayName(peer) : "";

  const open = useCallback(() => {
    setPanel(view?.status === "broken" ? "restore" : "card");
  }, [view?.status]);
  const close = useCallback(() => setPanel(null), []);
  // Emoji panel quick button (owner pick B): the same poke, closes the panel once sent.
  // A stable function: it is a MessageComposer prop, and a new one every ChatPanel
  // render (typing indicator, presence) re-rendered the whole composer.
  const pokePickerFn = useCallback(
    (onSent) => <PokeButton socket={socket} peerId={peerId} peerName={peerName} variant="picker" seenAt={pokeSeenAt} onSent={onSent} />,
    [socket, peerId, peerName, pokeSeenAt],
  );

  if (!isFriend) return { active: false, view: null, chip: null, poke: null, pokePicker: null, today: null, risk: null, overlays: null };

  const left = view?.endsAt ? hoursMinutes(msUntil(view.endsAt, now)) : null;
  const timeLeft = left ? (left.h ? t("dms.dur.hm", left) : t("dms.dur.m", left)) : "";
  const dismissKey = peerId ? todayDismissKey(peerId, now) : "";
  const hiddenToday = hiddenKey === dismissKey || (dismissKey && readHidden(dismissKey));
  const hideToday = () => {
    try {
      window.localStorage?.setItem(dismissKey, "1");
    } catch {
      /* ignore */
    }
    setHiddenKey(dismissKey);
  };

  const alive = view && (view.status === "alive" || view.status === "risk");
  const peerOpen = alive && !(view.peerToday || firsts.peer);
  const prominent = Boolean(view?.status === "risk" && peerOpen);

  const chip = view ? <StreakHeaderChip view={view} peerName={peerName} compact={isMobile} onOpen={open} now={now} /> : null;
  const poke = socket ? <PokeButton socket={socket} peerId={peerId} peerName={peerName} variant="header" prominent={prominent && !isMobile} seenAt={pokeSeenAt} /> : null;
  const pokePicker = socket ? pokePickerFn : null;
  const today =
    alive && !view.doneToday && !hiddenToday ? (
      <TodayCard
        view={view}
        peerName={peerName}
        meName={me ? resolveDisplayName(me) : ""}
        firsts={firsts}
        now={now}
        timeLeft={timeLeft}
        compact={isMobile}
        socket={socket}
        peerId={peerId}
        pokeSeenAt={pokeSeenAt}
        onOpen={open}
        onHide={hideToday}
      />
    ) : null;
  const risk =
    view?.status === "risk" ? (
      <StreakRiskStrip view={view} peerName={peerName} timeLeft={timeLeft} firsts={firsts} socket={socket} peerId={peerId} pokeSeenAt={pokeSeenAt} minute={minute} compact={isMobile} onOpen={open} />
    ) : null;
  const overlays =
    panel === "card" && view ? (
      <StreakSheet onClose={close} label={t("dms.card.label", { name: peerName })} className="is-card">
        <StreakCardPanel
          view={view}
          peer={peer}
          me={me}
          firsts={firsts}
          timeLeft={timeLeft}
          freeRestoresLeft={snap.freeRestoresLeft}
          socket={socket}
          pokeSeenAt={pokeSeenAt}
          now={now}
          onRestore={() => setPanel("restore")}
        />
      </StreakSheet>
    ) : panel === "restore" && view?.restore ? (
      <StreakSheet onClose={close} label={t("dms.restore.label")} className="is-restore">
        <StreakRestoreSheet
          view={view}
          peerName={peerName}
          peerId={peerId}
          freeLeft={snap.freeRestoresLeft}
          plus={Boolean(snap.plus)}
          balance={typeof me?.descoinBalance === "number" ? me.descoinBalance : null}
          now={now}
          onDone={(out) => {
            close();
            toast?.(t("dms.restore.done", { n: out?.count || view.restore.count || 0 }), "success");
          }}
        />
      </StreakSheet>
    ) : null;

  return { active: true, view, chip, poke, pokePicker, today, risk, overlays };
}
