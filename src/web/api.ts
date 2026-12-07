import { DiscordAPIError } from "@discordjs/rest";
import { ChannelType } from "discord-api-types/v10";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { knownTimeZone, sql } from "../db.js";
import { canManageGuild, channelPermissions, has, highestRolePosition, memberPermissions, P, REQUIRED_PERMISSIONS } from "../discord/permissions.js";
import * as discord from "../discord/rest.js";
import * as service from "../panels/service.js";
import * as store from "../panels/store.js";
import { langOf, tx, type Lang, type Text } from "../i18n.js";
import { UserError, type Button, type Code, type Panel } from "../panels/types.js";
import { canAccessGuild, endAllSessions, isOwner, requireSession, type AppEnv } from "./auth.js";
import { logError } from "../log.js";

export const api = new Hono<AppEnv>();
api.use("*", requireSession);

// Writes per user and minute: each one may call Discord or store an image.
const WRITES_PER_MINUTE = 60;
const writes = new Map<string, number[]>();

/** Tests only. */
export const clearWriteLimits = () => writes.clear();

api.use("*", async (c, next) => {
  if (c.req.method === "GET") return next();
  const now = Date.now();
  if (writes.size > 10_000) for (const [k, at] of writes) if (now - at[at.length - 1]! > 60_000) writes.delete(k);
  const user = c.get("session").user_id;
  const recent = (writes.get(user) ?? []).filter((at) => now - at < 60_000);
  if (recent.length >= WRITES_PER_MINUTE) {
    const fr = requestLang(c) === "fr";
    return c.json({ error: fr ? "Trop de modifications d'affilée, réessaie dans une minute." : "Too many changes in a row, try again in a minute." }, 429, {
      "retry-after": String(Math.ceil((recent[0]! + 60_000 - now) / 1000)),
    });
  }
  recent.push(now);
  writes.set(user, recent);
  return next();
});

/** The web UI sends X-Lang; other clients fall back to Accept-Language. */
const requestLang = (c: Context): Lang => langOf(c.req.header("X-Lang") ?? c.req.header("Accept-Language"));
/** The browser's time zone, so stats days match the viewer's calendar. */
const requestTimeZone = (c: Context) => knownTimeZone(c.req.header("X-Time-Zone"));

api.onError((err, c) => {
  const lang = requestLang(c);
  if (err instanceof UserError) return c.json({ error: err.in(lang), ...(err.link ? { fix: { url: err.link.url, label: err.link.label[lang] } } : {}) }, 400);
  if (err instanceof HttpError) return c.json({ error: err.text[lang] }, err.status);
  if (err instanceof DiscordAPIError) {
    logError("Discord API error", err);
    return c.json({ error: `${lang === "fr" ? "Discord a refusé" : "Discord refused"}: ${err.message}` }, 502);
  }
  logError("API error", err);
  return c.json({ error: lang === "fr" ? "Erreur interne." : "Internal error." }, 500);
});

class HttpError extends Error {
  constructor(
    public status: 403 | 404,
    public text: Text,
  ) {
    super(text.en);
  }
}

// ---------- Helpers ----------

async function guildAccess(c: Context<AppEnv>, guildId: string): Promise<void> {
  if (!canAccessGuild(c.get("session"), guildId)) throw new HttpError(403, tx("You don't manage this server.", "Tu ne gères pas ce serveur."));
  const present = (await discord.botGuilds()).some((g) => g.id === guildId);
  if (!present) throw new HttpError(404, tx("The bot isn't on this server.", "Le bot n'est pas sur ce serveur."));
}

async function buttonAccess(c: Context<AppEnv>): Promise<Button> {
  const button = await store.getButton(c.req.param("id") ?? "");
  if (!button) throw new HttpError(404, tx("Button not found.", "Bouton introuvable."));
  await guildAccess(c, button.guild_id);
  return button;
}

async function codeAccess(c: Context<AppEnv>): Promise<Code> {
  const code = await store.getCode(c.req.param("id") ?? "");
  if (!code) throw new HttpError(404, tx("Code not found.", "Code introuvable."));
  await guildAccess(c, code.guild_id);
  return code;
}

async function panelAccess(c: Context<AppEnv>): Promise<Panel> {
  const panel = await store.getPanel(c.req.param("id") ?? "");
  if (!panel) throw new HttpError(404, tx("Panel not found.", "Panneau introuvable."));
  await guildAccess(c, panel.guild_id);
  return panel;
}

/**
 * Export and erasure of a server's data, also possible once the bot left (then judged on the
 * session's server list). Erasing takes the owner or an Administrator.
 */
async function guildDataAccess(c: Context<AppEnv>, guildId: string): Promise<{ present: boolean; admin: boolean }> {
  if (!/^\d+$/.test(guildId)) throw new HttpError(404, tx("Server not found.", "Serveur introuvable."));
  const s = c.get("session");
  if (!canAccessGuild(s, guildId)) throw new HttpError(403, tx("You don't manage this server.", "Tu ne gères pas ce serveur."));
  const present = (await discord.botGuilds()).some((g) => g.id === guildId);
  if (present) return { present, admin: await service.isGuildAdmin(guildId, actorOf(c)) };
  const g = s.guilds.find((x) => x.id === guildId);
  return { present, admin: isOwner(s) || !!g?.owner || (!!g && has(BigInt(g.permissions), P.Administrator)) };
}

function publicPanel(panel: Panel) {
  const { webhook_token, ...rest } = panel;
  return rest;
}

function publicCode<T extends Code>(code: T) {
  const { password_hash, password_enc, ...rest } = code;
  return { ...rest, code_readable: !!password_enc };
}

const actorOf = (c: Context<AppEnv>): service.Actor => {
  const s = c.get("session");
  return { id: s.user_id, bypass: isOwner(s) };
};

type Body = Record<string, unknown>;
const str = (b: Body, k: string) => (typeof b[k] === "string" ? (b[k] as string) : undefined);
const nullableId = (b: Body, k: string) => {
  const v = b[k];
  return typeof v === "string" && /^\d+$/.test(v) ? v : null;
};
const num = (b: Body, k: string) => (typeof b[k] === "number" ? (b[k] as number) : undefined);
const bool = (b: Body, k: string) => (typeof b[k] === "boolean" ? (b[k] as boolean) : undefined);

function buttonInput(b: Body): service.ButtonInput {
  return {
    label: str(b, "label") ?? "",
    emoji: "emoji" in b ? (str(b, "emoji") ?? null) : undefined,
    style: num(b, "style"),
    description: str(b, "description"),
    enabled: bool(b, "enabled"),
    caseSensitive: bool(b, "caseSensitive"),
    maxAttempts: num(b, "maxAttempts"),
    cooldownSeconds: num(b, "cooldownSeconds"),
  };
}

function codeInput(b: Body): service.CodeInput {
  return {
    name: "name" in b ? (str(b, "name") ?? null) : undefined,
    password: str(b, "password"),
    roleId: nullableId(b, "roleId"),
    announceChannelId: "announceChannelId" in b ? nullableId(b, "announceChannelId") : undefined,
    welcomeMessage: "welcomeMessage" in b ? (str(b, "welcomeMessage") ?? null) : undefined,
  };
}

function panelInput(b: Body): service.PanelInput {
  const channelId = nullableId(b, "channelId");
  if (!channelId) throw new UserError(tx("Pick the panel's channel.", "Choisis le salon du panneau."));
  return {
    channelId,
    title: str(b, "title") ?? "",
    description: str(b, "description"),
    color: num(b, "color"),
    image: "image" in b ? (str(b, "image") ?? null) : undefined,
    botAvatar: "botAvatar" in b ? (str(b, "botAvatar") ?? null) : undefined,
    botName: "botName" in b ? (str(b, "botName") ?? null) : undefined,
  };
}

async function json(c: Context): Promise<Body> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError(tx("Invalid request.", "Requête invalide."));
  return body as Body;
}

// ---------- Routes ----------

api.get("/me", (c) => {
  const s = c.get("session");
  return c.json({ user: { id: s.user_id, username: s.username, avatar: s.avatar }, owner: isOwner(s), csrf: s.csrf });
});

// Self-service access, export and erasure (GDPR articles 15, 17 and 20).
api.get("/me/data", async (c) => {
  const s = c.get("session");
  const [sessions, events] = await Promise.all([
    sql<{ expires_at: Date; guilds_fetched_at: Date; guilds: unknown }[]>`
      select expires_at, guilds_fetched_at, guilds from sessions where user_id = ${s.user_id} and expires_at > now() order by expires_at desc`,
    store.userEvents(s.user_id),
  ]);
  return c.json({ exported_at: new Date(), user: { id: s.user_id, username: s.username, avatar: s.avatar }, sessions, events });
});

// Failures stay until the purge (a day at most): erasing them would lift a lockout.
api.delete("/me/data", async (c) => {
  await endAllSessions(c, c.get("session").user_id);
  return c.json({ ok: true });
});

api.get("/guilds", async (c) => {
  const s = c.get("session");
  if (c.req.query("refresh")) discord.refreshBotGuilds();
  const botGuilds = await discord.botGuilds();
  const present = new Set(botGuilds.map((g) => g.id));
  const counts = new Map(
    (await sql<{ guild_id: string; n: number }[]>`select guild_id, count(*)::int as n from buttons group by guild_id`).map((r) => [r.guild_id, r.n]),
  );
  const stored = new Set((await sql<{ id: string }[]>`select id from guilds`).map((r) => r.id));
  const mine = s.guilds
    .filter((g) => g.owner || canManageGuild(g.permissions))
    .map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
      botPresent: present.has(g.id),
      buttons: counts.get(g.id) ?? 0,
      // Bot gone but data left: offered for export and erasure on the home page.
      leftData: !present.has(g.id) && stored.has(g.id),
      admin: isOwner(s) || g.owner || has(BigInt(g.permissions), P.Administrator),
    }));
  const others = isOwner(s)
    ? botGuilds
        .filter((g) => !mine.some((m) => m.id === g.id))
        .map((g) => ({ id: g.id, name: g.name, icon: g.icon, botPresent: true, buttons: counts.get(g.id) ?? 0 }))
    : [];
  const sort = (a: { botPresent: boolean; name: string }, b: { botPresent: boolean; name: string }) =>
    Number(b.botPresent) - Number(a.botPresent) || a.name.localeCompare(b.name, "fr");
  return c.json({ mine: mine.sort(sort), others: others.sort(sort) });
});

api.get("/guilds/:gid/export", async (c) => {
  const guildId = c.req.param("gid");
  const { present, admin } = await guildDataAccess(c, guildId);
  if (!present && !admin) throw new HttpError(403, tx("Only the owner or an administrator can export this server's data.", "Seul le propriétaire ou un admin peut exporter les données de ce serveur."));
  const allowed = present ? await service.codeAccess(guildId, actorOf(c)) : async () => true;
  const [guild, panels, buttons, codes, events] = await Promise.all([
    sql`select id, name, icon, log_channel_id, language, created_at, updated_at from guilds where id = ${guildId}`,
    store.guildPanels(guildId),
    store.guildButtons(guildId),
    store.guildCodes(guildId),
    sql`select e.button_id, e.code_id, e.kind, e.created_at from events e join buttons b on b.id = e.button_id
        where b.guild_id = ${guildId} order by e.created_at`,
  ]);
  return c.json({
    exported_at: new Date(),
    guild: guild[0] ?? { id: guildId },
    panels: panels.map(publicPanel),
    buttons: buttons.map(({ fails_24h, ...b }) => b),
    codes: await Promise.all(codes.map(async (x) => ({ ...publicCode(x), code: (await allowed(x)) ? service.readCode(x) : null }))),
    events,
  });
});

api.delete("/guilds/:gid/data", async (c) => {
  const guildId = c.req.param("gid");
  const { present, admin } = await guildDataAccess(c, guildId);
  if (!admin) throw new HttpError(403, tx("Only the owner or an administrator can delete this server's data.", "Seul le propriétaire ou un admin peut supprimer les données de ce serveur."));
  await service.eraseGuild(guildId, actorOf(c), present);
  return c.json({ ok: true });
});

api.get("/guilds/:gid", async (c) => {
  const guildId = c.req.param("gid");
  if (!/^\d+$/.test(guildId)) throw new HttpError(404, tx("Server not found.", "Serveur introuvable."));
  await guildAccess(c, guildId);
  // Back from re-authorizing Lockroom: its role and permissions just changed.
  if (c.req.query("refresh")) discord.invalidateGuild(guildId);
  const [g, channels, roles, me, canView] = await Promise.all([
    discord.guild(guildId),
    discord.guildChannels(guildId),
    discord.guildRoles(guildId),
    discord.botMember(guildId),
    service.actorCanView(guildId, actorOf(c)),
  ]);
  await store.upsertGuild(guildId, g.name, g.icon);
  const perms = memberPermissions(g, roles, me);
  const top = highestRolePosition(roles, me);
  const [settings, panels, buttons, codes] = await Promise.all([
    store.guildSettings(guildId),
    store.guildPanels(guildId),
    store.guildButtons(guildId),
    store.guildCodes(guildId),
  ]);

  return c.json({
    guild: { id: g.id, name: g.name, icon: g.icon, lang: settings.language ?? langOf(g.preferred_locale) },
    bot: {
      manageRoles: has(perms, P.ManageRoles),
      topRolePosition: top,
      nick: me.nick ?? null,
      username: me.user.global_name ?? me.user.username,
      avatarUrl: discord.memberAvatarUrl(guildId, me),
      customAvatar: !!me.avatar,
      missing: REQUIRED_PERMISSIONS.filter((p) => !has(perms, p.flag)).map((p) => p[requestLang(c)]),
      inviteUrl: service.inviteUrl(guildId),
    },
    channels: channels
      .filter((ch) => (ch.type === ChannelType.GuildCategory || service.PANEL_CHANNEL_TYPES.includes(ch.type)) && canView(ch))
      .map((ch) => {
        const cp = channelPermissions(g, roles, me, ch);
        return {
          id: ch.id,
          name: "name" in ch ? ch.name : "",
          type: ch.type,
          parentId: "parent_id" in ch ? (ch.parent_id ?? null) : null,
          position: "position" in ch ? ch.position : 0,
          canPost: has(cp, P.ViewChannel) && has(cp, P.SendMessages) && service.PANEL_CHANNEL_TYPES.includes(ch.type),
          canWebhook: has(cp, P.ManageWebhooks),
        };
      }),
    roles: roles
      .filter((r) => r.id !== guildId)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position, assignable: !r.managed && r.position < top })),
    // Custom emoji the bot can post on this server, for the dashboard's emoji picker.
    emojis: (g.emojis ?? [])
      .filter((e) => e.id && e.name && e.available !== false)
      .map((e) => ({ id: e.id!, name: e.name!, animated: !!e.animated })),
    settings,
    panels: panels.map(publicPanel),
    buttons: buttons.map((b) => ({ ...b, codes: codes.filter((x) => x.button_id === b.id).map(publicCode) })),
  });
});

// Room for a 4 MB image in base64.
const imageBody = bodyLimit({ maxSize: 6 * 1024 * 1024, onError: (c) => c.json({ error: "Request too large." }, 413) });

api.patch("/guilds/:gid/settings", imageBody, async (c) => {
  const guildId = c.req.param("gid");
  await guildAccess(c, guildId);
  const b = await json(c);
  await service.updateGuildSettings(guildId, {
    logChannelId: "logChannelId" in b ? nullableId(b, "logChannelId") : undefined,
    botName: "botName" in b ? (str(b, "botName") ?? null) : undefined,
    botAvatar: "botAvatar" in b ? (str(b, "botAvatar") ?? null) : undefined,
    language: "language" in b ? (b.language === "en" || b.language === "fr" ? b.language : null) : undefined,
  }, actorOf(c));
  return c.json({ ok: true });
});

api.post("/guilds/:gid/roles", async (c) => {
  const guildId = c.req.param("gid");
  await guildAccess(c, guildId);
  const role = await service.createRole(guildId, str(await json(c), "name") ?? "", actorOf(c));
  return c.json({ role: { id: role.id, name: role.name, color: role.color, position: role.position, assignable: true } });
});

api.post("/guilds/:gid/panels", imageBody, async (c) => {
  const guildId = c.req.param("gid");
  await guildAccess(c, guildId);
  await store.upsertGuild(guildId);
  const panel = await service.createPanel(guildId, panelInput(await json(c)), actorOf(c));
  return c.json({ panel: publicPanel(panel) });
});

function nullableUuid(v: unknown): string | null {
  return typeof v === "string" && store.isUuid(v) ? v : null;
}

api.patch("/panels/:id", imageBody, async (c) => {
  const panel = await panelAccess(c);
  const updated = await service.updatePanel(panel, panelInput(await json(c)), actorOf(c));
  return c.json({ panel: publicPanel(updated) });
});

api.post("/panels/:id/republish", async (c) => {
  const panel = await panelAccess(c);
  const b = await c.req.json().catch(() => ({}));
  const updated = await service.publishPanel(panel.id, { repost: (b as Body).repost === true, force: true });
  return c.json({ panel: publicPanel(updated) });
});

api.post("/panels/:id/order", async (c) => {
  const panel = await panelAccess(c);
  const b = await json(c);
  const ids = Array.isArray(b.buttonIds) ? b.buttonIds.filter((x): x is string => typeof x === "string") : [];
  await service.reorderButtons(panel, ids);
  return c.json({ ok: true });
});

api.delete("/panels/:id", async (c) => {
  const panel = await panelAccess(c);
  await service.deletePanel(panel, actorOf(c));
  return c.json({ ok: true });
});

api.post("/panels/:id/buttons", async (c) => {
  const panel = await panelAccess(c);
  const b = await json(c);
  const button = await service.createButton(panel, buttonInput((b.button ?? {}) as Body), codeInput((b.code ?? {}) as Body), actorOf(c));
  return c.json({ button });
});

api.get("/buttons/:id", async (c) => {
  const button = await buttonAccess(c);
  const [codes, events, allowed] = await Promise.all([store.buttonCodes(button.id), store.buttonEvents(button.id, 100), service.codeAccess(button.guild_id, actorOf(c))]);
  // Codes for a role or channel above the manager's own permissions stay hidden.
  const withHolders = await Promise.all(
    codes.map(async (x) => {
      const locked = !(await allowed(x));
      return { ...publicCode(x), code: locked ? null : service.readCode(x), locked };
    }),
  );
  return c.json({ button, codes: withHolders, events });
});

api.patch("/buttons/:id", async (c) => {
  const button = await buttonAccess(c);
  const updated = await service.updateButton(button, buttonInput(await json(c)), actorOf(c));
  return c.json({ button: updated });
});

api.delete("/buttons/:id", async (c) => {
  const button = await buttonAccess(c);
  await service.deleteButton(button, actorOf(c));
  return c.json({ ok: true });
});

api.post("/buttons/:id/codes", async (c) => {
  const button = await buttonAccess(c);
  const code = await service.createCode(button, codeInput(await json(c)), actorOf(c));
  return c.json({ code: publicCode(code) });
});

api.patch("/codes/:id", async (c) => {
  const code = await codeAccess(c);
  const updated = await service.updateCode(code, codeInput(await json(c)), actorOf(c));
  return c.json({ code: publicCode(updated) });
});

api.delete("/codes/:id", async (c) => {
  const code = await codeAccess(c);
  await service.deleteCode(code, actorOf(c));
  return c.json({ ok: true });
});

api.get("/guilds/:gid/stats", async (c) => {
  const guildId = c.req.param("gid");
  await guildAccess(c, guildId);
  const scope = { guildId };
  const timeZone = await requestTimeZone(c);
  const [stats, daily, buttons] = await Promise.all([store.stats(scope), store.daily(scope, 30, timeZone), store.buttonStats(scope)]);
  return c.json({ stats, daily, buttons });
});

api.get("/panels/:id/stats", async (c) => {
  const panel = await panelAccess(c);
  const scope = { panelId: panel.id };
  const timeZone = await requestTimeZone(c);
  const [stats, daily, buttons] = await Promise.all([store.stats(scope), store.daily(scope, 30, timeZone), store.buttonStats(scope)]);
  return c.json({ stats, daily, buttons });
});

api.get("/buttons/:id/stats", async (c) => {
  const button = await buttonAccess(c);
  const scope = { buttonId: button.id };
  const timeZone = await requestTimeZone(c);
  const [stats, daily, codes] = await Promise.all([store.stats(scope), store.daily(scope, 30, timeZone), store.codeStats(button.id)]);
  return c.json({ stats, daily, codes });
});

api.get("/admin/overview", async (c) => {
  if (!isOwner(c.get("session"))) throw new HttpError(403, tx("Bot owners only.", "Réservé aux propriétaires du bot."));
  const botGuilds = await discord.botGuilds();
  const [totals] = await sql<{ buttons: number; panels: number; unlocks: number; fails_24h: number; unlocks_24h: number }[]>`
    select
      (select count(*)::int from buttons) as buttons,
      (select count(*)::int from panels) as panels,
      (select count(*)::int from events where kind = 'unlock') as unlocks,
      (select count(*)::int from events where kind = 'unlock' and created_at > now() - interval '1 day') as unlocks_24h,
      (select count(*)::int from events where kind = 'fail' and created_at > now() - interval '1 day') as fails_24h`;
  const perGuild = await sql<{ guild_id: string; buttons: number; unlocks: number; last_activity: Date | null }[]>`
    select b.guild_id, count(distinct b.id)::int as buttons,
      count(e.id) filter (where e.kind = 'unlock')::int as unlocks, max(e.created_at) as last_activity
    from buttons b left join events e on e.button_id = b.id group by b.guild_id`;
  const byId = new Map(perGuild.map((r) => [r.guild_id, r]));
  const timeZone = await requestTimeZone(c);
  const daily = await sql<{ day: string; unlocks: number; fails: number }[]>`
    select to_char(d, 'YYYY-MM-DD') as day,
      count(e.id) filter (where e.kind = 'unlock')::int as unlocks,
      count(e.id) filter (where e.kind = 'fail')::int as fails
    from (select coalesce(${timeZone}::text, current_setting('TimeZone')) as tz) z
    cross join lateral generate_series(((now() at time zone z.tz)::date - 29)::timestamp, (now() at time zone z.tz)::date::timestamp, interval '1 day') d
    left join events e on e.created_at >= (d at time zone z.tz) and e.created_at < ((d + interval '1 day') at time zone z.tz)
    group by d order by d`;
  return c.json({
    totals: { ...totals, guilds: botGuilds.length },
    daily,
    guilds: botGuilds
      .map((g) => ({ id: g.id, name: g.name, icon: g.icon, ...(byId.get(g.id) ?? { buttons: 0, unlocks: 0, last_activity: null }) }))
      .sort((a, b) => b.unlocks - a.unlocks || a.name.localeCompare(b.name)),
  });
});
