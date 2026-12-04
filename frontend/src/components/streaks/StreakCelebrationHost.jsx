import { useCallback } from "react";
import { useLocale } from "../../context/LocaleContext";
import { useDmStreaks, dismissCelebration } from "../../lib/dmStreakStore";
import { resolveDisplayName } from "../../lib/userProfile";
import StreakSheet from "./StreakSheet.jsx";
import StreakCelebration from "./StreakCelebration.jsx";

/**
 * App-level host of the milestone celebration (socket dm:streak:milestone, queued by
 * lib/dmStreakStore.js): one at a time, dismissed for good when closed. Mounted once in App.jsx.
 */
export default function StreakCelebrationHost({ friends = [], onNavigate }) {
  const { t } = useLocale();
  const { celebrations } = useDmStreaks();
  const item = celebrations[0] || null;
  const close = useCallback(() => {
    if (item) dismissCelebration(item.id);
  }, [item]);
  const equip = useCallback(() => {
    close();
    onNavigate?.("/settings/badges");
  }, [close, onNavigate]);
  if (!item) return null;
  const friend = (friends || []).find((f) => f && String(f.id) === String(item.peerId)) || null;
  const name = friend ? resolveDisplayName(friend) : "";
  return (
    <StreakSheet onClose={close} label={t("dms.cel.label")} className="is-cel">
      <StreakCelebration item={item} peerName={name} onClose={close} onEquipBadge={onNavigate ? equip : null} />
    </StreakSheet>
  );
}
