/** "1 yıl" / "1 ay" after a friend's name in the DM list, only on the day itself (draft A screen 1). */
import { useAnniversaryToday } from "../../lib/friendAnniversaryStore";
import { AnniversaryChip } from "./AnniversaryParts.jsx";

export default function AnniversaryRowChip({ userId }) {
  const item = useAnniversaryToday(userId ? String(userId) : null);
  return item ? <AnniversaryChip item={item} /> : null;
}
