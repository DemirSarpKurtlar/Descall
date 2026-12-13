/* Hub root (03) + iPad side list + server search. */
import { useEffect, useMemo, useState } from "react";
import { Av, Field, Group, I, Nav, Row, Scroll, Sec, Sq, XBtn, Foot } from "./kit";
import { PageFrame, useHub } from "./hubCore";
import { serverHasPermission, serverIsOwner } from "../../../lib/serverPermissions";
import { channelIcon, channelLabel, countServerChannels, inviteActive, memberName, presenceOf } from "./hubData";
import { getServerMute, subscribeServerMutes } from "./serverMute";
import { useT } from "../../../context/LocaleContext";
import { isTextLikeChannel } from "../../../lib/channelPermissions";
import { openServerRulesFor, rulesLockedFor, serverRules } from "../../../lib/rulesScreening";
import { hasPendingOpen, requestOpenPanel } from "../../../lib/serverExpressionsPanel";
import { useToast } from "../../../context/ToastContext";
import { settingsGroupsFor } from "../../../lib/serverSettingsNav.js";
import { SERVER_MUTE_OPTIONS, serverMenuCaps, unreadChannelsOf } from "../../../lib/serverContextMenu";
import { openCreateServerEvent } from "../../../lib/serverEventsEntry.js";
import { copyServerId, editServerNickname, markServersRead, muteServer, unmuteServer } from "../serverMenuActions";
import { channelDisplayName, channelMatches, serverDisplayName } from "../../../lib/serverL10n.js";
import "../../../styles/server-menu-v2.css";

export function usePerms(server) {
  return useMemo(() => {
    const has = (k) => serverHasPermission(server, k);
    return {
      owner: serverIsOwner(server),
      guild: has("MANAGE_GUILD"),
      channels: has("MANAGE_CHANNELS"),
      roles: has("MANAGE_ROLES"),
      invites: has("CREATE_INSTANT_INVITE"),
      bans: has("BAN_MEMBERS"),
      audit: has("VIEW_AUDIT_LOG"),
      kick: has("KICK_MEMBERS"),
      moderate: has("MODERATE_MEMBERS"),
      nicks: has("MANAGE_NICKNAMES"),
      admin: has("ADMINISTRATOR"),
    };
  }, [server]);
}

export function levelLabel(level, s) {
  if (level === "mentions") return s.lvlMentions;
  if (level === "muted") return s.lvlNone;
  return s.lvlAll;
}

export function onlineCountOf(members, onlineUsers, me) {
  if (!Array.isArray(members)) return null;
  return members.filter((m) => {
    if (me?.id && String(m.userId) === String(me.id)) return true;
    const p = presenceOf(onlineUsers, m.userId);
    return p === "online" || p === "idle" || p === "dnd";
  }).length;
}

/** Hero: server mark, name, "128 üye · 23 çevrimiçi · 4 seste". */
export function HubHero({ size = 76 }) {
  const { server, data, deps, f } = useHub();
  const online = onlineCountOf(data.members, deps.onlineUsers, deps.me);
  const members = server?.memberCount || data.members?.length || 1;
  const voice = deps.voiceCount || 0;
  return (
    <div className="svh-hero">
      <Sq server={server} s={size} />
      <div className="n">{serverDisplayName(server)}</div>
      <div className="m">{online == null ? f("heroMetaNoOnline", { members, voice }) : f("heroMeta", { members, online, voice })}</div>
    </div>
  );
}

/** Routes opened from a hub row (older ids kept for links into the hub). */
export const HUB_TARGETS = {
  ov: { id: "ov" }, ch: { id: "ch" }, cm: { id: "cm" }, ru: { id: "ru" }, mb: { id: "mb" }, rl: { id: "rl" }, iv: { id: "iv" },
  bn: { id: "mod", tab: "bans" }, au: { id: "mod", tab: "audit" }, nt: { id: "nt" }, fd: { id: "fd" }, tr: { id: "tr" }, pub: { id: "pub" },
};

/** Hub route of a Server Settings page (lib/serverSettingsNav.js `hub`). */
export function hubRouteOf(page) {
  const h = page?.hub;
  if (!h || h.action) return null;
  return h.tab ? { id: h.route, tab: h.tab } : { id: h.route };
}

/** Opens the server emoji panel beside the chat (it lives there, not in the hub). */
function useOpenExpressions() {
  const hub = useHub();
  const { server, deps } = hub;
  return () => {
    const sid = server?.id;
    hub.close?.();
    if (!sid) return;
    requestOpenPanel(sid);
    // Nobody took it (phone channel list, a voice channel open): open the first text
    // channel; its chat takes the request when it mounts.
    window.setTimeout(() => {
      if (!hasPendingOpen(sid)) return;
      const first = (server?.channels || []).find((c) => isTextLikeChannel(c));
      if (first) deps.onSelectChannel?.(first);
    }, 60);
  };
}

/**
 * Server Settings list (server menu v2, draft A): the grouped pages of
 * lib/serverSettingsNav.js for this member, the same list as the desktop left menu.
 * iPhone = the "Ayarlar" page of the server sheet; iPad = the left column.
 */
export function HubRows({ sel, compact, firstSec = true }) {
  const hub = useHub();
  const { server, s, f, data, tablet } = hub;
  const t = useT();
  const openExpressions = useOpenExpressions();
  const groups = useMemo(() => settingsGroupsFor(server, "hub"), [server]);
  const rules = serverRules(server).length;
  const roleCount = Array.isArray(data.roles) ? data.roles.length : null;
  const activeInvites = Array.isArray(data.invites) ? data.invites.filter((i) => inviteActive(i)).length : null;
  const bans = Array.isArray(data.bans) ? data.bans.length : null;
  const valOf = (id) => {
    if (id === "ch") return String(countServerChannels(server));
    if (id === "cm") return server?.communityEnabled ? s.on : s.off;
    if (id === "dc") return server?.isPublic ? s.on : s.off;
    if (id === "ru") return rules ? f("rRulesVal", { n: rules }) : s.none;
    if (id === "va") return server?.vanitySlug ? `/s/${server.vanitySlug}` : null;
    if (id === "mb") return String(server?.memberCount || data.members?.length || 1);
    if (id === "rl") return roleCount == null ? null : String(roleCount);
    if (id === "iv") return activeInvites == null ? null : f("rInvitesVal", { n: activeInvites });
    if (id === "bn") return bans == null ? null : String(bans);
    return null;
  };
  const open = (page) => {
    if (page.hub?.action === "expressions") return openExpressions();
    if (page.hub?.action === "delete") return hub.deps.onDelete?.();
    const r = hubRouteOf(page);
    if (!r) return;
    if (tablet) hub.reset(r);
    else hub.push(r);
  };
  return (
    <>
      {groups.map((g, i) => (
        <div key={g.id} data-smv2-group={g.id}>
          <Sec first={firstSec && i === 0}>{g.label ? t(g.label) : ""}</Sec>
          <Group>
            {g.pages.map((p) => (p.group === "danger" ? (
              <Row key={p.id} t={t(p.label)} red={p.danger} blue={!p.danger} sel={sel === p.id} onClick={() => open(p)} />
            ) : (
              <Row key={p.id} ico={p.hubIcon} c={p.c || "gray"} t={t(p.label)} val={compact ? null : valOf(p.id)} chev sel={sel === p.id} onClick={() => open(p)} />
            )))}
          </Group>
        </div>
      ))}
    </>
  );
}

/** Small identity row on top of the settings list: mark, name, "1.327 üye · Sahip". */
function SettingsHead() {
  const { server } = useHub();
  const t = useT();
  const members = t("smv2.membersMeta", { n: server?.memberCount || 1 });
  return (
    <div className="smv2-sthead">
      <Sq server={server} s={44} />
      <div>
        <b>{serverDisplayName(server)}</b>
        <span>{serverIsOwner(server) ? t("smv2.settingsMeta", { members }) : members}</span>
      </div>
    </div>
  );
}

/** iPad left column (kit side()). */
export function HubSide({ sel }) {
  return (
    <>
      <Nav style={{ height: 18 }} />
      <Scroll><SettingsHead /><HubRows sel={sel} compact /></Scroll>
    </>
  );
}

/** iPhone "Sunucu Ayarları" page (pushed from the server sheet's Ayarlar button). */
export function SettingsListPage({ route }) {
  const t = useT();
  return (
    <PageFrame route={route} title={t("smv2.title")}>
      <SettingsHead />
      <HubRows firstSec={false} />
    </PageFrame>
  );
}

/** Live mute state of one server (same as pagesGeneral useServerMute; kept here to avoid an import cycle). */
function useMuteOf(serverId) {
  const [, tick] = useState(0);
  useEffect(() => subscribeServerMutes(() => tick((n) => n + 1)), []);
  return getServerMute(serverId);
}

/** Plain row icon of the server sheet (draft A: no colour tile, like Discord mobile). */
const Gi = ({ n }) => <span className="smv2-gi" aria-hidden="true"><I n={n} s={20} w={2} /></span>;

/**
 * iPhone server sheet (server menu v2, draft A): hero, round Davet et / Bildirimler /
 * Ayarlar / Ara, then the short list. Items and gates are the header menu's
 * (lib/serverContextMenu.js buildServerMenu / serverMenuCaps, platform "hub").
 */
export function RootPage() {
  const hub = useHub();
  const { s, server, deps, data } = hub;
  const t = useT();
  const { toast } = useToast();
  const caps = serverMenuCaps(server, { platform: "hub" });
  const mute = useMuteOf(server?.id);
  const ctx = { t, toast, me: deps.me, onServerUpdated: deps.onServerUpdated };
  const online = onlineCountOf(data.members, deps.onlineUsers, deps.me);
  const members = server?.memberCount || data.members?.length || 1;
  const unread = unreadChannelsOf(server, deps.channelUnread).length;
  const folder = (deps.serverFolders || []).find((x) => String(x.id) === String(deps.folderIdOf?.(server?.id) ?? server?.folderId));
  const nick = String(server?.nickname || "").trim();
  useEffect(() => { hub.load("members"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const muteRow = mute ? (
    <Row lead={<Gi n="bell" />} t={t("srvmenu.unmute")} val={t("smv2.muteValue")} onClick={() => unmuteServer(server, ctx)} />
  ) : (
    <Row lead={<Gi n="belloff" />} t={t("srvmenu.mute")} chev onClick={() => hub.push({
      id: "pick", title: t("srvmenu.mute"), value: null,
      options: SERVER_MUTE_OPTIONS.map((o) => ({ id: o.id, t: t(o.label) })),
      onPick: (id) => muteServer(server, id, ctx).then(() => true),
    })} />
  );

  return (
    <>
      <Nav right={<XBtn onClick={hub.close} label={s.close} />} />
      <Scroll>
        <div className="smv2-hero" data-testid="smv2-sheet">
          <Sq server={server} s={64} />
          <div className="smv2-hero-copy">
            <div className="n">{serverDisplayName(server)}</div>
            <div className="m">
              {online == null ? null : <><i className="smv2-dot is-on" />{t("smv2.online", { n: online })}</>}
              <i className="smv2-dot" />{t("smv2.membersMeta", { n: members })}
            </div>
          </div>
        </div>
        {serverIsOwner(server) ? <div className="smv2-chips"><span className="smv2-chip"><I n="crown" s={13} w={2} />{t("smv2.owner")}</span></div> : null}
        <div className="smv2-acts">
          <button type="button" className="smv2-act is-brand svh-tap" disabled={!caps.invite} onClick={() => hub.push({ id: "iv" })}>
            <span><I n="user" s={22} /></span>{t("smv2.qInvite")}
          </button>
          <button type="button" className="smv2-act svh-tap" onClick={() => hub.push({ id: "nt" })}>
            <span><I n={mute ? "belloff" : "bell"} s={22} /></span>{t("smv2.qNotif")}
          </button>
          {caps.settings ? (
            <button type="button" className="smv2-act svh-tap" data-testid="smv2-sheet-settings" onClick={() => hub.push({ id: "st" })}>
              <span><I n="gear" s={22} /></span>{t("smv2.qSettings")}
            </button>
          ) : null}
          <button type="button" className="smv2-act svh-tap" onClick={() => hub.push({ id: "search" })}>
            <span><I n="search" s={22} /></span>{t("smv2.qSearch")}
          </button>
        </div>
        <div className="smv2-root-list">
        <Group>
          <Row lead={<Gi n="read" />} t={t("srvmenu.markRead")} disabled={!unread} onClick={() => markServersRead([server], deps.channelUnread, ctx)} />
        </Group>
        {caps.manageChannels || caps.createEvent || caps.rules ? (
          <Group>
            {caps.manageChannels ? <Row lead={<Gi n="hash" />} t={t("srvmenu.createChannel")} onClick={() => hub.push({ id: "chCreate", defaultType: "text" })} /> : null}
            {caps.manageChannels ? <Row lead={<Gi n="folder" />} t={t("srvmenu.createCategory")} onClick={() => hub.push({ id: "catCreate" })} /> : null}
            {caps.createEvent ? <Row lead={<Gi n="cal" />} t={t("smv2.createEvent")} onClick={() => { hub.close(); openCreateServerEvent(server.id); }} /> : null}
            {/* Rules screening: managers edit them (Ayarlar › Kurallar), everyone else reads them. */}
            {caps.rules ? (
              <Row lead={<Gi n="book" />} t={t("rsc.menu")} val={String(serverRules(server).length)} chev
                onClick={() => {
                  if (serverHasPermission(server, "MANAGE_GUILD") && !rulesLockedFor(server)) { hub.push({ id: "ru" }); return; }
                  hub.close?.();
                  openServerRulesFor(server);
                }} />
            ) : null}
          </Group>
        ) : null}
        <Group>
          {caps.nickname ? <Row lead={<Gi n="pen" />} t={t("srvmenu.profile")} sub={nick ? t("smv2.nickSub", { name: nick }) : null} onClick={() => editServerNickname(server, ctx)} /> : null}
          <Row lead={<Gi n="folder" />} t={t("srvmenu.moveToFolder")} val={folder?.name || s.noFolder} chev onClick={() => hub.push({ id: "fd" })} />
          {muteRow}
        </Group>
        <Group>
          <Row lead={<Gi n="copy" />} t={t("srvmenu.copyId")} onClick={() => copyServerId(server, ctx)} />
          <Row lead={<Gi n="out" />} t={t("srvmenu.leave")} red onClick={() => deps.onLeave?.()} />
        </Group>
        </div>
      </Scroll>
    </>
  );
}

/** "Ara": channels and members of this server. */
export function SearchPage({ route }) {
  const hub = useHub();
  const { s, f, server, data, deps } = hub;
  const [q, setQ] = useState("");
  useEffect(() => { hub.load("members"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = q.trim().toLocaleLowerCase("tr");
  // Localized servers (draft C): found by the original and the translated name, shown translated.
  const channels = (server?.channels || []).filter((c) => c.type !== "category" && (!needle || channelMatches(c, needle))).slice(0, 30);
  const members = needle ? (data.members || []).filter((m) => [m.nickname, m.displayName, m.username].some((x) => x && String(x).toLocaleLowerCase("tr").includes(needle))).slice(0, 30) : [];
  return (
    <PageFrame route={route} title={s.qSearch}>
      <Field value={q} onChange={setQ} placeholder={f("searchInN", { n: server?.memberCount || data.members?.length || 1 })} icon="search" autoFocus style={{ margin: "2px 0 6px" }} />
      {channels.length ? <><Sec>{s.rChannels}</Sec><Group>{channels.map((c) => { const ic = channelIcon(c); return <Row key={c.id} ico={ic.n} c={ic.c} t={channelLabel({ ...c, name: channelDisplayName(c) })} chev onClick={() => { hub.close(); deps.onSelectChannel?.(c); }} />; })}</Group></> : null}
      {members.length ? <><Sec>{s.rMembers}</Sec><Group>{members.map((m) => <Row key={m.userId} av={<Av user={{ ...m, id: m.userId }} s={32} />} inset={58} t={memberName(m)} sub={`@${m.username}`} chev onClick={() => hub.push({ id: "member", userId: m.userId })} />)}</Group></> : null}
      {needle && !channels.length && !members.length ? <Foot>{s.noResults}</Foot> : null}
    </PageFrame>
  );
}
