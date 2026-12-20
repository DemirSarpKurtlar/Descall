/**
 * Turn an unhandled rejection's `reason` into something worth reading in Error logs.
 *
 * Production (Dec 2026): "[object Event]" from the iPhone app, three people, on server pages.
 * A promise rejected with a DOM Event (an <img> / <audio> / FileReader / socket `error`
 * event handed straight to `reject`) went through `new Error(String(reason))`, which keeps
 * neither the event type nor what fired it. Here an Event becomes
 * "Unhandled rejection: error event on <img src=data:image/jpeg>" (URL without query or
 * hash, data: / blob: reduced to their kind), any other non-Error gets its type, and image
 * load failures are skipped: a picture that does not load says nothing about our code (the
 * caller shows its own fallback), and its URL can carry a signed token.
 *
 * Pure (no DOM globals needed), see rejectionReason.selftest.mjs.
 */

function isEventLike(v) {
  if (!v || typeof v !== "object") return false;
  if (typeof Event !== "undefined" && v instanceof Event) return true;
  return typeof v.type === "string" && "target" in v && typeof v.preventDefault === "function";
}

/** URL for a report: origin + path only; data: and blob: by kind. */
export function safeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^data:/i.test(s)) return `data:${(s.slice(5).match(/^[\w.+-]+\/[\w.+-]+/) || [""])[0]}`;
  if (/^blob:/i.test(s)) return "blob:";
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 160);
  } catch {
    return s.split(/[?#]/)[0].slice(0, 160);
  }
}

function describeTarget(target) {
  if (!target || typeof target !== "object") return "";
  const tag = typeof target.tagName === "string" ? target.tagName.toLowerCase() : "";
  const src = target.currentSrc || target.src || target.href || target.url || "";
  if (tag) return `<${tag}${src ? ` src=${safeUrl(src)}` : ""}>`;
  const kind = target.constructor && target.constructor.name && target.constructor.name !== "Object" ? target.constructor.name : "";
  if (kind) return src ? `${kind} ${safeUrl(src)}` : kind;
  return src ? safeUrl(src) : "";
}

const IMAGE_TAGS = new Set(["img", "image", "picture"]);

/**
 * @returns {{ error: Error, skip: boolean }} the error to report, and whether to drop it.
 */
export function rejectionError(reason) {
  if (reason instanceof Error) return { error: reason, skip: false };
  if (isEventLike(reason)) {
    const target = reason.target || reason.currentTarget || null;
    const tag = target && typeof target.tagName === "string" ? target.tagName.toLowerCase() : "";
    const where = describeTarget(target);
    const error = new Error(`Unhandled rejection: ${reason.type || "unknown"} event${where ? ` on ${where}` : ""}`);
    error.name = "UnhandledEventRejection";
    const skip = IMAGE_TAGS.has(tag) || (typeof Image !== "undefined" && target instanceof Image);
    return { error, skip };
  }
  if (reason && typeof reason === "object") {
    if (typeof reason.message === "string" && reason.message) {
      const error = new Error(reason.message);
      if (typeof reason.name === "string" && reason.name) error.name = reason.name;
      if (typeof reason.stack === "string") error.stack = reason.stack;
      return { error, skip: false };
    }
    const kind = (reason.constructor && reason.constructor.name) || "Object";
    const keys = Object.keys(reason).slice(0, 6).join(",");
    return { error: new Error(`Unhandled rejection with a ${kind}${keys ? ` {${keys}}` : ""}`), skip: false };
  }
  return { error: new Error(String(reason)), skip: false };
}
