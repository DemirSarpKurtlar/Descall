// Yakın arkadaşlar icons (close-friends draft A): the app's Phosphor set, wrapped like
// components/stories/storyIcons.jsx. Decorative unless labelled.
import { createElement, forwardRef } from "react";
import {
  ArrowRight as PArrowRight,
  ChatCircle as PChatCircle,
  Check as PCheck,
  Copy as PCopy,
  DotsThree as PDotsThree,
  EyeSlash as PEyeSlash,
  MagnifyingGlass as PMagnifyingGlass,
  PencilSimple as PPencilSimple,
  Play as PPlay,
  Star as PStar,
  Sticker as PSticker,
  TextAa as PTextAa,
  User as PUser,
  UsersThree as PUsersThree,
  X as PX,
} from "@phosphor-icons/react/dist/ssr";

function make(Glyph, name) {
  const C = forwardRef(function CloseFriendsIcon(props, ref) {
    const { size = 20, color = "currentColor", weight = "regular", className, ...rest } = props;
    const labelled = rest["aria-label"] || rest["aria-labelledby"] || rest.title;
    return createElement(Glyph, {
      ref,
      size,
      color,
      weight,
      className: className ? `ui-icon clf-ic ${className}` : "ui-icon clf-ic",
      "aria-hidden": labelled ? undefined : true,
      focusable: "false",
      ...rest,
    });
  });
  C.displayName = name;
  return C;
}

export const CfArrow = make(PArrowRight, "CfArrow");
export const CfChat = make(PChatCircle, "CfChat");
export const CfCheck = make(PCheck, "CfCheck");
export const CfCopy = make(PCopy, "CfCopy");
export const CfDots = make(PDotsThree, "CfDots");
export const CfEyeOff = make(PEyeSlash, "CfEyeOff");
export const CfSearch = make(PMagnifyingGlass, "CfSearch");
export const CfPencil = make(PPencilSimple, "CfPencil");
export const CfPlay = make(PPlay, "CfPlay");
export const CfStar = make(PStar, "CfStar");
export const CfSticker = make(PSticker, "CfSticker");
export const CfText = make(PTextAa, "CfText");
export const CfUser = make(PUser, "CfUser");
export const CfUsers = make(PUsersThree, "CfUsers");
export const CfX = make(PX, "CfX");

/** Star that is always filled (the green tiles, chips and pills of the draft). */
export function StarFill(props) {
  return <CfStar weight="fill" {...props} />;
}
