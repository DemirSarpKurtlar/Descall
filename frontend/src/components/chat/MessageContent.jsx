/**
 * Lightweight rich-text renderer: **bold**, autolinks, `inline code`, ```code blocks```, @mentions,
 * role mentions (`<@&id>`, messaging phase 5), channel mentions (`<#id>`, a "#kanal" pill that
 * opens the channel; lib/channelMentions.js), server emoji (`<:name:id>`, drawn only inside
 * that server: `emojiServerId`). Keeps the wire format as plain strings.
 */
import { useState, useSyncExternalStore } from "react";
import { useLocale } from "../../context/LocaleContext";
import { getRole, roleColorHex, rolesVersion, subscribeRoles } from "../../lib/roleMentions";
import { channelsVersion, getMentionChannel, isVoiceChannelType, openMentionedChannel, subscribeChannels } from "../../lib/channelMentions";
import { splitHighlightRanges } from "../../lib/textHighlight";
import { splitBlocks, tokenizeInline } from "../../lib/messageMarkdown";
import { displayText } from "../../lib/profanity";
import { splitLogoEmoji } from "../../lib/descallStickers";
import { resolveEmojiAnywhere, serverExpressionsVersion, splitServerEmoji, subscribeServerExpressions } from "../../lib/serverEmojis";
import { ensureServerExpressionBase } from "../../lib/serverExpressionBase";
import { SpoilerSpan } from "./spoiler/Spoiler.jsx";
import { isDescallInviteUrl, parseDescallInviteUrl, isVanityServerInvite, vanitySlugFromInviteCode } from "../../lib/inviteLinks";

const URL_RE =
  /((?:https?:\/\/|(?:www\.)?descall\.(?:com|vercel\.app)\/|des-call\.onrender\.com\/)[^\s<]+[^\s<.,;:!?'")\]])/g;
const MENTION_RE = /@([a-zA-Z0-9_]{2,32})/g;

function inviteLinkLabel(href) {
  const parsed = parseDescallInviteUrl(href);
  if (!parsed) return href;
  if (parsed.kind === "server") {
    if (isVanityServerInvite(parsed)) {
      return `descall.com/s/${vanitySlugFromInviteCode(parsed.code)}`;
    }
    return `descall.com/servers/join/${parsed.code}`;
  }
  if (parsed.kind === "group") return `descall.com/invite/${parsed.code}`;
  if (parsed.kind === "friend") return `descall.com/register?ref=${parsed.username || parsed.code}`;
  return href;
}

/** Wrap case-insensitive matches of `needle` inside plain text with <mark>. */
function highlightPlain(value, needle, keyPrefix) {
  if (!needle) return value;
  const segments = splitHighlightRanges(value, needle);
  if (segments.length <= 1 && !segments[0]?.isMatch) return value;
  return segments.map((segment, idx) =>
    segment.isMatch ? (
      <mark key={`${keyPrefix}-hl-${idx}`} className="msg-search-hit">{segment.text}</mark>
    ) : (
      <span key={`${keyPrefix}-hl-${idx}`}>{segment.text}</span>
    )
  );
}

/**
 * "@Rol adı" pill in the role's colour. Tap / click shows which role it is;
 * the server already decided who was notified.
 */
function RoleMentionPill({ id }) {
  const { t } = useLocale();
  useSyncExternalStore(subscribeRoles, rolesVersion, rolesVersion);
  const [open, setOpen] = useState(false);
  const role = getRole(id);
  const name = role?.name || t("msg5.roles.unknown");
  const hex = roleColorHex(role?.color);
  return (
    <span className="msg-role-mention-wrap">
      <button
        type="button"
        className="msg-role-mention"
        style={hex ? { "--role-c": hex } : undefined}
        data-role-mention={id || ""}
        aria-expanded={open}
        aria-label={t("msg5.roles.aria", { name })}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        onBlur={() => setOpen(false)}
      >
        @{displayText(name)}
      </button>
      {open ? (
        <span className="msg-role-pop" role="tooltip">
          <i style={hex ? { background: hex } : undefined} aria-hidden="true" />
          {t("msg5.roles.popover", { name: displayText(name) })}
        </span>
      ) : null}
    </span>
  );
}

/**
 * "#kanal" pill (Discord style): click / Enter opens that channel. A channel this reader does
 * not know (deleted, or not visible to them) reads "#bilinmeyen-kanal", muted, not clickable.
 */
function ChannelMentionPill({ id }) {
  const { t } = useLocale();
  useSyncExternalStore(subscribeChannels, channelsVersion, channelsVersion);
  const ch = getMentionChannel(id);
  if (!ch) {
    return (
      <span className="msg-channel-mention is-unknown" data-channel-mention={id || ""}>
        #{t("msg5.channels.unknown")}
      </span>
    );
  }
  const voice = isVoiceChannelType(ch.type);
  const name = displayText(ch.name);
  return (
    <button
      type="button"
      className={`msg-channel-mention${voice ? " is-voice" : ""}`}
      data-channel-mention={ch.id}
      aria-label={t("msg5.channels.aria", { name })}
      onClick={(e) => {
        e.stopPropagation();
        openMentionedChannel(ch.id);
      }}
    >
      <span className="msg-channel-mention-ic" aria-hidden="true">{voice ? <VoiceGlyph /> : "#"}</span>
      {name}
    </button>
  );
}

/** Small speaker glyph for voice-room mentions (Phosphor SpeakerHigh, 256 grid). */
function VoiceGlyph() {
  return (
    <svg width="0.95em" height="0.95em" viewBox="0 0 256 256" fill="currentColor" style={{ verticalAlign: "-0.1em" }}>
      <path d="M155.51,24.81a8,8,0,0,0-8.42.88L77.25,80H32A16,16,0,0,0,16,96v64a16,16,0,0,0,16,16H77.25l69.84,54.31A8,8,0,0,0,160,224V32A8,8,0,0,0,155.51,24.81ZM144,207.64,84.91,161.69A7.94,7.94,0,0,0,80,160H32V96H80a7.94,7.94,0,0,0,4.91-1.69L144,48.36ZM200,128a39.93,39.93,0,0,1-10,26.46,8,8,0,1,1-12-10.58,24,24,0,0,0,0-31.72,8,8,0,1,1,12-10.58A40,40,0,0,1,200,128Zm48,0a79.9,79.9,0,0,1-20.37,53.34,8,8,0,1,1-11.92-10.67,64,64,0,0,0,0-85.33,8,8,0,1,1,11.92-10.67A79.83,79.83,0,0,1,248,128Z" />
    </svg>
  );
}

/** One server emoji image; a remote one that fails to load (deleted) reads `:name:`. */
function ServerEmojiImg({ emoji, jumbo }) {
  // The URL that failed, not a flag: a deleted emoji read through the remote route fails, and
  // once it is restored the same element gets its own image back.
  const [failedUrl, setFailedUrl] = useState(null);
  if (failedUrl === emoji.url) return <span>{`:${emoji.name}:`}</span>;
  return (
    <img
      className={jumbo ? "msg-server-emoji is-jumbo" : "msg-server-emoji"}
      src={emoji.url}
      alt={`:${emoji.name}:`}
      title={`:${emoji.name}:`}
      data-emoji-id={emoji.id}
      data-remote={emoji.remote ? "1" : undefined}
      draggable={false}
      loading="lazy"
      decoding="async"
      onError={() => setFailedUrl(emoji.url)}
    />
  );
}

/**
 * Plain text with server custom emoji (`<:name:id>`) drawn inline: this server's from the
 * registry, others (kept by the server only for Descall+ senders, also in DMs and groups) from
 * the public image route. An unknown / deleted emoji reads `:name:`.
 */
function ServerEmojiText({ value, highlight, keyPrefix, serverId, whole = false }) {
  useSyncExternalStore(subscribeServerExpressions, serverExpressionsVersion, serverExpressionsVersion);
  ensureServerExpressionBase();
  const parts = splitServerEmoji(value, serverId, resolveEmojiAnywhere);
  // A message that is only server emoji (up to 6, spaces allowed) draws them larger.
  const emojiCount = parts.filter((p) => p.emoji).length;
  const jumbo = whole && emojiCount > 0 && emojiCount <= 6 && parts.every((p) => p.emoji || !p.text.trim());
  return parts.map((part, i) => (part.emoji ? (
    <ServerEmojiImg key={`${keyPrefix}-se${i}-${part.emoji.id}`} emoji={part.emoji} jumbo={jumbo} />
  ) : (
    <span key={`${keyPrefix}-st${i}`}>{withLogoEmoji(part.text, highlight, `${keyPrefix}-st${i}`)}</span>
  )));
}


function renderTokens(tokens, keyPrefix, highlight, emojiServerId = null, counter = { n: 0 }) {
  return tokens.map((token, i) => {
    const key = `${keyPrefix}-${i}`;
    if (token.type === "spoiler") {
      // Index in message order: the reveal key (lib/spoiler.js) of this part.
      const index = counter.n;
      counter.n += 1;
      return (
        <SpoilerSpan key={key} index={index}>
          {renderTokens(token.children, key, highlight, emojiServerId, counter)}
        </SpoilerSpan>
      );
    }
    if (token.type === "italic") {
      return <em key={key} className="msg-italic">{renderTokens(token.children, key, highlight, emojiServerId, counter)}</em>;
    }
    if (token.type === "strike") {
      return <s key={key} className="msg-strike">{renderTokens(token.children, key, highlight, emojiServerId, counter)}</s>;
    }
    if (token.type === "role") {
      return <RoleMentionPill key={key} id={token.id} />;
    }
    if (token.type === "channel") {
      return <ChannelMentionPill key={key} id={token.id} />;
    }
    if (token.type === "bold") {
      return (
        <strong key={key} className="msg-bold">
          {renderTokens(token.children, key, highlight, emojiServerId, counter)}
        </strong>
      );
    }
    if (token.type === "code") {
      return (
        <code key={key} className="msg-inline-code">
          {displayText(token.value)}
        </code>
      );
    }
    if (token.type === "mention") {
      return (
        <span
          key={key}
          className="msg-mention"
          data-mention={String(token.value).replace(/^@/, "")}
          role="button"
          tabIndex={0}
        >
          {displayText(token.value)}
        </span>
      );
    }
    if (token.type === "url") {
      const href = /^https?:\/\//i.test(token.value) ? token.value : `https://${token.value.replace(/^\/\//, "")}`;
      const isInvite = isDescallInviteUrl(token.value);
      return (
        <a
          key={key}
          className={isInvite ? "msg-link msg-link-invite" : "msg-link"}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {isInvite ? inviteLinkLabel(token.value) : displayText(token.value)}
        </a>
      );
    }
    const plain = displayText(token.value);
    if (typeof plain === "string" && plain.includes("<")) {
      return <span key={key}><ServerEmojiText value={plain} highlight={highlight} keyPrefix={key} serverId={emojiServerId} whole={tokens.length === 1} /></span>;
    }
    return <span key={key}>{withLogoEmoji(plain, highlight, key)}</span>;
  });
}

/** Plain text with Descall logo emoji (":descall:", ":ds-love:"...) drawn inline (messaging phase 4). */
function withLogoEmoji(value, highlight, keyPrefix) {
  const parts = splitLogoEmoji(value);
  if (parts.length === 1 && parts[0].text !== undefined) return highlightPlain(value, highlight, keyPrefix);
  return parts.map((part, i) => (part.emoji ? (
    <img
      key={`${keyPrefix}-e${i}`}
      className="msg-logo-emoji"
      src={part.emoji.src}
      alt={part.emoji.token}
      title={part.emoji.token}
      draggable={false}
    />
  ) : (
    <span key={`${keyPrefix}-t${i}`}>{highlightPlain(part.text, highlight, `${keyPrefix}-t${i}`)}</span>
  )));
}

function renderInline(text, keyPrefix = "t", highlight = "", emojiServerId = null, counter = { n: 0 }) {
  if (!text) return null;
  return renderTokens(tokenizeInline(text), keyPrefix, highlight, emojiServerId, counter);
}

/**
 * `**bold**`, `inline code`, ```code blocks```, @mentions, links, `\*` escapes
 * (lib/messageMarkdown.js). Newlines are kept (`.message-text` is pre-wrap).
 */
export default function MessageContent({ text, highlight = "", trailing = null, emojiServerId = null }) {
  // Native iOS app: bad words are masked with *** (display only). Masking runs
  // per token after parsing, so a "***" mask can never open or close **bold**.
  if (!text || !displayText(text)) return null;
  const blocks = splitBlocks(text);
  const counter = { n: 0 };
  // `trailing` (the "(edited)" mark) flows on the last line of text, not on a
  // line of its own; after a code block it starts the next line.
  return (
    <div className="message-text">
      {blocks.map((block, idx) => {
        if (block.type === "codeblock") {
          return (
            <pre key={`code-${idx}`} className="msg-code-block">
              <code className="msg-code-text">{displayText(block.value)}</code>
            </pre>
          );
        }
        return (
          <span key={`p-${idx}`} className="msg-text-chunk">
            {renderInline(block.value, `i${idx}`, highlight, emojiServerId, counter)}
          </span>
        );
      })}
      {trailing}
    </div>
  );
}

// silence unused lint for exported helpers used by tests / future
export { URL_RE, MENTION_RE };
