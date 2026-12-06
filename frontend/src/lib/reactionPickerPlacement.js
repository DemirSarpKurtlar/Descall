/**
 * Where the "Add reaction" picker of a message opens (MessageReactions).
 *
 * The picker used to be absolute inside the message (bottom: 100% of the smiley), so on the
 * top message of a chat it opened up under the floating conversation header (and on an image
 * message it went right under it, because the smiley sits below the picture). It now renders
 * on document.body and is placed here: above the smiley when it fits under the header pills
 * and the window bar, else below it, else on the side with more room, clamped to the visible
 * column. Pure: rects in, { left, top, side } out.
 *
 * @param {object} p
 * @param {{left:number,top:number,right:number,bottom:number}} p.anchor  the smiley button
 * @param {{width:number,height:number}} p.size  the picker
 * @param {{left:number,top:number,right:number,bottom:number}} p.clip  visible area (list column / window)
 * @param {Array<{left:number,top:number,right:number,bottom:number}>} [p.obstacles]  header pills, title bar
 * @param {number} [p.gap]  space between the smiley and the picker
 * @param {number} [p.margin]  space kept from the clip edges and the obstacles
 */
/**
 * The lowest edge of what covers the top of the list over the columns [left, right]: the
 * floating header pills and the desktop title bar, or `base` (the list top) when none does.
 * Used by the hover toolbar's reaction pill / full picker flip (MessageList).
 */
export function ceilingOver(obstacles, left, right, base) {
  let top = base;
  for (const r of obstacles || []) {
    if (r && r.right > left && r.left < right) top = Math.max(top, r.bottom);
  }
  return top;
}

export function placeReactionPicker({ anchor, size, clip, obstacles = [], gap = 8, margin = 8 }) {
  const w = Math.max(0, Number(size?.width) || 0);
  const h = Math.max(0, Number(size?.height) || 0);
  const minLeft = clip.left + margin;
  const maxLeft = Math.max(minLeft, clip.right - margin - w);
  const left = Math.round(Math.min(Math.max(anchor.left, minLeft), maxLeft));

  // The lowest edge of anything covering the top of the list over the picker's columns.
  let topLimit = clip.top + margin;
  for (const r of obstacles) {
    if (!r || !(r.right > left && r.left < left + w)) continue;
    if (r.top > anchor.top) continue; // only things above the smiley
    topLimit = Math.max(topLimit, r.bottom + margin);
  }
  const bottomLimit = clip.bottom - margin;

  const above = anchor.top - gap - h;
  if (above >= topLimit) return { left, top: Math.round(above), side: "above" };
  const below = anchor.bottom + gap;
  if (below + h <= bottomLimit) return { left, top: Math.round(below), side: "below" };

  // Fits neither way: the side with more room, kept inside the visible area.
  const roomAbove = anchor.top - gap - topLimit;
  const roomBelow = bottomLimit - (anchor.bottom + gap);
  const side = roomAbove > roomBelow ? "above" : "below";
  const raw = side === "above" ? above : below;
  const top = Math.min(Math.max(raw, topLimit), Math.max(topLimit, bottomLimit - h));
  return { left, top: Math.round(top), side };
}
