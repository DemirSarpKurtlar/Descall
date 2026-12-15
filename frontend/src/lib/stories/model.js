// TEMPORARY PLACEHOLDER (claude/stories-viewer): the stories core branch owns this file.
// Drop this commit at merge. The viewer reads storyDurationMs through a namespace import
// with a local fallback (lib/stories/viewerModel.js), so the real module may name it freely.
export const PHOTO_MS = 5000;
export const TEXT_MS = 5000;
export const CARD_MS = 6000;
export const VIDEO_MAX_MS = 60000;

export function storyDurationMs(story) {
  const kind = story?.kind;
  if (kind === "video") {
    const d = Number(story?.durationMs) || 0;
    return d > 0 ? Math.min(VIDEO_MAX_MS, d) : 15000;
  }
  if (kind === "photo") return PHOTO_MS;
  if (kind === "text") return TEXT_MS;
  return CARD_MS;
}
