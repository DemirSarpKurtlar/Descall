// Icons a release note may use (lib/whatsNew.js WN_ICONS lists the same names; the selftest
// compares them). Phosphor, like the rest of the app.
import {
  AppWindow,
  ArrowsOut,
  ChatCircleDots,
  CheckCircle,
  Circle,
  Gear,
  HandTap,
  Heart,
  Lock,
  PaintBrush,
  Palette,
  Play,
  Plus,
  Rocket,
  Screencast,
  Scribble,
  ShareNetwork,
  ShieldCheck,
  SidebarSimple,
  Sparkle,
  Stack,
  Sticker,
  Storefront,
  TextAa,
  Wallet,
} from "@phosphor-icons/react/dist/ssr";

export const WN_ICON_COMPONENTS = {
  AppWindow,
  ArrowsOut,
  ChatCircleDots,
  CheckCircle,
  Circle,
  Gear,
  HandTap,
  Heart,
  Lock,
  PaintBrush,
  Palette,
  Play,
  Plus,
  Rocket,
  Screencast,
  Scribble,
  ShareNetwork,
  ShieldCheck,
  SidebarSimple,
  Sparkle,
  Stack,
  Sticker,
  Storefront,
  TextAa,
  Wallet,
};

export function WnIcon({ name, size = 20, weight = "regular" }) {
  const C = WN_ICON_COMPONENTS[name] || Sparkle;
  return <C size={size} weight={weight} aria-hidden="true" focusable="false" />;
}
