#!/usr/bin/env node
"use strict";

/**
 * Create the official interest servers (content/interestServers.js) and their catalog rows
 * (public.interest_servers, supabase/migrations/20261212f_interest_servers.sql).
 *
 *   node backend/scripts/seedInterestServers.cjs            dry run: prints the plan, writes nothing
 *   node backend/scripts/seedInterestServers.cjs --apply    writes
 *   ... --only=help,music                                   only these keys
 *
 * Needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (service role) and the migration applied.
 *
 * Idempotent: a server is looked up by its stable key in interest_servers (never by a
 * hard-coded id). A key that already points at a live server only gets its catalog row
 * (tags, order, wave, min_age) and directory fields refreshed; nothing is created twice.
 * A half-finished earlier run (server created, catalog row missing) is picked up by the
 * owner + exact name and finished instead of creating a second server.
 *
 * Creation follows the normal server creation path (routes/servers.js POST /): servers row,
 * the owner's server_members row, then lib/serverTemplates.js seedServerFromTemplate (the
 * @everyone role with the default permissions, an "Ekip" moderator role, categories,
 * channels, topics, slow mode, read-only overrides), the SERVER_CREATE audit row. On top:
 * public + listed in the directory (category / language / description / tags), the welcome
 * channel, a pinned welcome message from the owner, and an abstract generated icon + banner
 * (lib/interestServers/art.mjs, never a game's logo) uploaded like any server icon
 * (routes/media.js uploadPublicImage: public media bucket, AVIF sibling).
 *
 * Owner: the account named `admin` (owner rule: official servers like Descall Topluluk).
 */

const path = require("path");
const { pathToFileURL } = require("url");

function parseArgs(argv) {
  const onlyArg = argv.find((a) => a.startsWith("--only="));
  return {
    apply: argv.includes("--apply"),
    only: onlyArg ? new Set(onlyArg.slice(7).split(",").map((s) => s.trim()).filter(Boolean)) : null,
  };
}

const { INTEREST_SERVERS, WELCOME_RULES } = require("../content/interestServers");

function log(...args) {
  console.log(...args);
}

/** "#hoş-geldin" in a welcome text -> "<#channelId>" (names cleaned like the channels were). */
function linkChannels(text, channels, cleanTextChannelName) {
  const byName = new Map(channels.filter((c) => c.type === "text").map((c) => [c.name, c.id]));
  return String(text || "").replace(/#([\p{L}\p{N}_-]+)/gu, (all, name) => {
    const id = byName.get(cleanTextChannelName(name));
    return id ? `<#${id}>` : all;
  });
}

/** Template for seedServerFromTemplate built from one content entry. */
function templateOf(entry, MOD_PERMS) {
  return {
    descriptionSeed: entry.description,
    rulesText: WELCOME_RULES,
    communityEnabled: true,
    verificationLevel: 1,
    roles: [{ name: "Ekip", color: 0x587af5, permissions: MOD_PERMS, hoist: true, mentionable: true }],
    categories: entry.categories.map((cat) => ({
      name: cat.name,
      channels: cat.channels.map((ch) => ({
        name: ch.name,
        type: ch.type,
        topic: ch.topic || undefined,
        slowmodeSeconds: ch.slowmodeSeconds,
        overrides: ch.readOnly ? [{ key: "@everyone", deny: ["SEND_MESSAGES"] }] : [],
      })),
    })),
  };
}

async function renderArt(art, entry) {
  const sharp = require("sharp");
  const icon = art.artSvg(entry.art, { size: 512, radius: 0, bleed: true, id: `isv-${entry.key}` });
  const banner = art.artSvg({ ...entry.art, wide: true }, { size: 960, radius: 0, bleed: true, id: `isvb-${entry.key}` });
  const iconPng = await sharp(Buffer.from(icon)).resize(512, 512).png().toBuffer();
  // Banner: the same art, cropped to 3:1 from the middle.
  const bannerPng = await sharp(Buffer.from(banner)).resize(960, 960).extract({ left: 0, top: 320, width: 960, height: 320 }).png().toBuffer();
  return { iconPng, bannerPng };
}

async function upload(buffer, folder, name) {
  const media = require("../routes/media");
  const file = { buffer, mimetype: "image/png", originalname: name, size: buffer.length };
  const { url } = await media._uploadPublicImage(file, folder, folder === "banners" ? "banner" : "image");
  return url;
}

async function main({ apply: APPLY = false, only: ONLY = null } = {}) {
  const supabase = require("../db/supabase");
  const { seedServerFromTemplate, cleanTextChannelName, MOD_PERMS } = require("../lib/serverTemplates");
  const art = await import(pathToFileURL(path.join(__dirname, "../lib/interestServers/art.mjs")).href);

  log(APPLY ? "Mode: APPLY (writes to the database)" : "Mode: dry run (nothing is written; add --apply)");

  const { error: probe } = await supabase.from("interest_servers").select("key").limit(1);
  if (probe) {
    throw new Error(`interest_servers is not readable; apply supabase/migrations/20261212f_interest_servers.sql first (${probe.message || probe.code})`);
  }

  const { data: owner, error: ownerErr } = await supabase.from("users").select("id, username").eq("username", "admin").maybeSingle();
  if (ownerErr || !owner) {
    throw new Error(`the owner account "admin" was not found ${ownerErr?.message || ""}`.trim());
  }
  log(`Owner: @${owner.username} (${owner.id})`);

  const entries = INTEREST_SERVERS.filter((e) => !ONLY || ONLY.has(e.key));
  const summary = [];

  for (const entry of entries) {
    const { data: row } = await supabase.from("interest_servers").select("key, server_id, active").eq("key", entry.key).maybeSingle();
    let serverId = row?.server_id || null;
    let server = null;
    if (serverId) {
      const { data } = await supabase.from("servers").select("id, name").eq("id", serverId).maybeSingle();
      server = data || null;
      if (!server) serverId = null;
    }
    if (!server) {
      // A half-finished earlier run: same owner, same exact name.
      const { data } = await supabase.from("servers").select("id, name").eq("owner_id", owner.id).eq("name", entry.name).limit(1);
      if (data && data[0]) {
        server = data[0];
        serverId = server.id;
      }
    }

    const catalogRow = {
      key: entry.key,
      server_id: serverId,
      tags: entry.tags,
      sort_order: entry.order,
      wave: entry.wave,
      min_age: entry.minAge,
      updated_at: new Date().toISOString(),
    };
    const directoryPatch = {
      is_public: true,
      listed_in_directory: true,
      directory_category: entry.directoryCategory,
      directory_language: "tr",
      directory_description: entry.description.slice(0, 300),
      directory_tags: entry.tags.map((t) => t.replace(/^[a-z]+:/, "")).slice(0, 5),
    };

    if (server) {
      log(`[${entry.key}] exists: ${server.name} (${server.id}) -> refresh catalog row${row ? "" : " (new row)"} and directory fields`);
      summary.push({ key: entry.key, action: "refresh", serverId });
      if (!APPLY) continue;
      const { error: upErr } = await supabase.from("interest_servers").upsert(row ? catalogRow : { ...catalogRow, active: true }, { onConflict: "key" });
      if (upErr) throw upErr;
      const { error: dirErr } = await supabase.from("servers").update(directoryPatch).eq("id", serverId);
      if (dirErr) console.warn(`[${entry.key}] directory fields skipped:`, dirErr.message);
      continue;
    }

    const channelCount = entry.categories.reduce((n, c) => n + c.channels.length, 0);
    log(`[${entry.key}] create: ${entry.name} (${entry.categories.length} categories, ${channelCount} channels${entry.minAge ? `, ${entry.minAge}+` : ""})`);
    summary.push({ key: entry.key, action: "create" });
    if (!APPLY) continue;

    const { data: created, error: sErr } = await supabase
      .from("servers")
      .insert({ name: entry.name, description: entry.description, owner_id: owner.id, is_public: false })
      .select("*")
      .single();
    if (sErr) throw sErr;
    serverId = created.id;
    const dropServer = async (id) => {
      await supabase.from("servers").delete().eq("id", id);
    };

    const { count: pos } = await supabase.from("server_members").select("server_id", { count: "exact", head: true }).eq("user_id", owner.id);
    const { error: mErr } = await supabase.from("server_members").insert({ server_id: serverId, user_id: owner.id, list_position: pos || 0 });
    if (mErr) {
      await dropServer(serverId);
      throw mErr;
    }

    const seeded = await seedServerFromTemplate(supabase, { serverId, template: templateOf(entry, MOD_PERMS), deleteServerCascade: dropServer });
    const channels = seeded.channels || [];

    // Welcome channel + pinned welcome message from the owner.
    const welcomeDef = entry.categories.flatMap((c) => c.channels).find((c) => c.welcome);
    const welcomeChannel = welcomeDef ? channels.find((c) => c.type === "text" && c.name === cleanTextChannelName(welcomeDef.name)) : null;
    const patch = { ...directoryPatch };
    if (welcomeChannel) patch.welcome_channel_id = welcomeChannel.id;

    // Icon + banner: abstract art, uploaded like a server icon.
    try {
      const { iconPng, bannerPng } = await renderArt(art, entry);
      patch.icon_url = await upload(iconPng, "images", `${entry.key}-icon.png`);
      patch.banner_url = await upload(bannerPng, "banners", `${entry.key}-banner.png`);
    } catch (err) {
      console.warn(`[${entry.key}] icon upload failed (the server keeps its initials):`, err?.message || err);
    }

    const { error: pErr } = await supabase.from("servers").update(patch).eq("id", serverId);
    if (pErr) {
      // Older databases without a directory column: keep the rest.
      console.warn(`[${entry.key}] server patch failed, retrying without directory fields:`, pErr.message);
      const { icon_url, banner_url, welcome_channel_id } = patch;
      await supabase.from("servers").update({ is_public: true, icon_url, banner_url, welcome_channel_id }).eq("id", serverId);
    }

    if (welcomeChannel && entry.welcome) {
      const at = new Date().toISOString();
      const { error: wErr } = await supabase.from("server_messages").insert({
        server_id: serverId,
        channel_id: welcomeChannel.id,
        sender_id: owner.id,
        content: linkChannels(entry.welcome, channels, cleanTextChannelName),
        pinned_at: at,
        pinned_by: owner.id,
      });
      if (wErr) console.warn(`[${entry.key}] welcome message skipped:`, wErr.message);
    }

    await supabase.from("server_audit_logs").insert({
      server_id: serverId,
      actor_id: owner.id,
      action: "SERVER_CREATE",
      target_type: "server",
      target_id: String(serverId),
      changes: { name: entry.name, via: "interest_servers_seed", key: entry.key },
      reason: null,
    });

    const { error: cErr } = await supabase.from("interest_servers").upsert({ ...catalogRow, server_id: serverId, active: true }, { onConflict: "key" });
    if (cErr) throw cErr;
    log(`[${entry.key}] created ${serverId} (${channels.length} channels)`);
    summary[summary.length - 1].serverId = serverId;
  }

  log("");
  log(`${summary.filter((s) => s.action === "create").length} to create, ${summary.filter((s) => s.action === "refresh").length} to refresh${APPLY ? " (done)" : " (dry run)"}.`);
  if (!APPLY) log("Run again with --apply to write.");
  return summary;
}

module.exports = { linkChannels, templateOf, main, parseArgs };

if (require.main === module) {
  main(parseArgs(process.argv.slice(2))).then(
    () => process.exit(0),
    (err) => {
      console.error("seedInterestServers failed:", err?.message || err);
      process.exit(1);
    }
  );
}
