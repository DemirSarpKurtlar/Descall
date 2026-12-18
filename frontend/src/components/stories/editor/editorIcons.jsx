// Story editor (draft A "Sağ ray") icons: the app's Phosphor set, looked up by the Phosphor name
// the draft uses (docs/design/story-editor/edrafts.js). Decorative unless labelled. No emoji.
import { createElement } from "react";
import {
  At, ArrowClockwise, ArrowLineUp, ArrowUUpLeft, ArrowUUpRight, Backspace, Calendar, Camera, CameraRotate, CaretLeft, CaretRight,
  Check, Clock, CloudArrowUp, Copy, Crop, Crown, DotsThree, DownloadSimple, Eraser, Eye, Eyedropper, Fire, FlipHorizontal,
  GameController, HandsClapping, Heart, Highlighter, Images, Info, Lightning, MagicWand, MagnifyingGlass, Medal, Microphone,
  Moon, MusicNotes, PaintBucket, PaperPlaneRight, Pen, Plus, Question, Scribble, Smiley, Sparkle, SquaresFour, Star, Sticker,
  TextAa, TextAlignCenter, TextAlignLeft, TextAlignRight, ThumbsUp, Timer, Trash, Users, X, ChartBar, Sliders, LockSimple,
  Bell, CheckCircle, MicrophoneSlash,
} from "@phosphor-icons/react/dist/ssr";

const ICONS = {
  At, ArrowClockwise, ArrowLineUp, ArrowUUpLeft, ArrowUUpRight, Backspace, Calendar, Camera, CameraRotate, CaretLeft, CaretRight,
  Check, Clock, CloudArrowUp, Copy, Crop, Crown, DotsThree, DownloadSimple, Eraser, Eye, Eyedropper, Fire, FlipHorizontal,
  GameController, HandsClapping, Heart, Highlighter, Images, Info, Lightning, MagicWand, MagnifyingGlass, Medal, Microphone,
  Moon, MusicNotes, PaintBucket, PaperPlaneRight, Pen, Plus, Question, Scribble, Smiley, Sparkle, SquaresFour, Star, Sticker,
  TextAa, TextAlignCenter, TextAlignLeft, TextAlignRight, ThumbsUp, Timer, Trash, Users, X, ChartBar, Sliders, LockSimple,
  Bell, CheckCircle, MicrophoneSlash,
};

export const EDITOR_ICON_NAMES = Object.freeze(Object.keys(ICONS));

/** <EdIcon name="TextAa" size={20} weight="fill" />; unknown names draw nothing. */
export function EdIcon({ name, size = "1em", weight = "regular", className = "", ...rest }) {
  const Glyph = ICONS[name];
  if (!Glyph) return null;
  const labelled = rest["aria-label"] || rest["aria-labelledby"] || rest.title;
  return createElement(Glyph, {
    size,
    weight,
    color: "currentColor",
    className: className ? `ui-icon ste-ic ${className}` : "ui-icon ste-ic",
    "aria-hidden": labelled ? undefined : true,
    focusable: "false",
    ...rest,
  });
}
