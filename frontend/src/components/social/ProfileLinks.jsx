// Profile links (Settings v4 "Profil"): the brand glyph of each link kind and the link row the
// profile card and the hover card show. Phosphor Regular, wrapped like components/ui/Icon.jsx
// (the brand logos are not in the shared set yet).
import { createElement, forwardRef } from "react";
import {
  GithubLogo, GitlabLogo, YoutubeLogo, TwitchLogo, XLogo, InstagramLogo, TiktokLogo, LinkedinLogo,
  RedditLogo, SpotifyLogo, SteamLogo, SoundcloudLogo, TelegramLogo, BehanceLogo, DribbbleLogo,
  PinterestLogo, PatreonLogo, FacebookLogo, ThreadsLogo, LinktreeLogo, MediumLogo, Globe, SealCheck,
} from "@phosphor-icons/react/dist/ssr";
import { useT } from "../../context/LocaleContext";
import { LINK_KIND_NAMES } from "../../lib/profileV4.js";
import "../../styles/profile-links.css";

function make(Glyph, name) {
  const C = forwardRef(function LinkIcon(props, ref) {
    const { size = 18, color = "currentColor", weight = "regular", className, ...rest } = props;
    const labelled = rest["aria-label"] || rest["aria-labelledby"] || rest.title;
    return createElement(Glyph, {
      ref, size, color, weight: weight === "bold" || weight === "fill" ? weight : "regular",
      className: className ? `ui-icon ${className}` : "ui-icon",
      "aria-hidden": labelled ? undefined : true,
      focusable: "false",
      ...rest,
    });
  });
  C.displayName = name;
  return C;
}

const GLYPHS = {
  website: make(Globe, "LinkWebsite"),
  github: make(GithubLogo, "LinkGithub"),
  gitlab: make(GitlabLogo, "LinkGitlab"),
  youtube: make(YoutubeLogo, "LinkYoutube"),
  twitch: make(TwitchLogo, "LinkTwitch"),
  x: make(XLogo, "LinkX"),
  instagram: make(InstagramLogo, "LinkInstagram"),
  tiktok: make(TiktokLogo, "LinkTiktok"),
  linkedin: make(LinkedinLogo, "LinkLinkedin"),
  reddit: make(RedditLogo, "LinkReddit"),
  spotify: make(SpotifyLogo, "LinkSpotify"),
  steam: make(SteamLogo, "LinkSteam"),
  soundcloud: make(SoundcloudLogo, "LinkSoundcloud"),
  telegram: make(TelegramLogo, "LinkTelegram"),
  behance: make(BehanceLogo, "LinkBehance"),
  dribbble: make(DribbbleLogo, "LinkDribbble"),
  pinterest: make(PinterestLogo, "LinkPinterest"),
  patreon: make(PatreonLogo, "LinkPatreon"),
  facebook: make(FacebookLogo, "LinkFacebook"),
  threads: make(ThreadsLogo, "LinkThreads"),
  linktree: make(LinktreeLogo, "LinkLinktree"),
  medium: make(MediumLogo, "LinkMedium"),
};

export const VerifiedMark = make(SealCheck, "VerifiedMark");

export function LinkKindIcon({ kind, size = 18, ...rest }) {
  const C = GLYPHS[kind] || GLYPHS.website;
  return <C size={size} {...rest} />;
}

/** "GitHub" / "Web sitesi". */
export function useLinkKindName() {
  const t = useT();
  return (kind) => LINK_KIND_NAMES[kind] || t("s4p.kindWebsite");
}

/**
 * Links on someone's profile (profile window, hover card). Opens in a new tab with
 * rel="noopener noreferrer nofollow ugc"; a verified link (rel="me" back to the profile) has a seal.
 */
export default function ProfileLinks({ links, variant = "card", className = "" }) {
  const t = useT();
  const nameOf = useLinkKindName();
  const list = Array.isArray(links) ? links.filter((l) => l && /^https:\/\//i.test(String(l.url || ""))) : [];
  if (!list.length) return null;
  return (
    <ul className={`pfl pfl-${variant}${className ? ` ${className}` : ""}`} aria-label={t("s4p.linksTitle")} data-testid="profile-links">
      {list.map((l) => (
        <li key={l.url}>
          <a className="pfl-a" href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" title={l.url}>
            <span className="pfl-ic"><LinkKindIcon kind={l.kind} size={variant === "chip" ? 15 : 17} /></span>
            <span className="pfl-tx">
              <b>{nameOf(l.kind)}</b>
              <small>{l.label}</small>
            </span>
            {l.verified ? (
              <span className="pfl-ok" title={t("s4p.linkVerifiedTip")}>
                <VerifiedMark size={15} weight="fill" aria-label={t("s4p.linkVerified")} />
              </span>
            ) : null}
          </a>
        </li>
      ))}
    </ul>
  );
}
