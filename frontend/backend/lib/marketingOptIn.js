"use strict";

/**
 * Product-update opt-in. Double opt-in, no IP, unsubscribe link in every mail.
 * A missing marketing_subscribers table is tolerated so the public form still
 * answers { ok: true } until the additive migration is applied.
 */

const crypto = require("crypto");
const supabase = require("../db/supabase");
const { sendEmail, escapeHtml } = require("./mailer");
const { bt, pickLang } = require("./i18n");

const { isEmailAddress } = require("./waitlistGuard");
/** An unconfirmed address gets a new confirmation mail at most once a day. */
const RESEND_AFTER_MS = 24 * 60 * 60 * 1000;

function publicOrigin(env = process.env) {
  return String(env.PUBLIC_APP_URL || "https://descall.com").replace(/\/$/, "");
}

function createOptInTokens() {
  return {
    confirmToken: crypto.randomBytes(32).toString("hex"),
    unsubscribeToken: crypto.randomBytes(32).toString("hex"),
  };
}

function confirmUrl(token, env = process.env) {
  return `${publicOrigin(env)}/api/marketing/confirm?token=${encodeURIComponent(token)}`;
}

function unsubscribeUrl(token, env = process.env) {
  return `${publicOrigin(env)}/api/marketing/unsubscribe?token=${encodeURIComponent(token)}`;
}

function marketingFooterText(link, locale = "en") {
  return `\n\n${bt(langOf(locale), "marketing.unsubscribeAnyTime")} ${link}\n`;
}

function marketingFooterHtml(link, locale = "en") {
  const href = escapeHtml(link);
  return `<p style="margin-top:24px;font-size:12px;color:#666">${escapeHtml(bt(langOf(locale), "marketing.unsubscribeAnyTime"))} <a href="${href}">${href}</a></p>`;
}

function isMissingTable(error) {
  const msg = String(error?.message || error?.details || error?.hint || error || "").toLowerCase();
  const code = String(error?.code || "");
  return code === "42P01" || code === "PGRST205" || msg.includes("marketing_subscribers") || msg.includes("does not exist") || msg.includes("schema cache");
}

/** Language of the opt-in mail and pages: a live locale with a catalog, else English. */
function langOf(locale) {
  return pickLang([locale], "en");
}

function copyFor(locale) {
  const lang = langOf(locale);
  const m = (key) => bt(lang, `marketing.${key}`);
  return {
    lang,
    subject: m("subject"),
    text: m("text"),
    htmlLead: m("htmlLead"),
    confirmLabel: m("confirmLabel"),
    pageConfirm: m("pageConfirm"),
    pageGone: m("pageGone"),
    pageUnsub: m("pageUnsub"),
  };
}

function pageHtml(title, body, locale = "en") {
  const lang = langOf(locale);
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(body);
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;padding:40px 20px;background:radial-gradient(520px 420px at 50% 0,rgba(88,122,246,.35),transparent 70%),#0d0e13;color:rgba(255,255,255,.96);font-family:-apple-system,Inter,system-ui,sans-serif;text-align:center"><main style="width:min(520px,100%);padding:36px 32px 28px;border-radius:36px;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.05)),rgba(20,21,30,.86);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.12),0 24px 64px rgba(0,0,0,.45)"><div style="width:72px;height:72px;margin:0 auto;border-radius:36px;display:grid;place-items:center;background:rgba(88,122,246,.22);color:#8fa6ff;font-size:32px">✓</div><h1 style="margin:18px 0 0;font-size:28px;letter-spacing:-.03em">Descall</h1><p style="margin:8px 0 0;font-size:16px;color:rgba(235,238,255,.72);line-height:1.55"><strong style="color:#fff">${safeTitle}.</strong> ${safeBody}</p><p style="margin:22px 0 0"><a href="https://descall.com" style="display:inline-flex;align-items:center;height:48px;padding:0 22px;border-radius:24px;background:linear-gradient(180deg,#8fa6ff,#587af6);color:#fff;font-weight:650;text-decoration:none">${escapeHtml(bt(lang, "marketing.goToSite"))}</a></p></main></body></html>`;
}

async function sendConfirmEmail({ email, locale, confirmToken, unsubscribeToken }) {
  const copy = copyFor(locale);
  const confirm = confirmUrl(confirmToken);
  const unsub = unsubscribeUrl(unsubscribeToken);
  const text = `${copy.text}\n\n${confirm}${marketingFooterText(unsub, copy.lang)}`;
  const html = `<p>${escapeHtml(copy.htmlLead)}</p><p><a href="${escapeHtml(confirm)}">${escapeHtml(copy.confirmLabel)}</a></p>${marketingFooterHtml(unsub, copy.lang)}`;
  await sendEmail({ to: email, subject: copy.subject, text, html });
}

/**
 * Store an opt-in and send the confirmation mail.
 * Returns { ok: true, stored, sent, reason? }. Never throws for a missing table.
 */
async function subscribe({ email, source, path, locale, consentText }) {
  const normalized = String(email || "").slice(0, 320).trim().toLowerCase();
  if (!isEmailAddress(normalized)) {
    const err = new Error("Invalid email");
    err.status = 400;
    throw err;
  }
  const tokens = createOptInTokens();
  const now = new Date().toISOString();
  const row = {
    email: normalized,
    source: String(source || "unknown").slice(0, 64),
    consent_record: {
      source: String(source || "unknown").slice(0, 64),
      path: String(path || "").slice(0, 128),
      locale: String(locale || "en").slice(0, 16),
      text: String(consentText || "Get occasional release notes — no spam, unsubscribe anytime.").slice(0, 240),
      at: now,
    },
    confirmed_at: null,
    unsubscribed_at: null,
    confirm_token: tokens.confirmToken,
    unsubscribe_token: tokens.unsubscribeToken,
    created_at: now,
  };
  try {
    const { data: existing, error: readErr } = await supabase
      .from("marketing_subscribers")
      .select("id, confirmed_at, unsubscribed_at, consent_record")
      .eq("email", normalized)
      .maybeSingle();
    if (readErr) throw readErr;
    // Already confirmed: nothing to send. Asked again within a day: the first link still
    // works, so do not mail a stranger twice (and do not rotate that link).
    if (existing?.id && existing.confirmed_at && !existing.unsubscribed_at) return { ok: true, stored: false, sent: false, reason: "confirmed" };
    const lastAt = Date.parse(existing?.consent_record?.at || "");
    if (existing?.id && !existing.confirmed_at && !existing.unsubscribed_at && Number.isFinite(lastAt) && Date.now() - lastAt < RESEND_AFTER_MS) {
      return { ok: true, stored: false, sent: false, reason: "recent" };
    }
    if (existing?.id) {
      const { error: updErr } = await supabase
        .from("marketing_subscribers")
        .update({
          source: row.source,
          consent_record: row.consent_record,
          confirmed_at: null,
          unsubscribed_at: null,
          confirm_token: row.confirm_token,
          unsubscribe_token: row.unsubscribe_token,
        })
        .eq("id", existing.id);
      if (updErr) throw updErr;
    } else {
      const { error: insErr } = await supabase.from("marketing_subscribers").insert(row);
      if (insErr) throw insErr;
    }
  } catch (err) {
    if (isMissingTable(err)) {
      console.warn("[marketing] subscribers table missing; opt-in not stored");
      return { ok: true, stored: false, sent: false, reason: "no_table" };
    }
    console.error("[marketing] opt-in store failed:", err?.message || err);
    return { ok: true, stored: false, sent: false, reason: "error" };
  }
  try {
    await sendConfirmEmail({
      email: normalized,
      locale,
      confirmToken: tokens.confirmToken,
      unsubscribeToken: tokens.unsubscribeToken,
    });
  } catch (err) {
    console.warn("[marketing] confirm email failed:", err?.message || err);
  }
  return { ok: true, stored: true, sent: true };
}

async function confirmByToken(token) {
  const value = String(token || "").trim();
  if (!/^[a-f0-9]{64}$/i.test(value)) return { ok: false };
  try {
    const { data, error } = await supabase
      .from("marketing_subscribers")
      .select("id, email, source, locale, unsubscribed_at")
      .eq("confirm_token", value)
      .maybeSingle();
    if (error) throw error;
    if (!data || data.unsubscribed_at) return { ok: false, locale: data?.locale };
    const { error: updErr } = await supabase
      .from("marketing_subscribers")
      .update({ confirmed_at: new Date().toISOString(), confirm_token: null })
      .eq("id", data.id);
    if (updErr) throw updErr;
    return { ok: true, locale: data.locale, email: data.email || null, source: data.source || null };
  } catch (err) {
    if (!isMissingTable(err)) console.error("[marketing] confirm failed:", err?.message || err);
    return { ok: false };
  }
}

async function unsubscribeByToken(token) {
  const value = String(token || "").trim();
  if (!/^[a-f0-9]{64}$/i.test(value)) return { ok: false };
  try {
    const { data, error } = await supabase
      .from("marketing_subscribers")
      .select("id, locale")
      .eq("unsubscribe_token", value)
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ok: false };
    const { error: updErr } = await supabase
      .from("marketing_subscribers")
      .update({ unsubscribed_at: new Date().toISOString(), confirm_token: null })
      .eq("id", data.id);
    if (updErr) throw updErr;
    return { ok: true, locale: data.locale };
  } catch (err) {
    if (!isMissingTable(err)) console.error("[marketing] unsubscribe failed:", err?.message || err);
    return { ok: false };
  }
}

module.exports = {
  createOptInTokens,
  confirmUrl,
  unsubscribeUrl,
  marketingFooterText,
  marketingFooterHtml,
  isMissingTable,
  copyFor,
  pageHtml,
  subscribe,
  confirmByToken,
  unsubscribeByToken,
};
