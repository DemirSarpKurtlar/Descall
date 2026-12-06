"use strict";

const express = require("express");
const supabase = require("../db/supabase");
const state = require("../runtime/sharedState");
const { kickUser, notifyAdminRoom } = require("../socket/adminHandlers");
const moderation = require("../lib/moderation");
const banExperience = require("../lib/banExperience");
const { banAuditMeta, timeoutAuditMeta } = require("../lib/moderationAuditMeta");
const descoin = require("../lib/descoin");
const { listSessions, removeSession } = require("../lib/sessions");
const { buildDossier } = require("../lib/userDossier");
const { buildLens } = require("../lib/userLens");
const dossierSections = require("../lib/userDossierSections");
const reports = require("../lib/userReports");
const workflow = require("../lib/reportWorkflow");
const { errorFields, apiError } = require("../lib/apiError");

const { requireStepUpAlways } = require("../middleware/adminSecondFactor");
const { requireSection } = require("../lib/adminPermissions");
const { userIsSuperAdmin } = require("../middleware/requireAdmin");

const router = express.Router();

/** Signing out / freezing an admin or the owner is the owner's call (lib/banExperience). */
async function adminTargetRefused(req, userId) {
  return banExperience.targetProtected(userId, { ownerMay: true, actorIsOwner: await userIsSuperAdmin(req) });
}

function getIo(req) {
  return req.app.get("io");
}

function audit(actor, action, target, meta) {
  return state.appendAudit(actor.id, actor.username, action, target, meta);
}

function escapeIlike(q) {
  return String(q || "").replace(/[%_\\]/g, "\\$&");
}

router.get("/people/search", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().replace(/[,()]/g, "");
    if (q.length < 1) return res.json({ users: [] });
    const like = `%${escapeIlike(q)}%`;
    const { data, error } = await supabase
      .from("users")
      .select("id, username, display_name, avatar_url, last_seen, is_admin, created_at")
      .or(`username.ilike."${like}",display_name.ilike."${like}"`)
      .order("username", { ascending: true })
      .limit(12);
    if (error) return res.status(500).json({ error: error.message });
    res.json({
      users: (data || []).map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.display_name || u.username,
        avatarUrl: u.avatar_url || null,
        lastSeen: u.last_seen || null,
        isAdmin: Boolean(u.is_admin) || u.username === "admin",
        createdAt: u.created_at || null,
        isOnline: Boolean(state.presence.get(u.id) || state.presence.get(String(u.id))),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: "Search failed." });
  }
});

router.get("/people/:id/dossier", async (req, res) => {
  try {
    const dossier = await buildDossier(req.params.id, { io: getIo(req) });
    res.json(dossier);
  } catch (err) {
    if (err.code === "NOT_FOUND") return res.status(404).json({ ...errorFields(err), error: err.message });
    console.error("[dossier]", err);
    res.status(500).json({ ...errorFields(err), error: err.message || "Failed to load dossier." });
  }
});

/* ---------- Kullanıcı dosyası (Nov 2026 remake): heavy tabs load on their own ---------- */

const DOSSIER_SECTIONS = {
  timeline: (id) => dossierSections.loadTimeline(id),
  linked: (id) => dossierSections.loadLinked(id),
  communities: (id) => dossierSections.loadCommunities(id),
  activity: (id) => dossierSections.loadActivity(id),
  wallet: (id) => dossierSections.loadWallet(id),
  badges: (id) => dossierSections.loadBadges(id),
};

router.get("/people/:id/dossier/:section", async (req, res) => {
  const id = String(req.params.id || "");
  const load = DOSSIER_SECTIONS[req.params.section];
  if (!load) return res.status(404).json(apiError("Unknown section."));
  if (!workflow.isUuid(id)) return res.status(400).json(apiError("Invalid user."));
  try {
    res.set("Cache-Control", "no-store");
    res.json(await load(id));
  } catch (err) {
    if (err.code === "NOT_FOUND") return res.status(404).json(apiError("User not found."));
    console.error(`[dossier:${req.params.section}]`, err?.message || err);
    res.status(500).json(apiError("Could not load this part of the user file."));
  }
});

/* Yönetici notları: admins only (table admin_user_notes, service role). */
function notesError(res, err, fallback) {
  const status = err?.status || (err?.code === "NOTES_UNAVAILABLE" ? 503 : 500);
  return res.status(status).json({ error: err?.status ? err.message : fallback, code: err?.code });
}

router.get("/people/:id/notes", async (req, res) => {
  const id = String(req.params.id || "");
  if (!workflow.isUuid(id)) return res.status(400).json(apiError("Invalid user."));
  res.set("Cache-Control", "no-store");
  res.json(await dossierSections.listNotes(id));
});

router.post("/people/:id/notes", async (req, res) => {
  const id = String(req.params.id || "");
  if (!workflow.isUuid(id)) return res.status(400).json(apiError("Invalid user."));
  try {
    const note = await dossierSections.addNote(id, { body: req.body?.body, actor: req.user });
    audit(req.user, "user_note_add", id, { length: note.body.length });
    notifyAdminRoom(getIo(req), { type: "user_note", userId: id });
    res.status(201).json({ ok: true, note });
  } catch (err) {
    notesError(res, err, "Could not save the note.");
  }
});

router.delete("/people/:id/notes/:noteId", async (req, res) => {
  const id = String(req.params.id || "");
  const noteId = String(req.params.noteId || "");
  if (!workflow.isUuid(id) || !workflow.isUuid(noteId)) return res.status(400).json(apiError("Invalid note."));
  try {
    await dossierSections.deleteNote(id, noteId, { actor: req.user });
    audit(req.user, "user_note_delete", id, { noteId });
    res.json({ ok: true });
  } catch (err) {
    notesError(res, err, "Could not delete the note.");
  }
});

/* One session: same as the account owner's own "end this session" (revoked id + its sockets). */
router.post("/people/:id/sessions/:sessionId/revoke", async (req, res) => {
  const id = String(req.params.id || "");
  const sessionId = String(req.params.sessionId || "").slice(0, 80);
  if (!workflow.isUuid(id) || !sessionId) return res.status(400).json(apiError("Invalid session."));
  if (id === req.user.id) return res.status(400).json(apiError("Cannot sign out your own sessions from here."));
  try {
    if (await adminTargetRefused(req, id)) return res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
    const before = await listSessions(id);
    const found = before.find((s) => s?.id === sessionId);
    if (!found) return res.status(404).json(apiError("Session not found.", null, { code: "NOT_FOUND" }));
    const sessions = await removeSession(id, sessionId);
    state.revokedSessionIds.add(sessionId);
    let disconnected = 0;
    const io = getIo(req);
    for (const [, sock] of io?.sockets?.sockets || []) {
      if (String(sock.user?.id) === id && sock.user?.sid === sessionId) {
        try {
          sock.emit("session:revoked", { sessionId });
          sock.disconnect(true);
          disconnected += 1;
        } catch {
          /* already gone */
        }
      }
    }
    audit(req.user, "revoke_session", id, { device: found.device || null, disconnected });
    notifyAdminRoom(io, { type: "revoke_session", userId: id });
    res.json({ ok: true, remaining: sessions.length, disconnected });
  } catch (err) {
    res.status(500).json({ ...errorFields(err), ...apiError("Could not end the session.") });
  }
});

// Kullanıcının gözünden (3.7.2): what this account can / cannot do right now.
// Read-only and without message content; the view is audited.
router.get("/people/:id/lens", async (req, res) => {
  try {
    const lens = await buildLens(req.params.id);
    state.appendAudit(req.user.id, req.user.username, "user_lens", lens.user.id, { username: lens.user.username });
    res.set("Cache-Control", "no-store");
    res.json(lens);
  } catch (err) {
    if (err.code === "NOT_FOUND") return res.status(404).json({ error: "User not found." });
    console.error("[lens]", err?.message || err);
    res.status(500).json({ error: "Could not load the view." });
  }
});

router.post("/people/:id/wallet-freeze", async (req, res) => {
  try {
    const frozen = req.body?.frozen !== false;
    if (frozen && (await adminTargetRefused(req, req.params.id))) return res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
    const result = await descoin.setWalletFrozen(req.params.id, frozen);
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) || null : null;
    audit(req.user, frozen ? "wallet_freeze" : "wallet_unfreeze", req.params.id, { reason });
    const io = getIo(req);
    io.to(`user:${req.params.id}`).emit("descoin:frozen", { frozen: result.frozen });
    notifyAdminRoom(io, { type: frozen ? "wallet_freeze" : "wallet_unfreeze", userId: req.params.id });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ...errorFields(err), error: err.message || "Wallet freeze failed." });
  }
});

router.post("/people/:id/revoke-sessions", async (req, res) => {
  try {
    const id = req.params.id;
    if (id === req.user.id) return res.status(400).json({ error: "Cannot sign out your own sessions from here." });
    if (await adminTargetRefused(req, id)) return res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
    const sessions = await listSessions(id);
    for (const s of sessions) {
      if (s?.id) state.revokedSessionIds.add(s.id);
    }
    await supabase.from("users").update({ active_sessions: [] }).eq("id", id);
    // Signed-out devices stop getting this account's notifications (lib/pushSessionTokens.js).
    require("../lib/pushSessionTokens").dropForSessionsLater(id, sessions.map((s) => s?.id).filter(Boolean));
    kickUser(getIo(req), {
      actorId: req.user.id,
      actorUsername: req.user.username,
      targetUserId: id,
      reason: "Sessions revoked by admin",
      action: "kick",
    });
    audit(req.user, "revoke_sessions", id, { count: sessions.length });
    res.json({ ok: true, revoked: sessions.length });
  } catch (err) {
    res.status(500).json({ ...errorFields(err), error: err.message || "Failed to revoke sessions." });
  }
});

// KVKK veri dışa aktarma, admin side (3.6.0): the same file the account owner gets.
// The file carries the private messages the person sent: the same bar as reading a DM
// (the DM inceleme section, explicitly granted, and a fresh 2FA step-up code).
router.get("/people/:id/export", requireSection("dmReview"), requireStepUpAlways, async (req, res) => {
  const id = String(req.params.id || "");
  if (!workflow.isUuid(id)) return res.status(400).json({ error: "Invalid user." });
  try {
    const { filename, data } = await require("../lib/dataExport").buildExport(id, { requestedBy: `admin:${req.user.username}` });
    audit(req.user, "data_export", id, { username: data.account?.username || null });
    // KVKK talepleri log (fire-and-forget).
    require("../lib/privacyRequests").noteExport({ userId: id, by: "admin", actor: { id: req.user.id, username: req.user.username }, username: data.account?.username || null });
    res.set("Cache-Control", "no-store");
    res.set("Content-Disposition", `attachment; filename="${filename}"`);
    res.json(data);
  } catch (err) {
    res.status(err?.status || 500).json({ error: err?.status === 404 ? err.message : "Could not prepare the export." });
  }
});

router.get("/reports/summary", async (_req, res) => {
  try {
    res.json(await reports.summarizeInbox());
  } catch (err) {
    res.status(500).json({ ...errorFields(err), error: err.message || "Failed to load report summary." });
  }
});

router.get("/reports", async (req, res) => {
  try {
    const status = String(req.query.status || "open");
    const targetId = req.query.targetId || null;
    const assignee = ["me", "none"].includes(String(req.query.assignee)) ? String(req.query.assignee) : null;
    const rows = await reports.listReports({
      status,
      targetId,
      limit: req.query.limit,
      assignee,
      actorId: req.user.id,
    });
    const groups = reports.groupReportsByTarget(rows);
    const summary = await reports.summarizeInbox();
    res.json({
      reports: rows,
      groups,
      autoOpenUserId: summary.autoOpenUserId,
      openCount: summary.openCount,
      uniqueTargets: summary.uniqueTargets,
    });
  } catch (err) {
    res.status(500).json({ ...errorFields(err), error: err.message || "Failed to load reports." });
  }
});

async function applyFromReport(req, res, kind) {
  try {
    const { data: row, error } = await supabase
      .from("user_reports")
      .select("*")
      .eq("id", req.params.id)
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!row) return res.status(404).json({ error: "Report not found." });

    const io = getIo(req);
    const category = row.reason || "other";
    const message = String(req.body?.message || "").trim() || undefined;
    const presetId = req.body?.presetId;
    const durationSeconds = req.body?.durationSeconds;
    const targetId = row.target_id;

    let escalation = null;
    if (kind === "timeout") {
      if (targetId === req.user.id) return res.status(400).json(apiError("Cannot timeout yourself."));
      if (await banExperience.targetProtected(targetId)) return res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
      const result = await moderation.applyTimeout({
        targetUserId: targetId,
        actorUserId: req.user.id,
        category,
        message,
        presetId: presetId || "1h",
        durationSeconds,
      });
      io.to(`user:${targetId}`).emit("system:timeout", result);
      // Same audit shape as the direct timeout (/users/:id/timeout) plus the report.
      audit(req.user, "timeout", targetId, timeoutAuditMeta(result, { report: row }));
      notifyAdminRoom(io, { type: "timeout", userId: targetId, ...result });
      // Kademe kuralları run after a report timeout too (suggestion only, like the direct one).
      escalation = await require("../lib/moderationDesk")
        .afterSanction({ io, userId: targetId, category: result.category, actionType: "timeout", appliedSeconds: result.durationSeconds })
        .catch(() => null);
    } else if (kind === "ban") {
      if (targetId === req.user.id) return res.status(400).json(apiError("Cannot ban yourself."));
      const target = await banExperience.banTarget(targetId);
      if (!target.found) return res.status(404).json(apiError("User not found."));
      if (target.protected) return res.status(403).json({ ...banExperience.ADMIN_PROTECTED });
      const result = await banExperience.performBan({
        io,
        actor: req.user,
        targetUserId: targetId,
        username: target.row?.username || null,
        // The ban dialog sends the admin's choice; older clients only send a preset.
        category: req.body?.category || category,
        otherText: req.body?.otherText || undefined,
        message,
        presetId: presetId || "permanent",
        durationSeconds,
        ...banExperience.banOptionsFrom(req.body || {}),
      });
      // Same audit shape as the direct ban (/users/:id/ban) plus the report.
      audit(req.user, "ban", targetId, banAuditMeta(result, { report: row }));
      notifyAdminRoom(io, { type: "ban", userId: targetId, ...result });
    }

    const resolved = await reports.resolveReport(row.id, {
      actorId: req.user.id,
      status: "actioned",
      resolution: kind,
      markAllOpenForTarget: true,
    });
    workflow.noteResolution({ targetId, reportId: row.id, actor: req.user, resolution: kind });
    notifyReporters(io, resolved);
    res.json({ ok: true, ...resolved, ...(escalation ? { escalation } : {}) });
  } catch (err) {
    console.error(`[reports] ${kind}:`, err);
    res.status(500).json({ ...errorFields(err), error: err.message || "Action failed." });
  }
}

function notifyReporters(io, resolved) {
  const ids = Array.isArray(resolved?.reporterIds) ? resolved.reporterIds : [];
  if (!io || ids.length === 0) return;
  try {
    const { pushNotification } = require("../socket/handlers");
    const notice = reports.reporterNotice(resolved.status);
    for (const id of ids) {
      pushNotification(io, id, { ...notice, meta: { reportId: resolved.reportId, status: resolved.status } });
    }
  } catch (err) {
    console.warn("[reports] reporter notification failed:", err?.message || err);
  }
}

router.post("/reports/:id/dismiss", async (req, res) => {
  try {
    const resolved = await reports.resolveReport(req.params.id, {
      actorId: req.user.id,
      status: "dismissed",
      resolution: "dismissed",
      markAllOpenForTarget: false,
    });
    audit(req.user, "report_dismiss", resolved.targetId, { reportId: req.params.id });
    workflow.noteResolution({ targetId: resolved.targetId, reportId: req.params.id, actor: req.user, resolution: "dismissed" });
    notifyAdminRoom(getIo(req), { type: "report_dismiss", reportId: req.params.id, targetId: resolved.targetId });
    notifyReporters(getIo(req), resolved);
    res.json({ ok: true, ...resolved });
  } catch (err) {
    if (err.code === "NOT_FOUND") return res.status(404).json({ ...errorFields(err), error: err.message });
    res.status(500).json({ ...errorFields(err), error: err.message || "Dismiss failed." });
  }
});

/* ---------- 3.4.0 rapor iş akışı: atama + not zaman çizelgesi ---------- */

function workflowError(res, err, fallback) {
  const status = err?.status || (err?.code === "WORKFLOW_UNAVAILABLE" ? 503 : 500);
  return res.status(status).json({ ...errorFields(err), error: err?.message || fallback, code: err?.code });
}

router.get("/reports/assignees", async (_req, res) => {
  try {
    res.json({ assignees: await workflow.listAssignees() });
  } catch (err) {
    workflowError(res, err, "Could not load admins.");
  }
});

router.post("/reports/target/:targetId/assign", async (req, res) => {
  const { targetId } = req.params;
  if (!workflow.isUuid(targetId)) return res.status(400).json({ error: "Invalid account." });
  const raw = req.body?.assigneeId;
  const assigneeId = raw === "me" ? req.user.id : raw || null;
  try {
    const result = await workflow.assignTarget({ targetId, assigneeId, actor: req.user });
    if (result.changed) {
      audit(req.user, assigneeId ? "report_assign" : "report_unassign", targetId, { assignee: result.assignee?.username || null, count: result.count });
      const io = getIo(req);
      notifyAdminRoom(io, { type: "report_assign", targetId, assigneeId: result.assignee?.id || null });
      if (result.assignee && result.assignee.id !== req.user.id) {
        try {
          const { pushNotification } = require("../socket/handlers");
          pushNotification(io, result.assignee.id, {
            type: "admin_report_assigned",
            titleKey: "bot.notify.reportAssignedTitle",
            bodyKey: "bot.notify.reportAssignedBody",
            vars: { actor: req.user.username, count: result.count },
            meta: { targetId },
          });
        } catch {
          /* notification is best effort */
        }
      }
    }
    res.json({ ok: true, assigneeId: result.assignee?.id || null, assigneeUsername: result.assignee?.username || null, count: result.count });
  } catch (err) {
    workflowError(res, err, "Could not assign.");
  }
});

router.get("/reports/target/:targetId/notes", async (req, res) => {
  const { targetId } = req.params;
  if (!workflow.isUuid(targetId)) return res.status(400).json({ error: "Invalid account." });
  try {
    res.set("Cache-Control", "no-store");
    res.json(await workflow.listNotes(targetId));
  } catch (err) {
    workflowError(res, err, "Could not load notes.");
  }
});

router.post("/reports/target/:targetId/notes", async (req, res) => {
  const { targetId } = req.params;
  if (!workflow.isUuid(targetId)) return res.status(400).json({ error: "Invalid account." });
  const reportId = workflow.isUuid(req.body?.reportId) ? req.body.reportId : null;
  try {
    const note = await workflow.insertNote({ targetId, reportId, actor: req.user, kind: "note", body: req.body?.body });
    audit(req.user, "report_note", targetId, { length: note.body.length });
    notifyAdminRoom(getIo(req), { type: "report_note", targetId });
    res.status(201).json({ ok: true, note });
  } catch (err) {
    workflowError(res, err, "Not eklenemedi.");
  }
});

// A sanction from a report needs "moderation" as well as "reports" (lib/adminPermissions
// EXTRA_RULES, checked by requireAdminSection before these handlers run).
router.post("/reports/:id/timeout", (req, res) => applyFromReport(req, res, "timeout"));
router.post("/reports/:id/ban", (req, res) => applyFromReport(req, res, "ban"));

module.exports = router;
