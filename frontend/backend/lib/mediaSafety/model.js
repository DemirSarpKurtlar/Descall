"use strict";

/**
 * Medya güvenliği (Dec 2026): pure rules for lib/mediaSafety. No I/O, no clock reads that
 * are not passed in, so model.selftest.cjs drives every decision.
 *
 *  - CATEGORIES: what the classifier may answer. normalizeVerdict() turns whatever came back
 *    into [{ category, confidence 0..1 }] (unknown names dropped, numbers clamped).
 *  - decide(): the one decision table.
 *      sexual_minors  >= MINORS_BLOCK   block + quarantine the bytes + urgent account review
 *                                       + critical owner alert
 *                     >= MINORS_QUEUE   allow, moderation queue (urgent)
 *      sexual_explicit / gore  >= HIGH  block
 *                              >= MEDIUM allow, moderation queue
 *      self_harm / hate_symbol >= MEDIUM allow, moderation queue
 *      none / below the lines           allow
 *  - Upload purposes, media kinds, the video frame plan, the LRU verdict cache and the
 *    bounded re-scan queue (retry backoff) live here too.
 */

const crypto = require("crypto");

const CATEGORIES = Object.freeze(["sexual_minors", "sexual_explicit", "gore", "self_harm", "hate_symbol", "none"]);
const HARM_CATEGORIES = Object.freeze(CATEGORIES.filter((c) => c !== "none"));

/** Thresholds (confidence 0..1). */
const MINORS_BLOCK = 0.3;
const MINORS_QUEUE = 0.1;
const HIGH = 0.8;
const MEDIUM = 0.5;

/** Every upload path that runs through the scan (purpose column of media_scans). */
const PURPOSES = Object.freeze([
  "message", // DM / group / server channel attachment, scheduled attachment (purpose=message)
  "public", // /api/media/upload without purpose: group photo, server icon / banner
  "feedback", // /api/media/upload purpose=feedback: feedback screenshots
  "avatar",
  "banner",
  "server_emoji",
  "server_sticker",
  "support",
  "story", // in-app stories (routes/stories.js): the re-encoded WebP / MP4 before it is stored
]);

/** Admin queue decisions. */
const DECISIONS = Object.freeze({ approve: "approved", remove: "removed", sanctioned: "sanctioned" });

function cleanPurpose(p) {
  return PURPOSES.includes(p) ? p : "public";
}

/** image | animated | video | null (not scanned: audio, documents). */
function kindOf(mime, { animated = false } = {}) {
  const m = String(mime || "").toLowerCase();
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("image/")) return animated || m === "image/gif" ? "animated" : "image";
  return null;
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function clamp01(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/**
 * Classifier output -> [{ category, confidence }], strongest per category, sorted by
 * confidence. Accepts { categories: [...] } or the array itself.
 */
function normalizeVerdict(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.categories) ? raw.categories : [];
  const best = new Map();
  for (const item of list) {
    const category = String(item?.category || "").trim().toLowerCase();
    if (!CATEGORIES.includes(category)) continue;
    const confidence = clamp01(item?.confidence);
    if (!best.has(category) || best.get(category) < confidence) best.set(category, confidence);
  }
  const out = [...best.entries()].map(([category, confidence]) => ({ category, confidence: Math.round(confidence * 1000) / 1000 }));
  out.sort((a, b) => b.confidence - a.confidence || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  return out;
}

function confidenceOf(categories, name) {
  return (categories || []).find((c) => c.category === name)?.confidence || 0;
}

/**
 * The decision table.
 * @returns {{ action: "allow"|"queue"|"block", quarantine: boolean, urgent: boolean,
 *             critical: boolean, top: string, confidence: number, reasons: string[] }}
 */
function decide(categories) {
  const cats = normalizeVerdict(categories);
  const minors = confidenceOf(cats, "sexual_minors");
  const explicit = confidenceOf(cats, "sexual_explicit");
  const gore = confidenceOf(cats, "gore");
  const selfHarm = confidenceOf(cats, "self_harm");
  const hate = confidenceOf(cats, "hate_symbol");
  const reasons = [];
  let action = "allow";
  let quarantine = false;
  let urgent = false;
  let critical = false;
  const raise = (to) => {
    const rank = { allow: 0, queue: 1, block: 2 };
    if (rank[to] > rank[action]) action = to;
  };
  if (minors >= MINORS_BLOCK) {
    raise("block");
    quarantine = true;
    urgent = true;
    critical = true;
    reasons.push("sexual_minors");
  } else if (minors >= MINORS_QUEUE) {
    raise("queue");
    urgent = true;
    reasons.push("sexual_minors");
  }
  for (const [name, c] of [["sexual_explicit", explicit], ["gore", gore]]) {
    if (c >= HIGH) {
      raise("block");
      reasons.push(name);
    } else if (c >= MEDIUM) {
      raise("queue");
      reasons.push(name);
    }
  }
  for (const [name, c] of [["self_harm", selfHarm], ["hate_symbol", hate]]) {
    if (c >= MEDIUM) {
      raise("queue");
      reasons.push(name);
    }
  }
  const harmful = cats.filter((c) => c.category !== "none");
  const top = reasons[0] || harmful[0]?.category || "none";
  return { action, quarantine, urgent, critical, top, confidence: confidenceOf(cats, top), reasons };
}

/** Status shown to the uploader: only "blocked" ever reaches them. */
function isBlocked(decision) {
  return decision?.action === "block";
}

/**
 * Seconds to grab from a video for the classifier: 4 points spread over the clip (10 %,
 * 35 %, 60 %, 85 %). Without a known duration: 0, 1, 3, 6 s (missing ones are skipped).
 */
function videoFramePlan(durationS, count = 4) {
  const d = Number(durationS);
  if (!Number.isFinite(d) || d <= 0) return [0, 1, 3, 6].slice(0, count);
  if (d < 1) return [0];
  const marks = [0.1, 0.35, 0.6, 0.85].slice(0, count);
  const out = [];
  for (const m of marks) {
    const s = Math.round(d * m * 100) / 100;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** "Duration: 00:01:02.50" in ffmpeg's banner -> 62.5 (null when absent / N/A). */
function parseFfmpegDuration(text) {
  const m = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(String(text || ""));
  if (!m) return null;
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number.isFinite(s) && s > 0 ? s : null;
}

/** Frames of an animated image: first + middle page. */
function animatedFramePlan(pages) {
  const n = Math.floor(Number(pages) || 1);
  if (n <= 1) return [0];
  return [0, Math.floor(n / 2)];
}

/* ------------------------------------------------------------------ */
/* verdict cache (sha256 -> decision)                                  */
/* ------------------------------------------------------------------ */

function createLru({ max = 5000, ttlMs = 24 * 60 * 60 * 1000, now = () => Date.now() } = {}) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return null;
      if (hit.until <= now()) {
        map.delete(key);
        return null;
      }
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      map.set(key, { value, until: now() + ttlMs });
      while (map.size > max) map.delete(map.keys().next().value);
    },
    delete(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
  };
}

/* ------------------------------------------------------------------ */
/* re-scan queue (bounded, retry backoff)                              */
/* ------------------------------------------------------------------ */

/** Wait before attempt n (1-based) of an async re-scan. */
const RETRY_DELAYS_MS = Object.freeze([5_000, 30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000]);
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length;

function retryDelay(attempt) {
  const i = Math.max(0, Math.min(RETRY_DELAYS_MS.length - 1, Math.floor(attempt) - 1));
  return RETRY_DELAYS_MS[i];
}

/**
 * Bounded in-memory queue. Items are object locations (never bytes): { sha256, path, bucket,
 * ... }. One item per sha256 + path. When full, the oldest item is dropped (logged by caller).
 */
function createRescanQueue({ max = 500, now = () => Date.now() } = {}) {
  const items = [];
  const keyOf = (it) => `${it.sha256 || ""}|${it.bucket || ""}|${it.path || ""}`;
  return {
    add(item) {
      const key = keyOf(item);
      if (items.some((x) => keyOf(x) === key)) return { added: false, dropped: null };
      let dropped = null;
      if (items.length >= max) dropped = items.shift();
      items.push({ ...item, attempts: 0, dueAt: now() + retryDelay(1) });
      return { added: true, dropped };
    },
    /** Items due now, up to `limit`; they stay queued until done() / failed(). */
    due(limit = 2) {
      const t = now();
      return items.filter((x) => x.dueAt <= t && !x.running).slice(0, limit);
    },
    start(item) {
      item.running = true;
    },
    done(item) {
      const i = items.indexOf(item);
      if (i >= 0) items.splice(i, 1);
    },
    /** A failed attempt: retry later, or give up after MAX_ATTEMPTS (returns false). */
    failed(item) {
      item.running = false;
      item.attempts += 1;
      if (item.attempts >= MAX_ATTEMPTS) {
        this.done(item);
        return false;
      }
      item.dueAt = now() + retryDelay(item.attempts + 1);
      return true;
    },
    /** Put an item back without counting an attempt (classifier not available yet). */
    later(item, ms) {
      item.running = false;
      item.dueAt = now() + ms;
    },
    get size() {
      return items.length;
    },
    list() {
      return items.slice();
    },
    clear() {
      items.length = 0;
    },
  };
}

/** Quarantine location of a stored object: always in the private bucket. */
function quarantinePath(path, mime) {
  const name = String(path || "").split("/").pop().replace(/[^A-Za-z0-9._-]/g, "") || `${Date.now()}.bin`;
  const folder = String(mime || "").startsWith("image/") ? "images" : "files";
  return `quarantine/${folder}/${name}`.slice(0, 240);
}

module.exports = {
  CATEGORIES,
  HARM_CATEGORIES,
  MINORS_BLOCK,
  MINORS_QUEUE,
  HIGH,
  MEDIUM,
  PURPOSES,
  DECISIONS,
  RETRY_DELAYS_MS,
  MAX_ATTEMPTS,
  cleanPurpose,
  kindOf,
  sha256,
  normalizeVerdict,
  decide,
  isBlocked,
  videoFramePlan,
  parseFfmpegDuration,
  animatedFramePlan,
  createLru,
  retryDelay,
  createRescanQueue,
  quarantinePath,
};
