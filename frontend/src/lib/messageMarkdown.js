/**
 * Inline message markdown, shared by chat bubbles on every platform (web,
 * Electron, iOS, Android) and by the iOS long-press lifted copy (which is a
 * clone of the rendered bubble).
 *
 * Same rule the web already used for Descall Apps embeds
 * (SlashCommandEmbed `renderInlineMarkdown`): `**text**` is bold, `` `x` `` is
 * inline code. On top of that: @mentions and links (as before), and
 * backslash escapes `\* \_ \` \~ \\` render the literal character (the server
 * escapes poll questions/options this way, slashCommands.js `escapeMd`).
 * Newlines are kept: the bubble's `.message-text` is `white-space: pre-wrap`.
 *
 * Pure: returns tokens; MessageContent maps them to elements.
 *   { type: "text", value }
 *   { type: "code", value }
 *   { type: "mention", value }          value includes the leading "@"
 *   { type: "url", value }
 *   { type: "bold", children: Token[] } inner text is tokenized again
 *   { type: "role", id, value }         `<@&roleId>` role mention (messaging phase 5)
 *   { type: "channel", id, value }      `<#channelId>` channel mention (lib/channelMentions.js)
 *   { type: "italic", children }        `*text*` (single stars, format bar)
 *   { type: "strike", children }        `~~text~~`
 *   { type: "spoiler", children }       `||hidden||` (spoiler draft A, lib/spoiler.js); `\|` is a literal
 *                                       pipe, no spoiler inside code, never nested
 */

import { ROLE_TOKEN_SRC, roleIdOfToken, roleTokensToText } from "./roleMentions.js";
import { CHANNEL_TOKEN_SRC, channelIdOfToken, channelTokensToText } from "./channelMentions.js";

const ESCAPABLE = "\\*_`~|";
// Private-use placeholders so an escaped char can never open/close a token.
const SENTINEL_BASE = 0xe000;
const SENTINEL_RE = /[\ue000-\ue005]/g;

function protectEscapes(text) {
  return text.replace(/\\([\\*_`~|])/g, (_, ch) => String.fromCharCode(SENTINEL_BASE + ESCAPABLE.indexOf(ch)));
}

export function restoreEscapes(text) {
  return String(text).replace(SENTINEL_RE, (ch) => ESCAPABLE[ch.charCodeAt(0) - SENTINEL_BASE]);
}

const LINK_SRC =
  "(?:https?:\\/\\/|(?:www\\.)?descall\\.(?:com|vercel\\.app)\\/|des-call\\.onrender\\.com\\/)[^\\s<|]+[^\\s<|.,;:!?'\")\\]]";

// Order matters at the same index: code, bold, mention, link, role mention, channel mention.
// Spoilers start with "|", which nothing else starts with (links stop at "|").
const INLINE_RE = new RegExp(`(\`[^\`]+\`)|(\\*\\*[^*]+\\*\\*)|(@[a-zA-Z0-9_]{2,32})|(${LINK_SRC})|(${ROLE_TOKEN_SRC})|(${CHANNEL_TOKEN_SRC})|(\\|\\|([\\s\\S]+?)\\|\\|)|(\\*([^*\\s](?:[^*\\n]*[^*\\s])?)\\*)|(~~([^~\\n]+?)~~)`, "g");

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** `*x*` is italic only when neither star touches a letter or digit outside it. */
export function italicEdges(text, start, end) {
  const before = start > 0 ? text[start - 1] : "";
  const after = end < text.length ? text[end] : "";
  return !(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after));
}

function tokenizeProtected(text, depth, inSpoiler = false) {
  const out = [];
  if (!text) return out;
  const re = new RegExp(INLINE_RE.source, "g");
  let last = 0;
  let m;
  const pushText = (value) => {
    if (!value) return;
    const prev = out[out.length - 1];
    if (prev && prev.type === "text") prev.value += value;
    else out.push({ type: "text", value });
  };
  while ((m = re.exec(text)) !== null) {
    const token = m[0];
    if (m[2] && depth > 0) {
      // No nested bold: treat inner ** literally.
      pushText(text.slice(last, m.index + 2));
      last = m.index + 2;
      re.lastIndex = last;
      continue;
    }
    if (m[7] && (inSpoiler || !m[8].replace(SENTINEL_RE, "x").trim())) {
      // "||  ||" is plain text (the composer's empty pair before anything is typed).
      pushText(text.slice(last, m.index + 2));
      last = m.index + 2;
      re.lastIndex = last;
      continue;
    }
    if (m[9] && !italicEdges(text, m.index, m.index + token.length)) {
      // "2*3*4": stars inside a word are not italics.
      pushText(text.slice(last, m.index + 1));
      last = m.index + 1;
      re.lastIndex = last;
      continue;
    }
    if (m.index > last) pushText(text.slice(last, m.index));
    if (m[7]) out.push({ type: "spoiler", children: tokenizeProtected(m[8], depth, true) });
    else if (m[9]) out.push({ type: "italic", children: tokenizeProtected(m[10], depth + 1, inSpoiler) });
    else if (m[11]) out.push({ type: "strike", children: tokenizeProtected(m[12], depth + 1, inSpoiler) });
    else if (m[1]) out.push({ type: "code", value: token.slice(1, -1) });
    else if (m[2]) out.push({ type: "bold", children: tokenizeProtected(token.slice(2, -2), depth + 1, inSpoiler) });
    else if (m[3]) out.push({ type: "mention", value: token });
    else if (m[5]) out.push({ type: "role", id: roleIdOfToken(token), value: token });
    else if (m[6]) out.push({ type: "channel", id: channelIdOfToken(token), value: token });
    else out.push({ type: "url", value: token });
    last = m.index + token.length;
  }
  if (last < text.length) pushText(text.slice(last));
  return out;
}

function restoreTokens(tokens) {
  for (const t of tokens) {
    if (t.children) restoreTokens(t.children);
    else t.value = restoreEscapes(t.value);
  }
  return tokens;
}

/** Inline tokens for one non-code-block chunk of message text. */
export function tokenizeInline(text) {
  const raw = String(text ?? "");
  if (!raw) return [];
  return restoreTokens(tokenizeProtected(protectEscapes(raw), 0));
}

/**
 * Split message text into fenced ``` code blocks and inline chunks.
 * Escapes are not applied inside code blocks.
 */
export function splitBlocks(text) {
  const raw = String(text ?? "");
  if (!raw) return [];
  return raw
    .split(/(```[\s\S]*?```)/g)
    .filter((b) => b !== "")
    .map((block) =>
      block.length >= 6 && block.startsWith("```") && block.endsWith("```")
        ? { type: "codeblock", value: block.slice(3, -3).replace(/^\n/, "").replace(/\n$/, "") }
        : { type: "inline", value: block }
    );
}

/**
 * Plain text with markdown markers removed (bold markers and escapes).
 * Spoiler parts never leak into a preview: by default each one reads `mask` ("[spoiler]");
 * `{ spoiler: "keep" }` keeps them as `||words||` (copy), `{ spoiler: "marks" }` wraps the
 * hidden words in U+E012 / U+E013 for renderers that draw them frosted (search results).
 */
export const SPOILER_MARK_OPEN = "\uE012";
export const SPOILER_MARK_CLOSE = "\uE013";

export function plainText(text, { spoiler = "mask", mask = "[spoiler]" } = {}) {
  const flat = (tokens) => tokens.map((t) => {
    if (t.type === "spoiler") {
      if (spoiler === "keep") return `||${flat(t.children)}||`;
      if (spoiler === "marks") return `${SPOILER_MARK_OPEN}${flat(t.children)}${SPOILER_MARK_CLOSE}`;
      return mask;
    }
    return t.children ? flat(t.children) : t.type === "role" ? roleTokensToText(t.value) : t.type === "channel" ? channelTokensToText(t.value) : t.value;
  }).join("");
  return splitBlocks(text)
    .map((b) => (b.type === "codeblock" ? b.value : flat(tokenizeInline(b.value))))
    .join("");
}
