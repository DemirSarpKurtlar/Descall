// Story DM card icons (draft A "Mini hikâye"): the app's Phosphor set, wrapped like
// components/ui/Icon.jsx. Decorative unless labelled.
import { createElement, forwardRef } from "react";
import {
  ArrowUUpLeft as PArrowUUpLeft,
  At as PAt,
  Question as PQuestion,
  Microphone as PMicrophone,
  Play as PPlay,
  Hourglass as PHourglass,
  Heart as PHeart,
  Fire as PFire,
  HandsClapping as PHandsClapping,
  SmileyWink as PSmileyWink,
  Sparkle as PSparkle,
  ThumbsUp as PThumbsUp,
  Check as PCheck,
} from "@phosphor-icons/react/dist/ssr";

function make(Glyph, name) {
  const C = forwardRef(function DmCardIcon(props, ref) {
    const { size = 16, color = "currentColor", weight = "regular", className, ...rest } = props;
    const labelled = rest["aria-label"] || rest["aria-labelledby"] || rest.title;
    return createElement(Glyph, {
      ref,
      size,
      color,
      weight,
      className: className ? `ui-icon ${className}` : "ui-icon",
      "aria-hidden": labelled ? undefined : true,
      focusable: "false",
      ...rest,
    });
  });
  C.displayName = name;
  return C;
}

export const IcReply = make(PArrowUUpLeft, "IcReply");
export const IcAt = make(PAt, "IcAt");
export const IcQuestion = make(PQuestion, "IcQuestion");
export const IcMic = make(PMicrophone, "IcMic");
export const IcPlay = make(PPlay, "IcPlay");
export const IcHourglass = make(PHourglass, "IcHourglass");
export const IcCheck = make(PCheck, "IcCheck");

/** Story reaction keys (lib/stories/model.js STORY_REACTIONS) to their glyphs (the viewer's set). */
export const REACTION_ICON = {
  heart: make(PHeart, "IcRxHeart"),
  fire: make(PFire, "IcRxFire"),
  handsclapping: make(PHandsClapping, "IcRxClap"),
  smileywink: make(PSmileyWink, "IcRxWink"),
  sparkle: make(PSparkle, "IcRxSparkle"),
  thumbsup: make(PThumbsUp, "IcRxThumbsUp"),
};
