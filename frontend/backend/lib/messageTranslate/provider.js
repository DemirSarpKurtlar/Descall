"use strict";

/**
 * Translation provider for chat messages: the Anthropic API (ANTHROPIC_API_KEY, the same
 * key the announcement translator uses), short timeout, no retries, structured output.
 * Only the protected message text and the target language go out: no names, ids,
 * conversation facts. The text is never logged.
 */

const model = require("./model");

const PROVIDER = "anthropic";
const MODEL = "claude-haiku-5-5";
const TIMEOUT_MS = 8000;

const S = { client: null, injected: false };

function available() {
  return S.injected ? Boolean(S.client) : Boolean(process.env.ANTHROPIC_API_KEY);
}

function client() {
  if (S.client || S.injected) return S.client;
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const Anthropic = require("@anthropic-ai/sdk").default;
  S.client = new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 0 });
  return S.client;
}

function fail(code, status = 502) {
  const e = new Error("The translation failed.");
  e.code = code;
  e.status = status;
  return e;
}

function parseJson(text) {
  const s = String(text || "");
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(s.slice(a, b + 1));
  } catch {
    return null;
  }
}

/**
 * @param {{ text: string, target: string }} input protected text (placeholders) + target locale
 * @returns {Promise<{ translation: string, source: string|null }>}
 */
async function translateText({ text, target }) {
  const c = client();
  if (!c) throw fail("TRANSLATE_UNAVAILABLE", 503);
  const msg = await c.messages.create({
    model: MODEL,
    max_tokens: 4096,
    system: model.systemPrompt(target),
    messages: [{ role: "user", content: JSON.stringify({ target_language: model.LANG_NAMES[target] || target, message: text }) }],
    output_config: { format: { type: "json_schema", schema: model.OUTPUT_SCHEMA } },
  });
  if (msg?.stop_reason === "refusal") throw fail("TRANSLATE_FAILED");
  if (msg?.stop_reason === "max_tokens") throw fail("TRANSLATE_FAILED");
  const out = (msg?.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const parsed = parseJson(out);
  if (!parsed || typeof parsed.translation !== "string") throw fail("TRANSLATE_FAILED");
  return { translation: parsed.translation, source: model.baseLang(parsed.source_language) };
}

function __setClientForTests(c) {
  S.client = c || null;
  S.injected = c !== undefined;
}

module.exports = { translateText, available, PROVIDER, MODEL, TIMEOUT_MS, __setClientForTests };
