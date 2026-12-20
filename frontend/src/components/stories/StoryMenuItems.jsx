/**
 * "Hikâyeyi aç · 2 yeni" + "Hikâyelerini sessize al" rows for the existing row / profile menus
 * (draft B screen 6: DM row right click, member row, iPhone long press). Renders nothing when
 * the person has no story visible to me, so the menus stay exactly as before.
 *
 *   <StoryMenuItems user={dm} onClose={close} itemStyle={style} divider />
 *   variant "row" (inline-styled buttons of the classic row menus) or "ctxm" (.ctxm-item rows).
 *
 * Close-friends draft A: "Yakın arkadaşlara ekle / çıkar" sits between the two (draft order:
 * Profili aç, Hikâyeyi aç, Yakın arkadaşlardan çıkar, Hikâyelerini sessize al) and shows for every
 * friend, with or without a story, once the list is usable.
 */
import { useLocale } from "../../context/LocaleContext";
import { EyeOff, Eye, Play } from "../ui/Icon.jsx";
import { resolveDisplayName } from "../../lib/userProfile";
import { ringOpensViewer, unseenCount } from "../../lib/stories/model";
import { CloseFriendMenuRow, closeFriendMenuItem } from "../closeFriends/CloseFriendBits.jsx";
import { muteStories, openStoryViewer, personOf, ringOf, unmuteStories, useStoryPerson, useStoryRing } from "../../lib/stories/store";
import { useCloseFriendFlag } from "../../lib/closeFriends/store";
import { trGenitive } from "../../lib/trSuffix";

export function storyNameVars(user, locale) {
  const name = String(resolveDisplayName(user) || user?.username || "");
  return { name, nameGen: String(locale || "").startsWith("tr") ? trGenitive(name) : name };
}

/**
 * The same two rows as `components/ui/ContextMenu.jsx` items (desk friends page, server menus):
 * `[...storyContextItems(user, t), "-", ...rest]`. Read once when the menu opens; [] when the
 * person has no story visible to me.
 */
const hasStory = (state) => ringOpensViewer(state) && state !== "own";

export function storyContextItems(user, t, { separator = true } = {}) {
  const state = ringOf(user?.id);
  const cf = closeFriendMenuItem(user, t);
  if (!user?.id) return [];
  if (!hasStory(state)) return cf ? (separator ? [cf, "-"] : [cf]) : [];
  const person = personOf(user.id);
  const n = person ? unseenCount(person) : 0;
  const muted = Boolean(person?.muted);
  const items = [
    {
      id: "story-open",
      label: t("sto.menu.open"),
      icon: Play,
      hint: n > 0 && !muted ? t("sto.menu.new", { n }) : undefined,
      onSelect: () => openStoryViewer({ userId: user.id }),
    },
    ...(cf ? [cf] : []),
    {
      id: "story-mute",
      label: muted ? t("sto.menu.unmute") : t("sto.menu.mute"),
      icon: muted ? Eye : EyeOff,
      onSelect: () => {
        if (muted) void unmuteStories(user.id);
        else void muteStories(user, { icon: EyeOff });
      },
    },
  ];
  return separator ? [...items, "-"] : items;
}

/** No story: only the close-friends row (friends), with the same dividers. */
function CloseRowOnly({ user, onClose, itemStyle, divider, dividerStyle, dividerClassName, dividerBefore, className, iconColor, testPrefix }) {
  const f = useCloseFriendFlag(user?.id);
  if (!f.canList) return null;
  const sep = dividerClassName
    ? <div role="separator" className={dividerClassName} />
    : <div role="separator" style={dividerStyle || { height: 1, background: "var(--border-2)", margin: "4px 6px" }} />;
  return (
    <>
      {dividerBefore ? sep : null}
      <CloseFriendMenuRow user={user} onClose={onClose} className={className} itemStyle={itemStyle} iconColor={iconColor} testPrefix={testPrefix} />
      {divider ? sep : null}
    </>
  );
}

export default function StoryMenuItems({ user, onClose, itemStyle, divider = true, dividerStyle, dividerClassName, dividerBefore = false, className = "", iconColor = "var(--text-muted)", testPrefix = "sto-menu" }) {
  const { t } = useLocale();
  const state = useStoryRing(user?.id);
  const person = useStoryPerson(user?.id);
  if (!user?.id) return null;
  if (!hasStory(state)) {
    return (
      <CloseRowOnly user={user} onClose={onClose} itemStyle={itemStyle} divider={divider} dividerStyle={dividerStyle} dividerClassName={dividerClassName} dividerBefore={dividerBefore} className={className} iconColor={iconColor} testPrefix={testPrefix} />
    );
  }
  const n = person ? unseenCount(person) : 0;
  const muted = Boolean(person?.muted);
  const close = () => onClose?.();
  const sep = dividerClassName
    ? <div role="separator" className={dividerClassName} />
    : <div role="separator" style={dividerStyle || { height: 1, background: "var(--border-2)", margin: "4px 6px" }} />;
  return (
    <>
      {dividerBefore ? sep : null}
      <button
        type="button"
        role="menuitem"
        className={className}
        style={itemStyle}
        data-testid={`${testPrefix}-open`}
        onClick={() => {
          close();
          openStoryViewer({ userId: user.id });
        }}
      >
        <Play size={14} weight="fill" style={{ color: iconColor }} aria-hidden="true" />
        <span style={{ flex: 1, textAlign: "start" }}>{t("sto.menu.open")}</span>
        {n > 0 && !muted ? <small className="sto-menu-n">{t("sto.menu.new", { n })}</small> : null}
      </button>
      <CloseFriendMenuRow user={user} onClose={onClose} className={className} itemStyle={itemStyle} iconColor={iconColor} testPrefix={testPrefix} />
      <button
        type="button"
        role="menuitem"
        className={className}
        style={itemStyle}
        data-testid={`${testPrefix}-mute`}
        onClick={() => {
          close();
          if (muted) void unmuteStories(user.id);
          else void muteStories(user, { icon: EyeOff });
        }}
      >
        {muted ? <Eye size={14} style={{ color: iconColor }} aria-hidden="true" /> : <EyeOff size={14} style={{ color: iconColor }} aria-hidden="true" />}
        {muted ? t("sto.menu.unmute") : t("sto.menu.mute")}
      </button>
      {divider ? sep : null}
    </>
  );
}
