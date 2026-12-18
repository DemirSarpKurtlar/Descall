/**
 * The mini copy of a story inside a DM card (draft A "Mini hikâye", StoryReplyCard.jsx): the same
 * StoryContent the viewer draws, still (no video, no ticking countdown, stickers never answer),
 * in a 9:16 size container so every cqw size scales with the tile. Lazy: it pulls the viewer /
 * editor styles and the card art only when a chat shows a story card.
 */
import { StoryContent } from "./StoryCards.jsx";
import "../../styles/story-viewer.css";
import "../../styles/story-editor.css";

export default function StoryMini({ story, owner }) {
  return <StoryContent story={story} owner={owner} still showChip={false} muted />;
}
