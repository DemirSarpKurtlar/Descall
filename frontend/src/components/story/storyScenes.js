/**
 * Builds the two stories (scene + window copy) from app data in the reader's language.
 * Pure apart from `t` / `locale`: the streak from the DM streak view and the two people, the
 * badge from the "Rozet kazandın" item. Nothing else goes on a card (lib/storyShare.js).
 */
import { formatDate, upper } from "../../i18n/format";
import { trLocative } from "../../lib/trSuffix.js";
import { trAblativeDate } from "../../lib/friendAnniversary.js";
import { TIERS as STREAK_TIERS } from "../../lib/dmStreakModel.js";
import { anniversaryScene, badgeScene, photoHiddenForStory, storyName, storySerial, streakScene, streakStartDay, streakTierFor } from "../../lib/storyShare.js";

const dayDate = (ymd) => new Date(`${ymd}T12:00:00Z`);

/** { scene, meta } for a DM streak milestone. */
export function buildStreakStory({ t, locale, me, peer, days, milestone = null, startedOn = null, now = Date.now() }) {
  const n = Math.max(1, Math.floor(Number(days) || Number(milestone) || 1));
  const a = storyName(me);
  const b = storyName(peer);
  const date = formatDate(dayDate(streakStartDay({ startedOn, count: n, now })), locale, { day: "numeric", month: "long", timeZone: "UTC" });
  const dateAbl = locale === "tr" ? `${trLocative(date)}n` : date;
  const names = t("sts.cardNames", { a, b });
  const scene = streakScene({
    days: n,
    milestone,
    me,
    peer,
    username: me?.username,
    locale,
    text: {
      label: upper(t("sts.cardLabel"), locale),
      names,
      since: t("sts.cardSince", { date, dateAbl }),
      cta: t("sts.cardCta"),
    },
  });
  const tier = STREAK_TIERS[streakTierFor(n)] || STREAK_TIERS[0];
  const flame = t("sts.flame", { tier: t(`dms.tier.${tier.key}`) });
  return {
    scene,
    meta: {
      title: t("sts.titleStreak", { n }),
      sub: t("sts.subStreak", { names, flame }),
      phoneTitle: t("sts.phoneTitleStreak"),
      phoneSub: t("sts.phoneSubStreak", { names, n }),
      // No "5 s video" promise where only the image can be made.
      subImage: `${t("sts.phoneSubStreak", { names, n })} · ${flame}`,
      privacy: photoHiddenForStory(peer) ? t("sts.privacy", { name: b }) : "",
    },
  };
}

/** { scene, meta } for a friend anniversary (count = whole days since the friendship started). */
export function buildAnniversaryStory({ t, locale, me, peer, since, day, elapsedText = "" }) {
  const from = Date.parse(`${String(since || "").slice(0, 10)}T12:00:00Z`);
  const to = Date.parse(`${String(day || "").slice(0, 10)}T12:00:00Z`);
  const days = Number.isFinite(from) && Number.isFinite(to) ? Math.max(1, Math.round((to - from) / 86400000)) : 1;
  const a = storyName(me);
  const b = storyName(peer);
  const date = formatDate(dayDate(String(since).slice(0, 10)), locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const dateAbl = locale === "tr" ? trAblativeDate(date) : date;
  const names = t("fan.storyNames", { a, b });
  const scene = anniversaryScene({
    days,
    me,
    peer,
    username: me?.username,
    locale,
    text: { label: upper(t("fan.storyLabel"), locale), names, since: t("fan.storySince", { date, dateAbl }), cta: t("sts.cardCta") },
  });
  const sub = t("fan.storySub", { names, elapsed: elapsedText });
  return {
    scene,
    meta: {
      title: t("fan.storyTitle"),
      sub,
      phoneTitle: t("fan.storyTitle"),
      phoneSub: sub,
      subImage: sub,
      privacy: photoHiddenForStory(peer) ? t("sts.privacy", { name: b }) : "",
    },
  };
}

/**
 * { scene, meta } for an earned badge. `copy` = useBadgeCopy() (name, desc, tierLabel);
 * `holders` = the holder count or null (then the tile is left out).
 */
export function buildBadgeStory({ t, locale, me, item, copy, holders = null, tier = "nadir" }) {
  const serial = storySerial(item?.serial);
  const name = copy.name(item.id);
  const tierLabel = copy.tierLabel(item.id);
  const date = formatDate(item?.grantedAt || Date.now(), locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
  const scene = badgeScene({
    badgeId: item.id,
    tier,
    ribbon: upper(tierLabel, locale),
    serial,
    name,
    desc: copy.desc(item.id),
    tiles: [
      { label: upper(t("sts.tileSerial"), locale), value: serial, mono: true },
      { label: upper(t("sts.tileHolders"), locale), value: holders && holders > 0 ? t("sts.holders", { n: holders }) : null },
      { label: upper(t("sts.tileDate"), locale), value: date },
    ],
    whoText: t("sts.who", { name: storyName(me) }),
    me,
    username: me?.username,
    locale,
    text: { cta: t("sts.cardCta") },
  });
  return {
    scene,
    meta: {
      title: t("sts.titleBadge"),
      sub: t("sts.subBadge", { name, tier: tierLabel, serial }),
      phoneTitle: t("sts.phoneTitleBadge"),
      phoneSub: t("sts.subBadge", { name, tier: tierLabel, serial }),
      privacy: "",
    },
  };
}
