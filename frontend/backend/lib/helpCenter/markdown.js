"use strict";

/**
 * Yardım merkezi article bodies: a small, safe markdown subset parsed into a JSON
 * block tree. Raw HTML is never passed through: every character of the source ends
 * up as text (React renders the tree; `toHtml` escapes everything for the server
 * rendered copy crawlers read). Links only to https://, a site path ("/tr/...") or
 * mailto:; images only from https://. Anything else stays plain text.
 *
 * Syntax (one construct per line):
 *   ## Heading / ### Smaller heading
 *   - bullet
 *   1. Step title            (numbered steps; indented lines below are the step text)
 *      Step text
 *   > Tip text               (callout "info")
 *   > [!warn] Warning text   (callout "warn"; [!info] also accepted)
 *   ![Caption](https://...)  (screenshot)
 *   Inline: **bold**, `code`, [text](https://...)
 * A blank line ends a paragraph / list.
 */

const { slugify } = require("./text");

const MAX_SOURCE = 20000;
const MAX_BLOCKS = 300;

function safeHref(href) {
  const h = String(href || "").trim();
  if (/^https:\/\/[^\s"'<>`]+$/i.test(h)) return h;
  if (/^\/(?!\/)[^\s"'<>`]*$/.test(h)) return h;
  if (/^mailto:[^\s"'<>`@]+@[^\s"'<>`]+$/i.test(h)) return h;
  return null;
}

function safeImage(src) {
  const s = String(src || "").trim();
  return /^https:\/\/[^\s"'<>`()]+$/i.test(s) ? s : null;
}

/** Inline nodes: { t: "text" | "b" | "code" | "a", v, href? }. */
function inline(text) {
  const src = String(text || "");
  const out = [];
  const push = (t, v, extra) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (t === "text" && last && last.t === "text") last.v += v;
    else out.push({ t, v, ...extra });
  };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m = /^\*\*([^*\n]+?)\*\*/.exec(rest);
    if (m) { push("b", m[1]); i += m[0].length; continue; }
    m = /^`([^`\n]+?)`/.exec(rest);
    if (m) { push("code", m[1]); i += m[0].length; continue; }
    m = /^\[([^\]\n]+?)\]\(([^)\s]+)\)/.exec(rest);
    if (m) {
      const href = safeHref(m[2]);
      if (href) push("a", m[1], { href });
      else push("text", m[1]);
      i += m[0].length;
      continue;
    }
    push("text", src[i]);
    i += 1;
  }
  return out;
}

function plainOf(nodes) {
  return (nodes || []).map((n) => n.v).join("");
}

/**
 * Parse a body. Returns { blocks, headings: [{ id, text, level }], plain }.
 * Unknown or unsafe constructs become text, never markup.
 */
function parse(source) {
  const src = String(source || "").replace(/\r\n?/g, "\n").slice(0, MAX_SOURCE);
  const lines = src.split("\n");
  const blocks = [];
  const headings = [];
  const usedIds = new Set();
  let para = null;
  let list = null;

  const close = () => {
    if (para) { blocks.push({ t: "p", c: inline(para.join(" ")) }); para = null; }
    list = null;
    const last = blocks[blocks.length - 1];
    if (last && last.t === "note") last.open = false;
  };
  const headingId = (text) => {
    const base = slugify(text) || "bolum";
    let id = base;
    for (let n = 2; usedIds.has(id); n += 1) id = `${base}-${n}`;
    usedIds.add(id);
    return id;
  };

  for (let idx = 0; idx < lines.length && blocks.length < MAX_BLOCKS; idx += 1) {
    const raw = lines[idx];
    const line = raw.trim();
    if (!line) { close(); continue; }

    let m = /^(#{2,3})\s+(.+)$/.exec(line);
    if (m) {
      close();
      const text = m[2].trim();
      const id = headingId(text);
      const level = m[1].length;
      blocks.push({ t: level === 2 ? "h2" : "h3", id, c: inline(text) });
      headings.push({ id, text: plainOf(inline(text)), level });
      continue;
    }

    m = /^!\[([^\]\n]*)\]\(([^)\s]+)\)$/.exec(line);
    if (m) {
      close();
      const srcUrl = safeImage(m[2]);
      if (srcUrl) blocks.push({ t: "img", src: srcUrl, alt: m[1].trim().slice(0, 200) });
      else if (m[1].trim()) blocks.push({ t: "p", c: inline(m[1].trim()) });
      continue;
    }

    m = /^>\s?(.*)$/.exec(line);
    if (m) {
      const body = m[1];
      const tag = /^\[!(info|warn|tip|note|warning)\]\s*/i.exec(body);
      const kind = tag && /^warn/i.test(tag[1]) ? "warn" : "info";
      const text = tag ? body.slice(tag[0].length) : body;
      const prev = blocks[blocks.length - 1];
      if (!para && !list && prev && prev.t === "note" && !tag && prev.open) {
        prev.raw = `${prev.raw} ${text}`;
        prev.c = inline(prev.raw);
      } else {
        close();
        blocks.push({ t: "note", kind, c: inline(text), raw: text, open: true });
      }
      continue;
    }

    m = /^(\d{1,2})[.)]\s+(.+)$/.exec(line);
    if (m) {
      if (para) { blocks.push({ t: "p", c: inline(para.join(" ")) }); para = null; }
      if (!list || list.t !== "steps") {
        list = { t: "steps", items: [] };
        blocks.push(list);
      }
      list.items.push({ title: inline(m[2].trim()), text: [] , rawText: [] });
      continue;
    }

    m = /^[-*]\s+(.+)$/.exec(line);
    if (m) {
      if (para) { blocks.push({ t: "p", c: inline(para.join(" ")) }); para = null; }
      if (!list || list.t !== "ul") {
        list = { t: "ul", items: [] };
        blocks.push(list);
      }
      list.items.push(inline(m[1].trim()));
      continue;
    }

    // Indented continuation of a step: the step's explanation.
    if (list && list.t === "steps" && /^\s{2,}\S/.test(raw)) {
      const item = list.items[list.items.length - 1];
      item.rawText.push(line);
      item.text = inline(item.rawText.join(" "));
      continue;
    }

    if (list) list = null;
    para = para || [];
    para.push(line);
  }
  close();

  for (const b of blocks) {
    if (b.t === "note") { delete b.raw; delete b.open; }
    if (b.t === "steps") for (const it of b.items) delete it.rawText;
  }
  return { blocks, headings, plain: plainText(blocks) };
}

/** All text of a block tree, one block per line (search index, summaries). */
function plainText(blocks) {
  const out = [];
  for (const b of blocks || []) {
    if (b.t === "ul") out.push(b.items.map(plainOf).join("\n"));
    else if (b.t === "steps") out.push(b.items.map((it) => `${plainOf(it.title)} ${plainOf(it.text)}`.trim()).join("\n"));
    else if (b.t === "img") out.push(b.alt || "");
    else out.push(plainOf(b.c));
  }
  return out.filter(Boolean).join("\n");
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
}

function inlineHtml(nodes) {
  return (nodes || []).map((n) => {
    if (n.t === "b") return `<strong>${esc(n.v)}</strong>`;
    if (n.t === "code") return `<code>${esc(n.v)}</code>`;
    if (n.t === "a") {
      const href = safeHref(n.href);
      if (!href) return esc(n.v);
      const ext = /^https:/i.test(href);
      return `<a href="${esc(href)}"${ext ? ' rel="noopener noreferrer"' : ""}>${esc(n.v)}</a>`;
    }
    return esc(n.v);
  }).join("");
}

/** Escaped HTML for the server-rendered article (crawlers); every text node is escaped. */
function toHtml(blocks) {
  return (blocks || []).map((b) => {
    if (b.t === "h2" || b.t === "h3") return `<${b.t} id="${esc(b.id)}">${inlineHtml(b.c)}</${b.t}>`;
    if (b.t === "p") return `<p>${inlineHtml(b.c)}</p>`;
    if (b.t === "ul") return `<ul>${b.items.map((it) => `<li>${inlineHtml(it)}</li>`).join("")}</ul>`;
    if (b.t === "steps") {
      return `<ol class="steps">${b.items.map((it, i) => `<li><span class="sn">${i + 1}</span><div><b>${inlineHtml(it.title)}</b>${it.text && it.text.length ? `<p>${inlineHtml(it.text)}</p>` : ""}</div></li>`).join("")}</ol>`;
    }
    if (b.t === "note") return `<div class="call ${b.kind === "warn" ? "warn" : "info"}"><p>${inlineHtml(b.c)}</p></div>`;
    if (b.t === "img") {
      const src = safeImage(b.src);
      return src ? `<figure class="shot"><img src="${esc(src)}" alt="${esc(b.alt)}" loading="lazy"><figcaption>${esc(b.alt)}</figcaption></figure>` : "";
    }
    return "";
  }).join("\n");
}

module.exports = { MAX_SOURCE, MAX_BLOCKS, parse, inline, plainText, toHtml, safeHref, safeImage, esc };
