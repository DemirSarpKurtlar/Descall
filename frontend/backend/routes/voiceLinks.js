"use strict";

/**
 * Doğrudan ses linki (owner pick draft A "Davet kartı", docs/design/voice-link/).
 *
 *   POST /servers/:id/channels/:channelId/voice-link   { maxAgeSeconds, maxUses, silent }
 *        CREATE_INSTANT_INVITE on that channel (VIEW required: a hidden channel is 404),
 *        voice / stage channels only, same budget and caps as server invites.
 *   GET  /servers/voice-links/:code                    public preview (auth optional, limited per IP)
 *   POST /servers/voice-links/:code/join               join the server (invite rules) and say
 *        whether the voice channel may be entered (VIEW + CONNECT, timeout, rules, seat limit)
 *
 * A voice link is a row of server_invites with channel_id = a voice channel of the same server
 * (loaded with server_id = invite.server_id). Silent start is server_invites.voice_muted
 * (migration 20261219g_voice_link.sql); before it the column is left out and links start muted.
 * The public card lists only names and photos of the people seated in a channel the viewer
 * (or a fresh @everyone member, for a visitor) can see; a hidden channel shows neither its
 * name nor its room. The link never goes past the channel's rules.
 */

const express = require("express");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const { canonId } = require("../lib/serverMemberState");
const { resolveChannelPermissions, hasPermission, Permissions } = require("../lib/serverPermissions");
const { getActiveServerTimeout } = require("../lib/serverTimeoutState");
const { emitToChannelViewers } = require("../lib/channelViewers");
const { invitePreviewExtras } = require("../lib/invitePreviewExtras");
const { presence: livePresence } = require("../runtime/sharedState");
const { apiError, errorFields } = require("../lib/apiError");
const voiceLink = require("../lib/voiceLink");

const { model } = voiceLink;

function publicOrigin(req) {
  const origin = process.env.PUBLIC_APP_URL || process.env.APP_ORIGIN || `${req.protocol}://${req.get("host")}`;
  return String(origin).replace(/\/$/, "");
}

function linkUrl(req, code) {
  return `${publicOrigin(req)}/v/${code}`;
}

function missingColumn(error, column) {
  if (!error) return false;
  const code = String(error.code || "");
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  return (code === "42703" || code === "PGRST204" || /column/i.test(text)) && text.includes(column);
}

/** voice_muted only exists after the migration; before it every link starts muted. */
function silentOf(invite) {
  return typeof invite?.voice_muted === "boolean" ? invite.voice_muted : true;
}

async function loadInviter(creatorId) {
  if (!creatorId) return null;
  const { data } = await supabase.from("users").select("id, username, display_name, avatar_url").eq("id", creatorId).maybeSingle();
  if (!data) return null;
  const avatar = typeof data.avatar_url === "string" && /^https:\/\//i.test(data.avatar_url) ? data.avatar_url : null;
  return { name: data.display_name || data.username || "", avatarUrl: avatar };
}

/** Invite + its voice channel, both scoped to the invite's server. Resolves { invite, channel } or { status, body }. */
async function loadLink(rawCode) {
  const code = model.cleanCode(rawCode);
  if (!code) return { status: 404, body: { ...apiError("Invite invalid or expired."), code: "INVITE_INVALID" } };
  const { data: invite, error } = await supabase.from("server_invites").select("*").eq("code", code).maybeSingle();
  if (error) throw error;
  if (!invite) return { status: 404, body: { ...apiError("Invite invalid or expired."), code: "INVITE_INVALID" } };
  return { invite, code };
}

async function loadLinkChannel(invite) {
  if (!invite?.channel_id) return null;
  const { data: channel, error } = await supabase
    .from("server_channels")
    // "*": user_limit only exists after its migration.
    .select("*")
    .eq("id", invite.channel_id)
    .eq("server_id", invite.server_id)
    .maybeSingle();
  if (error) throw error;
  return channel && model.isVoiceType(channel.type) ? channel : null;
}

/**
 * The viewer's way into the channel. member: the membership row (or null for a visitor /
 * non-member, who is judged as a fresh @everyone member).
 */
async function accessFor({ serverId, channel, userId, membership, rulesFields }) {
  if (!membership) {
    const fresh = await voiceLink.newcomerChannelAccess(supabase, serverId, channel);
    return {
      visible: fresh.canView,
      access: model.voiceAccess({
        canView: fresh.canView,
        canConnect: fresh.canConnect,
        seated: voiceLink.seatedCount(channel.id),
        userLimit: channel.user_limit,
      }),
    };
  }
  const resolved = await resolveChannelPermissions(supabase, serverId, userId, channel.id);
  const canView = Boolean(resolved.isMember && !resolved.channelMissing && hasPermission(resolved.bits, Permissions.VIEW_CHANNEL));
  const canConnect = hasPermission(resolved.bits, Permissions.CONNECT);
  const timeout = resolved.isOwner ? null : await getActiveServerTimeout(serverId, userId);
  const rulesPending = typeof resolved.rulesPending === "boolean" ? resolved.rulesPending : Boolean(rulesFields?.rulesPending);
  return {
    visible: canView,
    access: model.voiceAccess({
      canView,
      canConnect,
      timedOut: Boolean(timeout),
      isOwner: Boolean(resolved.isOwner),
      rulesPending,
      canMoveMembers: hasPermission(resolved.bits, Permissions.MOVE_MEMBERS),
      seated: voiceLink.seatedCount(channel.id),
      userLimit: channel.user_limit,
      alreadyIn: voiceLink.isSeated(channel.id, userId),
    }),
  };
}

function channelView(channel, { withId }) {
  const limit = Number(channel.user_limit);
  return {
    ...(withId ? { id: channel.id } : {}),
    name: channel.name,
    type: channel.type,
    userLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0,
  };
}

function createVoiceLinkRouter(kit) {
  const router = express.Router();
  for (const name of ["id", "channelId"]) {
    router.param(name, (req, _res, next, value) => {
      req.params[name] = canonId(value);
      next();
    });
  }

  router.post("/:id/channels/:channelId/voice-link", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const channelId = req.params.channelId;
      const { server } = await kit.requireServerPermission(serverId, req.user.id, Permissions.CREATE_INSTANT_INVITE);
      const { data: channel, error: chErr } = await supabase
        .from("server_channels")
        .select("id, server_id, type, name, parent_id")
        .eq("id", channelId)
        .eq("server_id", serverId)
        .maybeSingle();
      if (chErr) throw chErr;
      if (!channel) return res.status(404).json(apiError("Channel not found.", null, { code: "NOT_FOUND" }));
      const perms = await resolveChannelPermissions(supabase, serverId, req.user.id, channelId);
      // A channel the creator cannot see does not exist for them.
      if (!perms.isMember || perms.channelMissing || !hasPermission(perms.bits, Permissions.VIEW_CHANNEL)) {
        return res.status(404).json(apiError("Channel not found.", null, { code: "NOT_FOUND" }));
      }
      if (!model.isVoiceType(channel.type)) {
        return res.status(400).json(apiError("Not a voice channel.", null, { code: "NOT_VOICE_CHANNEL" }));
      }
      if (!hasPermission(perms.bits, Permissions.CREATE_INSTANT_INVITE)) {
        return res.status(403).json(apiError("Missing permission.", null, { code: "MISSING_PERMISSION", permission: "CREATE_INSTANT_INVITE" }));
      }
      if (kit.joinsPaused(server)) {
        return res.status(403).json(apiError("Joining this server is paused right now.", null, { code: "JOINS_PAUSED" }));
      }
      const opts = model.normalizeCreate(req.body);
      if (opts.error) return res.status(400).json(apiError("Invalid invite settings.", null, { code: opts.error }));
      if (await kit.rejectInviteCreate(req, res, serverId)) return;

      let code = kit.generateInviteCode();
      for (let i = 0; i < 6; i++) {
        const { data: existing } = await supabase.from("server_invites").select("code").eq("code", code).maybeSingle();
        if (!existing) break;
        code = kit.generateInviteCode();
      }
      const row = {
        code,
        server_id: serverId,
        creator_id: req.user.id,
        channel_id: channel.id,
        max_uses: opts.maxUses || null,
        uses: 0,
        max_age_seconds: opts.maxAgeSeconds || null,
        temporary: false,
        expires_at: opts.maxAgeSeconds ? new Date(Date.now() + opts.maxAgeSeconds * 1000).toISOString() : null,
        voice_muted: opts.silent,
      };
      let { data: invite, error } = await supabase.from("server_invites").insert(row).select("*").single();
      if (error && missingColumn(error, "voice_muted")) {
        const { voice_muted: _drop, ...rest } = row;
        ({ data: invite, error } = await supabase.from("server_invites").insert(rest).select("*").single());
      }
      if (error) throw error;

      await kit.writeAudit({
        serverId,
        actorId: req.user.id,
        action: "INVITE_CREATE",
        targetType: "invite",
        targetId: code,
        changes: { maxUses: row.max_uses, maxAgeSeconds: row.max_age_seconds, channelId: channel.id, voiceLink: true, silent: silentOf(invite) },
      });

      return res.status(201).json({
        link: {
          code,
          url: linkUrl(req, code),
          channelId: channel.id,
          maxUses: invite.max_uses ?? null,
          maxAgeSeconds: invite.max_age_seconds ?? null,
          expiresAt: invite.expires_at || null,
          silent: silentOf(invite),
        },
      });
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error("[VOICE-LINK] create error:", err);
      return res.status(status).json({ ...errorFields(err), error: err.message || "Failed to create invite.", code: err.code });
    }
  });

  router.get("/voice-links/:code", (req, res, next) => kit.optionalAuth(req, res, next), async (req, res) => {
    try {
      if (kit.rejectJoinRate(req, res, "lookup")) return;
      const loaded = await loadLink(req.params.code);
      if (!loaded.invite) return res.status(loaded.status).json(loaded.body);
      const { invite, code } = loaded;
      if (kit.isInviteExpired(invite)) {
        // The card names who to ask for a new link ("Demir'den yeni bir bağlantı iste").
        const inviter = await loadInviter(invite.creator_id);
        return res.status(410).json({ ...apiError("Invite invalid or expired."), code: "INVITE_EXPIRED", inviter: inviter ? { name: inviter.name } : null });
      }
      const channel = await loadLinkChannel(invite);
      if (!channel) return res.status(404).json({ ...apiError("Not a voice link."), code: "NOT_VOICE_LINK", inviteCode: invite.channel_id ? null : code });
      const { data: server } = await supabase.from("servers").select("*").eq("id", invite.server_id).maybeSingle();
      if (!server) return res.status(404).json({ ...apiError("Invite invalid or expired."), code: "INVITE_INVALID" });

      const viewerId = req.user?.id || null;
      const [membership, { count }, extras, inviter] = await Promise.all([
        viewerId ? kit.getMembership(server.id, viewerId) : null,
        supabase.from("server_members").select("user_id", { count: "exact", head: true }).eq("server_id", server.id),
        invitePreviewExtras(supabase, { serverId: server.id, creatorId: null, presence: livePresence, io: req.app.get("io") }),
        loadInviter(invite.creator_id),
      ]);
      const banned = viewerId && !membership ? await kit.isViewerBanned(server.id, viewerId) : false;
      const rulesFields = membership ? kit.memberRulesFields(server, membership) : null;
      const { visible, access } = await accessFor({ serverId: server.id, channel, userId: viewerId, membership, rulesFields });

      return res.json({
        link: {
          code,
          url: linkUrl(req, code),
          expiresAt: invite.expires_at || null,
          silent: silentOf(invite),
          inviter,
        },
        server: {
          id: server.id,
          name: server.name,
          iconUrl: server.icon_url || null,
          bannerUrl: server.banner_url || null,
          memberCount: count || 1,
          onlineCount: extras?.onlineCount ?? null,
          isMember: Boolean(membership),
          banned: Boolean(banned),
        },
        channel: visible ? channelView(channel, { withId: Boolean(membership) }) : null,
        voice: visible ? voiceLink.channelRoster(channel.id) : null,
        access: banned ? "banned" : access,
      });
    } catch (err) {
      console.error("[VOICE-LINK] preview error:", err);
      return res.status(500).json(apiError("Failed to load invite."));
    }
  });

  router.post("/voice-links/:code/join", requireAuth, async (req, res) => {
    try {
      const userId = req.user.id;
      if (kit.rejectJoinRate(req, res, "join")) return;
      const loaded = await loadLink(req.params.code);
      if (!loaded.invite) return res.status(loaded.status).json(loaded.body);
      const { invite } = loaded;
      if (kit.isInviteExpired(invite)) {
        const inviter = await loadInviter(invite.creator_id);
        return res.status(410).json({ ...apiError("Invite invalid or expired."), code: "INVITE_EXPIRED", inviter: inviter ? { name: inviter.name } : null });
      }
      const channel = await loadLinkChannel(invite);
      if (!channel) return res.status(404).json({ ...apiError("Not a voice link."), code: "NOT_VOICE_LINK" });

      // Joining the server is the normal invite join (bans, paused joins, verification, caps,
      // a use is claimed only for a new member, audit + live events).
      const out = await kit.redeemInviteForUser(req, invite, userId, { via: "voice_link" });
      if (out.status >= 400) return res.status(out.status).json(out.body);

      const { data: server } = await supabase.from("servers").select("*").eq("id", invite.server_id).maybeSingle();
      const membership = await kit.getMembership(invite.server_id, userId);
      const rulesFields = membership && server ? kit.memberRulesFields(server, membership) : null;
      const { visible, access } = await accessFor({ serverId: invite.server_id, channel, userId, membership, rulesFields });

      if (out.newMember) {
        const [joiner, inviter] = await Promise.all([loadInviter(userId), loadInviter(invite.creator_id)]);
        void emitToChannelViewers(req.app.get("io"), invite.server_id, channel.id, "server:voice-link:joined", {
          serverId: invite.server_id,
          channelId: channel.id,
          user: { id: String(userId), name: joiner?.name || req.user?.username || "", avatarUrl: joiner?.avatarUrl || null },
          inviterName: inviter?.name || null,
          at: new Date().toISOString(),
        });
      }

      return res.status(out.status).json({
        ...out.body,
        channelId: visible ? channel.id : null,
        voice: {
          access,
          silent: silentOf(invite),
          channel: visible ? channelView(channel, { withId: true }) : null,
        },
      });
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error("[VOICE-LINK] join error:", err);
      return res.status(status).json({ ...errorFields(err), error: err.message || "Failed to join server.", code: err.code });
    }
  });

  return router;
}

module.exports = { createVoiceLinkRouter, _internals: { silentOf, missingColumn } };
