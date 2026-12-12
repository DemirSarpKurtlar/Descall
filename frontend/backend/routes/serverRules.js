"use strict";

/**
 * Server rules screening (owner pick draft A "Kapıda kabul", docs/design/rules-screening/).
 *
 *   GET  /servers/:id/rules                  members: { ready, rules, screening, version, updatedAt }
 *                                            (+ reacceptCount for MANAGE_GUILD)
 *   PUT  /servers/:id/rules                  { screening, rules, reaccept }: MANAGE_GUILD, not timed out
 *   POST /servers/:id/accept-rules           { version }: 409 RULES_CHANGED with the new rules
 *   GET  /servers/:id/rules/acceptance       ?status=pending|accepted&cursor=: MANAGE_GUILD or KICK_MEMBERS
 *
 * Only members who join while the switch is on are locked (insertJoinMembership sets
 * rules_pending); "everyone accepts again" is an explicit save choice that bumps
 * rules_version and marks every non-exempt member. Owner / ADMINISTRATOR / MANAGE_GUILD are
 * never locked. Every write is in server_audit_logs (RULES_UPDATE, RULES_SCREENING_ON|OFF,
 * RULES_REACCEPT, RULES_ACCEPT). Before migration 20261212d: GET answers ready:false, PUT
 * stores rules_text only, accept keeps the old rules_accepted_at behaviour.
 */

const express = require("express");
const { apiError } = require("../lib/apiError");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const { resolveMemberPermissions, isTimeoutRestricted, Permissions, hasPermission } = require("../lib/serverPermissions");
const { canonId } = require("../lib/serverMemberState");
const screening = require("../lib/rulesScreening");

const { model } = screening;
const router = express.Router();

for (const name of ["id"]) {
  router.param(name, (req, _res, next, value) => {
    req.params[name] = canonId(value);
    next();
  });
}

const ACCEPT_LIMIT = { windowMs: 60 * 1000, max: 10 };
const SAVE_LIMIT = { windowMs: 10 * 60 * 1000, max: 30 };
const LIST_LIMIT = { windowMs: 60 * 1000, max: 60 };

function fail(res, status, code, extra = {}) {
  return res.status(status).json({ error: code, code, ...extra });
}

function limited(req, res, key, limit) {
  const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
  return rejectIfLimited(res, [recordFailure(`${key}:${req.user.id}:${req.params.id}`, limit)]);
}

async function writeAudit({ serverId, actorId, action, targetType, targetId, changes }) {
  const { error } = await supabase.from("server_audit_logs").insert({
    server_id: serverId,
    actor_id: actorId || null,
    action,
    target_type: targetType || null,
    target_id: targetId ? String(targetId) : null,
    changes: changes || null,
    reason: null,
  });
  if (error) console.warn("[RULES] audit log insert failed:", error.message);
}

function io(req) {
  return req.app?.get?.("io") || null;
}

async function member(req, res) {
  const resolved = await resolveMemberPermissions(supabase, req.params.id, req.user.id);
  if (!resolved.isMember) {
    fail(res, 403, "NOT_MEMBER");
    return null;
  }
  return resolved;
}

function rulesPayload(row) {
  const f = model.publicRulesFields(row);
  return {
    ready: f.rulesReady,
    rules: f.rules,
    rulesText: row?.rules_text || null,
    screening: f.rulesScreening,
    version: f.rulesVersion,
    updatedAt: f.rulesUpdatedAt,
  };
}

function handleError(res, err, where) {
  const status = err?.status || 500;
  if (status >= 500) console.error(`[RULES] ${where} error:`, err);
  return res.status(status).json({ error: err?.message || "Something went wrong.", code: err?.code || null });
}

router.get("/:id/rules", requireAuth, async (req, res) => {
  try {
    const resolved = await member(req, res);
    if (!resolved) return undefined;
    const { data: row, error } = await supabase.from("servers").select("*").eq("id", req.params.id).maybeSingle();
    if (error) throw error;
    if (!row) return fail(res, 404, "NOT_FOUND");
    const out = rulesPayload(row);
    if (model.isExempt(resolved) && out.ready) {
      out.reacceptCount = await screening.reacceptCount(supabase, req.params.id, row.owner_id);
    }
    return res.json(out);
  } catch (err) {
    return handleError(res, err, "GET rules");
  }
});

router.put("/:id/rules", requireAuth, async (req, res) => {
  try {
    const serverId = req.params.id;
    const resolved = await member(req, res);
    if (!resolved) return undefined;
    if (!resolved.isOwner && !hasPermission(resolved.bits, Permissions.MANAGE_GUILD)) return fail(res, 403, "MISSING_PERMISSION");
    if (isTimeoutRestricted(resolved)) return fail(res, 403, "TIMED_OUT");
    if (limited(req, res, "rules-save", SAVE_LIMIT)) return undefined;
    const body = req.body || {};
    const result = await screening.saveSettings(supabase, serverId, {
      screening: body.screening,
      rules: body.rules,
      reaccept: body.reaccept === true,
    });
    if (!result.ok) {
      const invalid = String(result.code || "").startsWith("rsc.");
      return fail(res, result.status, invalid ? "INVALID_RULES" : result.code, invalid ? { errorKey: result.code, errorVars: { n: (result.index ?? -1) + 1 }, index: result.index } : {});
    }
    const full = result.full;
    for (const action of result.actions) {
      await writeAudit({
        serverId,
        actorId: req.user.id,
        action,
        targetType: "server",
        targetId: serverId,
        changes:
          action === "RULES_UPDATE"
            ? { count: model.publicRules(full).length }
            : action === "RULES_REACCEPT"
              ? { affected: result.affected, version: Number(full?.rules_version) || 0 }
              : null,
      });
    }
    const payload = rulesPayload(full);
    if (result.actions.length && io(req)) {
      // Same payload for every member (no per-member fields); clients derive their lock.
      io(req).to(`server:${serverId}`).emit("server:updated", {
        serverId,
        server: {
          id: serverId,
          rules: payload.rules,
          rulesText: payload.rulesText,
          rulesVersion: payload.version,
          rulesScreening: payload.screening,
          rulesUpdatedAt: payload.updatedAt,
        },
        ...(result.reaccept ? { rulesReaccept: true } : {}),
      });
    }
    return res.json({ ...payload, affected: result.affected, actions: result.actions });
  } catch (err) {
    return handleError(res, err, "PUT rules");
  }
});

router.post("/:id/accept-rules", requireAuth, async (req, res) => {
  try {
    const serverId = req.params.id;
    if (limited(req, res, "rules-accept", ACCEPT_LIMIT)) return undefined;
    const result = await screening.acceptRules(supabase, serverId, req.user.id, req.body?.version);
    if (!result.ok) {
      if (result.code === "NOT_MEMBER") return res.status(403).json(apiError("You are not a member of this server.", null, { code: "NOT_MEMBER" }));
      if (result.code === "NOT_FOUND") return fail(res, 404, "NOT_FOUND");
      // The rules changed while the member was reading: send the new ones.
      return res.status(409).json({
        error: model.EN.changed,
        errorKey: model.ERR.changed,
        code: "RULES_CHANGED",
        ...rulesPayload(result.row),
      });
    }
    if (result.changed) {
      await writeAudit({
        serverId,
        actorId: req.user.id,
        action: "RULES_ACCEPT",
        targetType: "member",
        targetId: req.user.id,
        changes: result.version == null ? null : { version: result.version },
      });
      const sio = io(req);
      if (sio) {
        // Other tabs and devices of this member unlock at once.
        sio.to(`user:${req.user.id}`).emit("server:rules:accepted", {
          serverId,
          acceptedAt: result.acceptedAt,
          version: result.version,
        });
        // People who can see the acceptance list (never the whole server room).
        void screening
          .acceptanceWatchers(supabase, serverId, result.row?.owner_id)
          .then((ids) => {
            for (const uid of ids) {
              if (String(uid) === String(req.user.id)) continue;
              sio.to(`user:${uid}`).emit("server:rules:member", { serverId, userId: req.user.id, acceptedAt: result.acceptedAt });
            }
          })
          .catch((err) => console.warn("[RULES] watcher emit failed:", err?.message || err));
      }
    }
    return res.json({
      serverId,
      rulesAcceptedAt: result.acceptedAt,
      rulesAcceptedVersion: result.version,
      rulesPending: false,
      // Old clients read these two.
      communityEnabled: Boolean(result.row?.community_enabled),
      hasRules: Boolean(result.row?.rules_text),
    });
  } catch (err) {
    return handleError(res, err, "POST accept-rules");
  }
});

router.get("/:id/rules/acceptance", requireAuth, async (req, res) => {
  try {
    const resolved = await member(req, res);
    if (!resolved) return undefined;
    if (!model.canViewAcceptance(resolved)) return fail(res, 403, "MISSING_PERMISSION");
    if (limited(req, res, "rules-list", LIST_LIMIT)) return undefined;
    const status = req.query.status === "accepted" ? "accepted" : "pending";
    const page = await screening.acceptancePage(supabase, req.params.id, { status, cursor: req.query.cursor });
    res.set("Cache-Control", "private, no-store");
    return res.json({ status, ...page });
  } catch (err) {
    return handleError(res, err, "GET acceptance");
  }
});

module.exports = router;
