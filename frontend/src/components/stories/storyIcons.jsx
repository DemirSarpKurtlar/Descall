// Story viewer / composer icons (draft B): the app's Phosphor set (components/ui/Icon.jsx),
// wrapped the same way, under the Phosphor names the draft uses. Decorative unless labelled.
import { createElement, forwardRef } from "react";
import { DescallMark } from "../social/AdminBadge.jsx";
import {
  X as PX,
  Pause as PPause,
  Play as PPlay,
  SpeakerHigh as PSpeakerHigh,
  SpeakerSlash as PSpeakerSlash,
  DotsThree as PDotsThree,
  DotsThreeVertical as PDotsThreeVertical,
  CaretLeft as PCaretLeft,
  CaretRight as PCaretRight,
  Heart as PHeart,
  Fire as PFire,
  HandsClapping as PHandsClapping,
  SmileyWink as PSmileyWink,
  Sparkle as PSparkle,
  ThumbsUp as PThumbsUp,
  PaperPlaneRight as PPaperPlaneRight,
  Trash as PTrash,
  DownloadSimple as PDownloadSimple,
  Gear as PGear,
  UserCircle as PUserCircle,
  EyeSlash as PEyeSlash,
  Flag as PFlag,
  Check as PCheck,
  Plus as PPlus,
  Eye as PEye,
  ChatCircle as PChatCircle,
  Lock as PLock,
  FilmStrip as PFilmStrip,
  MusicNotes as PMusicNotes,
  MusicNote as PMusicNote,
  GameController as PGameController,
  Users as PUsers,
  TextAa as PTextAa,
  Palette as PPalette,
  Medal as PMedal,
  Lightning as PLightning,
  ArrowsClockwise as PArrowsClockwise,
  Images as PImages,
  Camera as PCamera,
  ArrowClockwise as PArrowClockwise,
  WarningCircle as PWarningCircle,
} from "@phosphor-icons/react/dist/ssr";

function make(Glyph, name) {
  const C = forwardRef(function StoryIcon(props, ref) {
    const { size = 24, color = "currentColor", weight = "regular", className, ...rest } = props;
    const labelled = rest["aria-label"] || rest["aria-labelledby"] || rest.title;
    return createElement(Glyph, {
      ref,
      size,
      color,
      weight,
      className: className ? `ui-icon stv-ic ${className}` : "ui-icon stv-ic",
      "aria-hidden": labelled ? undefined : true,
      focusable: "false",
      ...rest,
    });
  });
  C.displayName = name;
  return C;
}

export const IcX = make(PX, "IcX");
export const IcPause = make(PPause, "IcPause");
export const IcPlay = make(PPlay, "IcPlay");
export const IcSpeaker = make(PSpeakerHigh, "IcSpeaker");
export const IcSpeakerOff = make(PSpeakerSlash, "IcSpeakerOff");
export const IcDots = make(PDotsThree, "IcDots");
export const IcDotsV = make(PDotsThreeVertical, "IcDotsV");
export const IcLeft = make(PCaretLeft, "IcLeft");
export const IcRight = make(PCaretRight, "IcRight");
export const IcHeart = make(PHeart, "IcHeart");
export const IcFire = make(PFire, "IcFire");
export const IcClap = make(PHandsClapping, "IcClap");
export const IcWink = make(PSmileyWink, "IcWink");
export const IcSparkle = make(PSparkle, "IcSparkle");
export const IcThumbsUp = make(PThumbsUp, "IcThumbsUp");
export const IcSend = make(PPaperPlaneRight, "IcSend");
export const IcTrash = make(PTrash, "IcTrash");
export const IcDownload = make(PDownloadSimple, "IcDownload");
export const IcGear = make(PGear, "IcGear");
export const IcUser = make(PUserCircle, "IcUser");
export const IcEyeOff = make(PEyeSlash, "IcEyeOff");
export const IcFlag = make(PFlag, "IcFlag");
export const IcCheck = make(PCheck, "IcCheck");
export const IcPlus = make(PPlus, "IcPlus");
export const IcEye = make(PEye, "IcEye");
export const IcChat = make(PChatCircle, "IcChat");
export const IcLock = make(PLock, "IcLock");
export const IcFilm = make(PFilmStrip, "IcFilm");
export const IcMusic = make(PMusicNotes, "IcMusic");
export const IcNote = make(PMusicNote, "IcNote");
export const IcGame = make(PGameController, "IcGame");
export const IcUsers = make(PUsers, "IcUsers");
export const IcText = make(PTextAa, "IcText");
export const IcPalette = make(PPalette, "IcPalette");
export const IcMedal = make(PMedal, "IcMedal");
export const IcFlash = make(PLightning, "IcFlash");
export const IcFlip = make(PArrowsClockwise, "IcFlip");
export const IcImages = make(PImages, "IcImages");
export const IcCamera = make(PCamera, "IcCamera");
export const IcRetry = make(PArrowClockwise, "IcRetry");
export const IcWarn = make(PWarningCircle, "IcWarn");

export const REACTION_ICONS = {
  heart: IcHeart,
  fire: IcFire,
  handsclapping: IcClap,
  smileywink: IcWink,
  sparkle: IcSparkle,
  thumbsup: IcThumbsUp,
};

/** The Descall mark (the one path, components/social/AdminBadge.jsx). */
export function StoryMark({ size = 22 }) {
  return <DescallMark size={size} />;
}
