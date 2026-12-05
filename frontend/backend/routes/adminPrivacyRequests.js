"use strict";

/**
 * Yönetici Paneli › KVKK talepleri (Dec 2026). Mounted inside routes/admin.js
 * (requireAdmin + 2FA + step-up on writes + section "privacyRequests", a sensitive
 * section the owner grants explicitly).
 *   GET   /privacy-requests?status=open|overdue|closed|all&kind&source&assignee=me|none&q
 *                                        → { ready, requests, summary, filter }
 *   GET   /privacy-requests/assignees    → { assignees }
 *   GET   /privacy-requests/:id          → { request, notes }   (contact unmasked)
 *   POST  /privacy-requests              manual request { kind, channel, receivedAt, subjectLabel?, contact?, userId?, summary, assigneeId? }
 *   PATCH /privacy-requests/:id          { status?: open|in_progress|waiting, assigneeId?: uuid|null }
 *   POST  /privacy-requests/:id/notes    { body }
 *   POST  /privacy-requests/:id/close    { status: completed|rejected|withdrawn, note }
 * Before the migration: GET list answers { ready: false }, everything else 503 NOT_READY.
 * Every write is audited (privacy_request_create / _update / _note / _close); audit
 * meta never carries the contact or the free text.
 */

const express = require("express");
const model = require("../lib/privacyRequests/model");
const store = require("../lib/privacyRequests/store");
const { appendAudit } = require("../runtime/sharedState");
const { apiError } = require("../lib/apiError");

const router = express.Router();

const MESSAGES = {
  NOT_READY: "Privacy requests are not set up yet.",
  NOT_FOUND: "Request not found.",
  CLOSED: "This request is closed.",
  NOT_ASSIGNABLE: "This person can't work on privacy requests.",
  UNKNOWN_USER: "That account does not exist.",
};

function fail(res, err, fallback) {
  const status = err?.status || 500;
  if (status >= 500 && err?.code !== "NOT_READY") console.error("[privacy-requests]", err?.message || err);
  const known = MESSAGES[err?.code];
  if (known && status < 500) return res.status(status).json(apiError(known, null, { code: err.code }));
  if (err?.code === "NOT_READY") return res.status(503).json(apiError(MESSAGES.NOT_READY, null, { code: "NOT_READY" }));
  return res.status(500).json(apiError(fallback));
}

function invalid(res, errors) {
  return res.status(400).json(apiError("Check the highlighted fields.", null, { code: "INVALID", fields: errors }));
}

/**
 * Audit target = the request id, never the person's name or contact: admin_audit is
 * append-only, and the request row itself loses the name once the account is deleted.
 */
function label(row) {
  return row?.id || null;
}

router.get("/privacy-requests", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await store.list(req.query, { actorId: req.user.id }));
  } catch (err) {
    fail(res, err, "Could not load privacy requests.");
  }
});

router.get("/privacy-requests/assignees", async (_req, res) => {
  try {
    if (!(await store.ready())) throw store.notReady();
    res.json({ assignees: await store.listAssignees() });
  } catch (err) {
    fail(res, err, "Could not load privacy requests.");
  }
});

router.get("/privacy-requests/:id", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await store.get(String(req.params.id || "")));
  } catch (err) {
    fail(res, err, "Could not load privacy requests.");
  }
});

router.post("/privacy-requests", async (req, res) => {
  try {
    if (!(await store.ready())) throw store.notReady();
    const { value, errors } = model.validateManual(req.body);
    if (errors.length) return invalid(res, errors);
    const row = await store.create(value, req.user);
    appendAudit(req.user.id, req.user.username, "privacy_request_create", label(row), {
      requestId: row.id,
      kind: row.kind,
      channel: row.channel,
      userId: row.user_id || null,
      dueAt: row.due_at,
    });
    res.status(201).json(await store.get(row.id));
  } catch (err) {
    fail(res, err, "Could not save the request.");
  }
});

router.patch("/privacy-requests/:id", async (req, res) => {
  try {
    if (!(await store.ready())) throw store.notReady();
    const { patch, errors } = model.validatePatch(req.body);
    if (errors.length) return invalid(res, errors);
    const id = String(req.params.id || "");
    const { before, after } = await store.update(id, patch, req.user);
    appendAudit(req.user.id, req.user.username, "privacy_request_update", label(before), {
      requestId: id,
      kind: before.kind,
      before: { status: before.status, assigneeId: before.assignee_id || null },
      after: { status: after.status, assigneeId: after.assignee_id || null },
    });
    res.json(await store.get(id));
  } catch (err) {
    fail(res, err, "Could not save the request.");
  }
});

router.post("/privacy-requests/:id/notes", async (req, res) => {
  try {
    if (!(await store.ready())) throw store.notReady();
    const { value, errors } = model.validateNote(req.body);
    if (errors.length) return invalid(res, errors);
    const id = String(req.params.id || "");
    await store.addNote(id, value, req.user);
    appendAudit(req.user.id, req.user.username, "privacy_request_note", id, { requestId: id, length: value.length });
    res.status(201).json(await store.get(id));
  } catch (err) {
    fail(res, err, "Could not save the note.");
  }
});

router.post("/privacy-requests/:id/close", async (req, res) => {
  try {
    if (!(await store.ready())) throw store.notReady();
    const { value, errors } = model.validateClose(req.body);
    if (errors.length) return invalid(res, errors);
    const id = String(req.params.id || "");
    const { before, after } = await store.close(id, value, req.user);
    const late = model.deadlineState({ ...after, status: value.status, closed_at: after.closed_at }).closedLate;
    appendAudit(req.user.id, req.user.username, "privacy_request_close", label(before), {
      requestId: id,
      kind: before.kind,
      before: { status: before.status },
      after: { status: value.status },
      late,
    });
    res.json(await store.get(id));
  } catch (err) {
    fail(res, err, "Could not close the request.");
  }
});

module.exports = router;
