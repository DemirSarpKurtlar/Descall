/**
 * "… beri arkadaşsınız" for a friend (hover card, profile). Only the two friends ever get the
 * data (GET /api/friend-anniversary/:id answers 404 to anyone else and when either side turned
 * the profile line off), so this renders nothing for everybody else.
 */
import { useFriendAnniversary } from "../../lib/friendAnniversaryStore";
import { FriendSinceLine } from "./AnniversaryParts.jsx";

export default function FriendSince({ userId, variant = "hover", enabled = true }) {
  const detail = useFriendAnniversary(enabled && userId ? String(userId) : null);
  return detail ? <FriendSinceLine detail={detail} variant={variant} /> : null;
}
