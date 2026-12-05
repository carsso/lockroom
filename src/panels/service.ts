import {
  ChannelType,
  ComponentType,
  MessageFlags,
  OverwriteType,
  Routes,
  type APIChannel,
  type APIGuildMember,
  type APIMessage,
  type APIRole,
  type APIWebhook,
} from "discord-api-types/v10";
import { config } from "../config.js";
import { sql } from "../db.js";
import { COLORS, renderPanel } from "../discord/components.js";
import { channelPermissions, has, highestRolePosition, memberPermissions, P } from "../discord/permissions.js";
import { apiErrorCode, botMember, botUserId, guild, guildChannels, guildRoles, invalidate, memberAvatarUrl, rest } from "../discord/rest.js";
import { langOf, tr, tx, type Lang, type Text } from "../i18n.js";
import { checkLegacyHash, codesMatch, decryptCode, encryptCode } from "./password.js";
import * as store from "./store.js";
import { DEFAULT_COLOR, MAX_BUTTONS_PER_PANEL, MAX_CODES_PER_BUTTON, UserError, type Button, type Code, type Panel } from "./types.js";
import { logError } from "../log.js";

export const PROTECTABLE_CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
];
export const PANEL_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice];

export interface PanelInput {
  channelId: string;
  title: string;
  description?: string;
  color?: number;
  imageUrl?: string | null;
  /** Name the panel is posted under; null for the bot's own name, undefined keeps it. */
  botName?: string | null;
}

/** Fields left undefined keep their current value on update. */
export interface ButtonInput {
  label: string;
  emoji?: string | null;
  style?: number;
  description?: string;
  enabled?: boolean;
  caseSensitive?: boolean;
  maxAttempts?: number;
  cooldownSeconds?: number;
}

/** Fields left undefined keep their current value on update. */
export interface CodeInput {
  name?: string | null;
  password?: string;
  /** null on create: Lockroom creates a role named after the code or the button. */
  roleId?: string | null;
  channelId?: string | null;
  managePermissions?: boolean;
  welcomeMessage?: string | null;
  announceUnlocks?: boolean;
}

/** Who is configuring. Bot owners (OWNER_IDS) bypass the role hierarchy check. */
export interface Actor {
  id: string;
  bypass?: boolean;
}

// ---------- Secret codes ----------

export const encrypt = (code: string) => encryptCode(code, config.encryptionKey);

/** The code in clear, or null for codes stored with the old one-way hash. */
export function readCode(code: Code): string | null {
  if (!code.password_enc) return null;
  try {
    return decryptCode(code.password_enc, config.encryptionKey);
  } catch (err) {
    logError(`Cannot decrypt code ${code.id}`, err);
    return null;
  }
}

/** Codes of the button matching what the member typed (several codes may match). */
export async function matchingCodes(button: Button, codes: Code[], input: string): Promise<Code[]> {
  const out: Code[] = [];
  for (const code of codes) {
    const clear = readCode(code);
    const ok =
      clear !== null
        ? codesMatch(input, clear, button.case_sensitive)
        : !!code.password_hash && (await checkLegacyHash(input, code.password_hash, button.case_sensitive));
    if (ok) out.push(code);
  }
  return out;
}

// ---------- Validation ----------

function clean(s: string | null | undefined, max: number): string | null {
  const v = (s ?? "").trim();
  return v ? v.slice(0, max) : null;
}

function clamp(n: number | undefined, min: number, max: number, fallback: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n!))) : fallback;
}

function validImageUrl(url: string | null): string | null {
  if (!url) return null;
  if (!/^https:\/\/\S+$/.test(url)) throw new UserError(tx("The image must be an https:// URL.", "L'image doit être une adresse https://."));
  return url;
}

async function channelInGuild(guildId: string, channelId: string): Promise<APIChannel> {
  const channel = (await guildChannels(guildId)).find((c) => c.id === channelId);
  if (!channel) throw new UserError(tx("This channel doesn't exist (or I can't see it).", "Ce salon n'existe pas (ou je ne le vois pas)."));
  return channel;
}

/** Re-authorizing an installed bot updates its role with the permissions it now asks for. */
export const inviteUrl = (guildId: string) => `${config.publicUrl}/auth/invite?guild_id=${guildId}`;

const fixPermissions = (guildId: string) => ({ url: inviteUrl(guildId), label: tx("Update Lockroom's permissions", "Mettre à jour les permissions") });

function missingPermission(guildId: string, name: Text, channelId?: string): UserError {
  const where = channelId ? { en: ` in <#${channelId}>`, fr: ` dans <#${channelId}>` } : { en: "", fr: "" };
  return new UserError(
    tx(`I'm missing the ${name.en} permission${where.en}.`, `Il me manque la permission « ${name.fr} »${where.fr}.`),
    fixPermissions(guildId),
  );
}

async function botContext(guildId: string) {
  const [g, roles, me] = await Promise.all([guild(guildId), guildRoles(guildId), botMember(guildId)]);
  return { g, roles, me, perms: memberPermissions(g, roles, me), top: highestRolePosition(roles, me) };
}

/** What the actor may do through Lockroom, from their own Discord permissions. */
interface Authority {
  all: boolean;
  perms: bigint;
  top: number;
  member: APIGuildMember | null;
}

async function authority(guildId: string, actor: Actor): Promise<Authority> {
  const none = { perms: 0n, top: 0, member: null };
  if (actor.bypass) return { all: true, ...none };
  const { g, roles } = await botContext(guildId);
  if (g.owner_id === actor.id) return { all: true, ...none };
  const member = (await rest.get(Routes.guildMember(guildId, actor.id)).catch(() => null)) as APIGuildMember | null;
  if (!member) return { all: false, ...none };
  const perms = memberPermissions(g, roles, member);
  return { all: (perms & P.Administrator) === P.Administrator, perms, top: highestRolePosition(roles, member), member };
}

const mayGrant = (a: Authority, role: APIRole) => a.all || (has(a.perms, P.ManageRoles) && a.top > role.position);

async function mayEditChannel(guildId: string, a: Authority, channel: APIChannel): Promise<boolean> {
  if (a.all) return true;
  if (!a.member) return false;
  const { g, roles } = await botContext(guildId);
  const perms = channelPermissions(g, roles, a.member, channel);
  return has(perms, P.ViewChannel) && has(perms, P.ManageRoles);
}

/** Stops someone with only Manage Guild from handing out roles above their own. */
async function checkActorCanGrant(guildId: string, role: APIRole, actor: Actor): Promise<void> {
  const a = await authority(guildId, actor);
  if (!a.all && !a.member) throw new UserError(tx("You must be a member of the server to pick a role.", "Tu dois être membre du serveur pour choisir un rôle."));
  if (!mayGrant(a, role)) {
    throw new UserError(tx(`To hand out "${role.name}", you need Manage Roles and a role placed above it.`, `Pour distribuer « ${role.name} », il te faut « Gérer les rôles » et un rôle placé au-dessus.`));
  }
}

/** Changing a channel's permissions through Lockroom needs the right to change them in Discord. */
async function checkActorChannel(guildId: string, channel: APIChannel, actor: Actor): Promise<void> {
  if (!(await mayEditChannel(guildId, await authority(guildId, actor), channel))) {
    throw new UserError(
      tx(
        `To protect <#${channel.id}>, you need View Channel and Manage Permissions on it.`,
        `Pour protéger <#${channel.id}>, il te faut « Voir le salon » et « Gérer les permissions » dessus.`,
      ),
    );
  }
}

/** Owner, Administrator or bot owner: the only ones who may erase a server's data. */
export const isGuildAdmin = async (guildId: string, actor: Actor) => (await authority(guildId, actor)).all;

/**
 * Whether the actor may see, change or delete existing codes: the same rules as when
 * picking the role and the channel. A role Lockroom created without permissions is free.
 */
export async function codeAccess(guildId: string, actor: Actor): Promise<(code: Code) => Promise<boolean>> {
  const a = await authority(guildId, actor);
  if (a.all) return async () => true;
  const [roles, channels] = await Promise.all([guildRoles(guildId), guildChannels(guildId)]);
  return async (code) => {
    const role = roles.find((r) => r.id === code.role_id);
    if (role && !(code.role_managed && role.permissions === "0") && !mayGrant(a, role)) return false;
    const channel = code.manage_permissions && code.channel_id ? channels.find((c) => c.id === code.channel_id) : undefined;
    return !channel || (await mayEditChannel(guildId, a, channel));
  };
}

const codeLocked = () =>
  new UserError(
    tx(
      "This code hands out a role or a channel above your own permissions: you can't see, change or delete it.",
      "Ce code donne un rôle ou un salon au-dessus de tes permissions : tu ne peux ni le voir, ni le modifier, ni le supprimer.",
    ),
  );

async function checkCodesAccess(codes: Code[], actor: Actor): Promise<void> {
  if (!codes.length) return;
  const allowed = await codeAccess(codes[0]!.guild_id, actor);
  for (const code of codes) if (!(await allowed(code))) throw codeLocked();
}

async function checkRole(guildId: string, roleId: string, actor: Actor): Promise<APIRole> {
  const { roles, perms, top } = await botContext(guildId);
  const role = roles.find((r) => r.id === roleId);
  if (!role) throw new UserError(tx("This role doesn't exist.", "Ce rôle n'existe pas."));
  if (role.id === guildId) throw new UserError(tx("@everyone can't be used.", "Impossible d'utiliser @everyone."));
  if (role.managed) throw new UserError(tx(`The role "${role.name}" is managed by an integration, I can't assign it.`, `Le rôle « ${role.name} » est géré par une intégration, je ne peux pas le donner.`));
  if (!has(perms, P.ManageRoles)) throw missingPermission(guildId, tx("Manage Roles", "Gérer les rôles"));
  if (role.position >= top) throw new UserError(tx(`My role must be placed above "${role.name}" in the server settings.`, `Mon rôle doit être placé au-dessus de « ${role.name} » dans les paramètres du serveur.`));
  if ((BigInt(role.permissions) & P.Administrator) === P.Administrator) {
    throw new UserError(tx(`"${role.name}" has the Administrator permission: it can't be handed out with a code.`, `« ${role.name} » a la permission Administrateur : il ne peut pas être distribué par code.`));
  }
  await checkActorCanGrant(guildId, role, actor);
  return role;
}

async function checkProtectedChannel(guildId: string, channelId: string): Promise<APIChannel> {
  const channel = await channelInGuild(guildId, channelId);
  if (!PROTECTABLE_CHANNEL_TYPES.includes(channel.type)) throw new UserError(tx("This type of channel can't be protected.", "Ce type de salon ne peut pas être protégé."));
  const { g, roles, me } = await botContext(guildId);
  const perms = channelPermissions(g, roles, me, channel);
  if (!has(perms, P.ViewChannel) || !has(perms, P.ManageRoles)) {
    throw new UserError(tx(`I need View Channel and Manage Permissions on <#${channelId}>.`, `Il me faut « Voir le salon » et « Gérer les permissions » sur <#${channelId}>.`));
  }
  return channel;
}

/** The log channel must be a text channel of the guild where the bot can write. */
export const checkLogChannel = (guildId: string, channelId: string) => checkPanelChannel(guildId, channelId);

async function checkPanelChannel(guildId: string, channelId: string): Promise<void> {
  const channel = await channelInGuild(guildId, channelId);
  if (!PANEL_CHANNEL_TYPES.includes(channel.type)) throw new UserError(tx("The panel must be posted in a text channel.", "Le panneau doit être posté dans un salon textuel."));
  const { g, roles, me } = await botContext(guildId);
  const perms = channelPermissions(g, roles, me, channel);
  if (!has(perms, P.ViewChannel) || !has(perms, P.SendMessages)) {
    throw new UserError(tx(`I can't send messages in <#${channelId}>.`, `Je ne peux pas écrire dans <#${channelId}>.`));
  }
}

// ---------- Channel overwrites ----------

async function applyPermissions(code: Code): Promise<void> {
  if (!code.manage_permissions || !code.channel_id) return;
  const channel = (await rest.get(Routes.channel(code.channel_id))) as APIChannel;
  const overwrites = "permission_overwrites" in channel ? (channel.permission_overwrites ?? []) : [];
  const everyone = overwrites.find((o) => o.id === code.guild_id);
  const role = overwrites.find((o) => o.id === code.role_id);
  const view = P.ViewChannel;

  if (code.everyone_overwrite === null) {
    const saved = everyone ? { allow: everyone.allow, deny: everyone.deny } : { allow: "0", deny: "0" };
    await sql`update codes set everyone_overwrite = ${sql.json(saved)} where id = ${code.id}`;
    code.everyone_overwrite = saved;
  }

  const reason = "Lockroom: channel protected by a code";
  await rest.put(Routes.channelPermission(code.channel_id, botUserId), {
    body: { type: OverwriteType.Member, allow: String(view | P.SendMessages), deny: "0" },
    reason,
  });
  await rest.put(Routes.channelPermission(code.channel_id, code.role_id), {
    body: { type: OverwriteType.Role, allow: String(BigInt(role?.allow ?? 0) | view), deny: String(BigInt(role?.deny ?? 0) & ~view) },
    reason,
  });
  await rest.put(Routes.channelPermission(code.channel_id, code.guild_id), {
    body: { type: OverwriteType.Role, allow: String(BigInt(everyone?.allow ?? 0) & ~view), deny: String(BigInt(everyone?.deny ?? 0) | view) },
    reason,
  });
  invalidate(`guild:${code.guild_id}:channels`);
}

async function removePermissions(code: Code): Promise<void> {
  if (!code.manage_permissions || !code.channel_id) return;
  const reason = "Lockroom: channel protection removed";
  const ignoreGone = (err: unknown) => {
    if (![10003, 10009, 10011].includes(apiErrorCode(err) ?? 0)) throw err;
  };
  const prev = code.everyone_overwrite;
  if (prev && (prev.allow !== "0" || prev.deny !== "0")) {
    await rest
      .put(Routes.channelPermission(code.channel_id, code.guild_id), { body: { type: OverwriteType.Role, ...prev }, reason })
      .catch(ignoreGone);
  } else {
    await rest.delete(Routes.channelPermission(code.channel_id, code.guild_id), { reason }).catch(ignoreGone);
  }
  await rest.delete(Routes.channelPermission(code.channel_id, code.role_id), { reason }).catch(ignoreGone);
  // Another code may still need the bot overwrite on this channel.
  const [{ others } = { others: 0 }] = await sql<{ others: number }[]>`
    select count(*)::int as others from codes where channel_id = ${code.channel_id} and manage_permissions and id <> ${code.id}`;
  if (!others) await rest.delete(Routes.channelPermission(code.channel_id, botUserId), { reason }).catch(ignoreGone);
  await sql`update codes set everyone_overwrite = null where id = ${code.id}`;
  code.everyone_overwrite = null;
  invalidate(`guild:${code.guild_id}:channels`);
}

// ---------- Panels ----------

/** A panel stays a draft (not posted) until it has a button, unless `force` posts it anyway. */
export async function publishPanel(panelId: string, opts: { repost?: boolean; force?: boolean } = {}): Promise<Panel> {
  const panel = await store.getPanel(panelId);
  if (!panel) throw new UserError(tx("Panel not found.", "Panneau introuvable."));
  const buttons = await store.panelButtons(panelId);
  if (!panel.message_id && !buttons.length && !opts.force) return panel;
  const codes = await store.panelCodes(panelId);
  const body = renderPanel(panel, buttons, codes, await guildLang(panel.guild_id));
  const name = panel.bot_name ?? null;

  // A webhook message can't change its author name, and a bot message can't become a webhook one.
  if (panel.message_id && (opts.repost || (panel.posted_as ?? null) !== name)) {
    await deletePanelMessage(panel);
    panel.message_id = null;
  }
  if (panel.message_id) {
    try {
      if (panel.posted_as && panel.webhook_id && panel.webhook_token) {
        const token = decryptCode(panel.webhook_token, config.encryptionKey);
        await rest.patch(Routes.webhookMessage(panel.webhook_id, token, panel.message_id), { body, query: WITH_COMPONENTS, auth: false });
      } else {
        await rest.patch(Routes.channelMessage(panel.channel_id, panel.message_id), { body });
      }
      return panel;
    } catch (err) {
      if (![10008, 10015].includes(apiErrorCode(err) ?? 0)) throw err;
    }
  }

  let message: APIMessage;
  if (name) {
    const post = async () => {
      const { id, token } = await panelWebhook(panel);
      const query = new URLSearchParams({ wait: "true", with_components: "true" });
      return (await rest.post(Routes.webhook(id, token), {
        body: { ...body, username: name, avatar_url: memberAvatarUrl(panel.guild_id, await botMember(panel.guild_id)) },
        query,
        auth: false,
      })) as APIMessage;
    };
    try {
      message = await post();
    } catch (err) {
      // Webhook deleted by someone: make a new one.
      if (apiErrorCode(err) !== 10015) throw err;
      await sql`update panels set webhook_id = null, webhook_token = null where id = ${panel.id}`;
      panel.webhook_id = panel.webhook_token = null;
      message = await post();
    }
  } else {
    message = (await rest.post(Routes.channelMessages(panel.channel_id), { body })) as APIMessage;
  }
  await sql`update panels set message_id = ${message.id}, posted_as = ${name}, updated_at = now() where id = ${panel.id}`;
  return { ...panel, message_id: message.id, posted_as: name };
}

const WITH_COMPONENTS = new URLSearchParams({ with_components: "true" });

/** Lockroom's webhook in the panel channel, reused across panels and created if needed. */
async function panelWebhook(panel: Panel): Promise<{ id: string; token: string }> {
  if (panel.webhook_id && panel.webhook_token) return { id: panel.webhook_id, token: decryptCode(panel.webhook_token, config.encryptionKey) };
  let hook: APIWebhook | undefined;
  try {
    const hooks = (await rest.get(Routes.channelWebhooks(panel.channel_id))) as APIWebhook[];
    hook = hooks.find((h) => h.application_id === config.appId && h.token);
    hook ??= (await rest.post(Routes.channelWebhooks(panel.channel_id), { body: { name: "Lockroom" }, reason: "Lockroom: panel with a custom bot name" })) as APIWebhook;
  } catch (err) {
    if (apiErrorCode(err) === 50013) throw missingPermission(panel.guild_id, tx("Manage Webhooks", "Gérer les webhooks"), panel.channel_id);
    throw err;
  }
  await sql`update panels set webhook_id = ${hook.id}, webhook_token = ${encryptCode(hook.token!, config.encryptionKey)} where id = ${panel.id}`;
  panel.webhook_id = hook.id;
  return { id: hook.id, token: hook.token! };
}

async function deletePanelMessage(panel: Panel): Promise<void> {
  if (!panel.message_id) return;
  if (panel.posted_as && panel.webhook_id && panel.webhook_token) {
    const token = decryptCode(panel.webhook_token, config.encryptionKey);
    await rest.delete(Routes.webhookMessage(panel.webhook_id, token, panel.message_id), { auth: false }).catch(() => {});
  } else {
    await rest.delete(Routes.channelMessage(panel.channel_id, panel.message_id)).catch(() => {});
  }
}

/** Checked before saving a bot name, so a panel never ends up stuck with a name it can't post under. */
async function checkWebhookPermission(guildId: string, channelId: string): Promise<void> {
  const channel = await channelInGuild(guildId, channelId);
  const { g, roles, me } = await botContext(guildId);
  if (!has(channelPermissions(g, roles, me, channel), P.ManageWebhooks)) {
    throw missingPermission(guildId, tx("Manage Webhooks", "Gérer les webhooks"), channelId);
  }
}

/** Discord's rules for webhook usernames, checked up front for a clear error. */
function cleanBotName(input: string | null | undefined): string | null {
  const name = clean(input, 80);
  if (!name) return null;
  if (/discord|clyde/i.test(name) || /[@#:]|```/.test(name) || /^(everyone|here)$/i.test(name)) {
    throw new UserError(
      tx(
        'This bot name isn\'t allowed by Discord (no "discord", "clyde", @, # or :).',
        "Ce nom de bot est refusé par Discord (pas de « discord », « clyde », @, # ni :).",
      ),
    );
  }
  return name;
}

/** Bot nickname on the whole server; null restores the application name. */
export async function setBotNickname(guildId: string, nick: string | null): Promise<void> {
  const value = clean(nick, 32);
  try {
    await rest.patch(Routes.guildMember(guildId, "@me"), { body: { nick: value }, reason: "Lockroom: bot name changed from the dashboard" });
  } catch (err) {
    if (apiErrorCode(err) === 50013) throw missingPermission(guildId, tx("Change Nickname", "Changer le pseudo"));
    throw err;
  }
  invalidate(`guild:${guildId}:bot`);
}

export const MAX_AVATAR_BYTES = 4 * 1024 * 1024;

/** Image type from its first bytes: the declared MIME type isn't trusted. */
function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.subarray(0, 4).toString("latin1") === "GIF8") return "gif";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Bot avatar on one server, from a data: URL; null restores the global avatar. Not stored by Lockroom. */
export async function setBotAvatar(guildId: string, dataUrl: string | null): Promise<void> {
  let avatar: string | null = null;
  if (dataUrl) {
    const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    const bytes = m ? Buffer.from(m[1]!, "base64") : Buffer.alloc(0);
    const type = imageType(bytes);
    if (!type) throw new UserError(tx("The avatar must be a PNG, JPEG, GIF or WebP image.", "L'avatar doit être une image PNG, JPEG, GIF ou WebP."));
    if (bytes.length > MAX_AVATAR_BYTES) throw new UserError(tx("The avatar is too large (4 MB max).", "L'avatar est trop lourd (4 Mo maximum)."));
    avatar = `data:image/${type};base64,${bytes.toString("base64")}`;
  }
  try {
    await rest.patch(Routes.guildMember(guildId, "@me"), { body: { avatar }, reason: "Lockroom: bot avatar changed from the dashboard" });
  } catch (err) {
    if (apiErrorCode(err) === 50035) throw new UserError(tx("Discord refused this image.", "Discord a refusé cette image."));
    throw err;
  }
  invalidate(`guild:${guildId}:bot`);
}

export async function createPanel(guildId: string, input: PanelInput): Promise<Panel> {
  await checkPanelChannel(guildId, input.channelId);
  const title = clean(input.title, 200);
  if (!title) throw new UserError(tx("The panel needs a title.", "Le panneau a besoin d'un titre."));
  const botName = cleanBotName(input.botName);
  if (botName) await checkWebhookPermission(guildId, input.channelId);
  const [panel] = await sql<Panel[]>`
    insert into panels (guild_id, channel_id, title, description, color, image_url, bot_name)
    values (${guildId}, ${input.channelId}, ${title}, ${clean(input.description, 2000) ?? ""},
            ${input.color ?? DEFAULT_COLOR}, ${validImageUrl(clean(input.imageUrl, 500))}, ${botName})
    returning *`;
  return panel!;
}

export async function updatePanel(panel: Panel, input: PanelInput): Promise<Panel> {
  const title = clean(input.title, 200);
  if (!title) throw new UserError(tx("The panel needs a title.", "Le panneau a besoin d'un titre."));
  const moved = input.channelId !== panel.channel_id;
  if (moved) await checkPanelChannel(panel.guild_id, input.channelId);
  const botName = input.botName === undefined ? panel.bot_name : cleanBotName(input.botName);
  if (botName && (moved || !panel.webhook_id)) await checkWebhookPermission(panel.guild_id, input.channelId);
  if (moved) await deletePanelMessage(panel);
  // The webhook belongs to the old channel.
  await sql`
    update panels set channel_id = ${input.channelId}, title = ${title},
      description = ${clean(input.description, 2000) ?? ""}, color = ${input.color ?? panel.color},
      image_url = ${validImageUrl(clean(input.imageUrl, 500))}, bot_name = ${botName},
      message_id = ${moved ? null : panel.message_id},
      webhook_id = ${moved ? null : panel.webhook_id}, webhook_token = ${moved ? null : panel.webhook_token},
      updated_at = now()
    where id = ${panel.id}`;
  return publishPanel(panel.id);
}

/** Deletes the message, the buttons and their codes. Roles and channel permissions stay, so members keep access. */
export async function deletePanel(panel: Panel, actor: Actor): Promise<void> {
  const codes = [...(await store.panelCodes(panel.id)).values()].flat();
  await checkCodesAccess(codes, actor);
  await deletePanelMessage(panel);
  await sql`delete from panels where id = ${panel.id}`;
}

/**
 * Erases everything Lockroom keeps for a server. With the bot still there, panels are removed
 * first (messages deleted; roles and channel permissions left in place).
 */
export async function eraseGuild(guildId: string, actor: Actor, botPresent: boolean): Promise<void> {
  if (botPresent) for (const panel of await store.guildPanels(guildId)) await deletePanel(panel, actor);
  await sql`delete from guilds where id = ${guildId}`;
}

export async function reorderButtons(panel: Panel, buttonIds: string[]): Promise<void> {
  await sql.begin(async (q) => {
    for (const [i, id] of buttonIds.entries()) {
      await q`update buttons set position = ${i} where id = ${id} and panel_id = ${panel.id}`;
    }
  });
  await publishPanel(panel.id);
}

// ---------- Buttons ----------

function buttonValues(input: ButtonInput, current?: Button) {
  const label = clean(input.label, 80);
  if (!label) throw new UserError(tx("The button needs a label.", "Le bouton a besoin d'un texte."));
  const keep = <T>(value: T | undefined, fallback: T) => (value === undefined ? fallback : value);
  return {
    label,
    emoji: input.emoji === undefined ? (current?.emoji ?? null) : clean(input.emoji, 64),
    style: clamp(input.style, 1, 4, current?.style ?? 1),
    description: input.description === undefined ? (current?.description ?? "") : (clean(input.description, 1000) ?? ""),
    enabled: keep(input.enabled, current?.enabled ?? true),
    case_sensitive: keep(input.caseSensitive, current?.case_sensitive ?? false),
    max_attempts: clamp(input.maxAttempts, 1, 50, current?.max_attempts ?? 5),
    cooldown_seconds: clamp(input.cooldownSeconds, 10, 86400, current?.cooldown_seconds ?? 300),
  };
}

/** A button is created with its first code. */
export async function createButton(panel: Panel, input: ButtonInput, first: CodeInput, actor: Actor): Promise<Button> {
  const values = buttonValues(input);
  const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select count(*)::int as n from buttons where panel_id = ${panel.id}`;
  if (n >= MAX_BUTTONS_PER_PANEL) {
    throw new UserError(tx(`A panel holds at most ${MAX_BUTTONS_PER_PANEL} buttons.`, `Un panneau contient au plus ${MAX_BUTTONS_PER_PANEL} boutons.`));
  }
  if (!(first.password ?? "").trim()) throw new UserError(tx("A code is required.", "Il faut un code."));
  const [button] = await sql<Button[]>`
    insert into buttons ${sql({ ...values, guild_id: panel.guild_id, panel_id: panel.id })}
    returning *`;
  await sql`update buttons set position = ${n} where id = ${button!.id}`;
  try {
    await createCode(button!, first, actor, { publish: false });
  } catch (err) {
    await sql`delete from buttons where id = ${button!.id}`;
    throw err;
  }
  await publishPanel(panel.id);
  return { ...button!, position: n };
}

export async function updateButton(button: Button, input: ButtonInput): Promise<Button> {
  const values = buttonValues(input, button);
  if (values.case_sensitive !== button.case_sensitive) {
    const legacy = (await store.buttonCodes(button.id)).some((c) => !c.password_enc);
    if (legacy) {
      throw new UserError(
        tx(
          "A code of this button is stored in an old unreadable format: enter it again before changing case sensitivity.",
          "Un code de ce bouton est dans un ancien format illisible : ressaisis-le avant de changer la casse.",
        ),
      );
    }
  }
  const [updated] = await sql<Button[]>`update buttons set ${sql(values)}, updated_at = now() where id = ${button.id} returning *`;
  await publishPanel(button.panel_id);
  return updated!;
}

export async function deleteButton(button: Button, actor: Actor): Promise<void> {
  const codes = await store.buttonCodes(button.id);
  await checkCodesAccess(codes, actor);
  await sql`delete from buttons where id = ${button.id}`;
  await publishPanel(button.panel_id).catch(() => {});
}

// ---------- Codes ----------

async function checkCodeChannel(guildId: string, channelId: string | null | undefined, manage: boolean, actor: Actor): Promise<void> {
  if (!channelId) return;
  if (!manage) {
    await channelInGuild(guildId, channelId);
    return;
  }
  await checkActorChannel(guildId, await checkProtectedChannel(guildId, channelId), actor);
}

export async function createCode(button: Button, input: CodeInput, actor: Actor, opts: { publish?: boolean } = {}): Promise<Code> {
  const password = (input.password ?? "").trim();
  if (!password) throw new UserError(tx("A code is required.", "Il faut un code."));
  const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select count(*)::int as n from codes where button_id = ${button.id}`;
  if (n >= MAX_CODES_PER_BUTTON) {
    throw new UserError(tx(`A button holds at most ${MAX_CODES_PER_BUTTON} codes.`, `Un bouton contient au plus ${MAX_CODES_PER_BUTTON} codes.`));
  }
  const name = clean(input.name, 80);
  const channelId = input.channelId || null;
  const manage = (input.managePermissions ?? true) && !!channelId;
  await checkCodeChannel(button.guild_id, channelId, manage, actor);
  if (input.roleId) await checkRole(button.guild_id, input.roleId, actor);

  let roleId = input.roleId ?? null;
  let roleManaged = false;
  if (!roleId) {
    const { perms } = await botContext(button.guild_id);
    if (!has(perms, P.ManageRoles)) throw missingPermission(button.guild_id, tx("Manage Roles", "Gérer les rôles"));
    const role = (await rest.post(Routes.guildRoles(button.guild_id), {
      body: { name: (name ?? button.label).slice(0, 100), permissions: "0", mentionable: false },
      reason: "Lockroom: role assigned by a code",
    })) as APIRole;
    roleId = role.id;
    roleManaged = true;
    invalidate(`guild:${button.guild_id}:roles`);
  }

  const [code] = await sql<Code[]>`
    insert into codes (guild_id, button_id, name, role_id, role_managed, channel_id, manage_permissions,
      welcome_message, announce_unlocks, password_enc)
    values (${button.guild_id}, ${button.id}, ${name}, ${roleId}, ${roleManaged}, ${channelId}, ${manage},
      ${clean(input.welcomeMessage, 1500)}, ${input.announceUnlocks ?? false}, ${encrypt(password)})
    returning *`;

  try {
    await applyPermissions(code!);
  } catch (err) {
    // Nobody has the role yet: a role created for this code can go.
    await rollbackCode(code!).catch(() => {});
    await sql`delete from codes where id = ${code!.id}`;
    throw err;
  }
  if (opts.publish !== false) await publishPanel(button.panel_id);
  return code!;
}

export async function updateCode(code: Code, input: CodeInput, actor: Actor): Promise<Code> {
  const roleId = input.roleId ?? code.role_id;
  const channelId = input.channelId === undefined ? code.channel_id : input.channelId || null;
  const manage = (input.managePermissions ?? code.manage_permissions) && !!channelId;
  const channelChanged = channelId !== code.channel_id || manage !== code.manage_permissions;
  const roleChanged = roleId !== code.role_id;
  await checkCodesAccess([code], actor);
  if (roleChanged) await checkRole(code.guild_id, roleId, actor);
  if (channelChanged || roleChanged) await checkCodeChannel(code.guild_id, channelId, manage, actor);

  if (channelChanged || roleChanged) await removePermissions(code);

  const password = (input.password ?? "").trim();
  const [updated] = await sql<Code[]>`
    update codes set
      name = ${input.name === undefined ? code.name : clean(input.name, 80)},
      role_id = ${roleId}, role_managed = ${roleChanged ? false : code.role_managed},
      channel_id = ${channelId}, manage_permissions = ${manage},
      welcome_message = ${input.welcomeMessage === undefined ? code.welcome_message : clean(input.welcomeMessage, 1500)},
      announce_unlocks = ${input.announceUnlocks ?? code.announce_unlocks},
      password_enc = ${password ? encrypt(password) : code.password_enc},
      password_hash = ${password ? null : code.password_hash},
      updated_at = now()
    where id = ${code.id} returning *`;

  if (channelChanged || roleChanged) await applyPermissions(updated!);
  return updated!;
}

/**
 * Undoes a code whose creation failed: nobody has its role yet, so the channel and a role made for it
 * can go. Deleting a code never does this: roles and channel permissions stay, members keep access.
 */
async function rollbackCode(code: Code): Promise<void> {
  await removePermissions(code).catch((err) => logError("removePermissions failed", err));
  if (code.role_managed) {
    await rest.delete(Routes.guildRole(code.guild_id, code.role_id), { reason: "Lockroom: code creation failed" }).catch(() => {});
    invalidate(`guild:${code.guild_id}:roles`);
  }
}

export async function deleteCode(code: Code, actor: Actor): Promise<void> {
  await checkCodesAccess([code], actor);
  const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select count(*)::int as n from codes where button_id = ${code.button_id}`;
  if (n <= 1) {
    throw new UserError(tx("A button needs at least one code. Delete the button instead.", "Un bouton a besoin d'au moins un code. Supprime plutôt le bouton."));
  }
  await sql`delete from codes where id = ${code.id}`;
}

// ---------- Roles ----------

function roleError(err: unknown, code: Code, giving: boolean): never {
  const status = apiErrorCode(err);
  if (status === 50013 || status === 50001) {
    throw new UserError(
      tx(
        `I'm not allowed to ${giving ? "assign" : "remove"} <@&${code.role_id}>. An admin must place my role above it.`,
        `Je n'ai pas le droit de ${giving ? "donner" : "retirer"} <@&${code.role_id}>. Un admin doit placer mon rôle au-dessus du sien.`,
      ),
    );
  }
  if (status === 10011) throw new UserError(tx("The role of this code was deleted. Tell an admin.", "Le rôle de ce code a été supprimé. Préviens un admin."));
  throw err;
}

export async function grantRole(code: Code, userId: string): Promise<void> {
  await rest
    .put(Routes.guildMemberRole(code.guild_id, userId, code.role_id), { reason: "Lockroom: correct code" })
    .catch((err) => roleError(err, code, true));
}

export async function removeRole(code: Code, userId: string, reason: string): Promise<void> {
  await rest.delete(Routes.guildMemberRole(code.guild_id, userId, code.role_id), { reason }).catch((err) => {
    if (apiErrorCode(err) === 10007) return; // member left
    roleError(err, code, false);
  });
}

// ---------- Notifications ----------

/** Language of public messages: the guild setting, else the server's Discord locale. */
export async function guildLang(guildId: string): Promise<Lang> {
  const { language } = await store.guildSettings(guildId);
  if (language) return language;
  return langOf((await guild(guildId).catch(() => null))?.preferred_locale);
}

function logCard(color: number, text: string) {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [{ type: ComponentType.Container, accent_color: color, components: [{ type: ComponentType.TextDisplay, content: text }] }],
    allowed_mentions: { parse: [] },
  };
}

async function log(guildId: string, color: number, text: string): Promise<void> {
  const { log_channel_id } = await store.guildSettings(guildId);
  if (!log_channel_id) return;
  // Stored ids are checked when saved; this also drops a channel moved or deleted since.
  if (!(await guildChannels(guildId).catch(() => [])).some((c) => c.id === log_channel_id)) return;
  await rest.post(Routes.channelMessages(log_channel_id), { body: logCard(color, text) }).catch((err) => logError("Log failed", err));
}

/** Fire-and-forget: join announcement and log line after a role is assigned or removed. */
export async function notify(button: Button, code: Code, userId: string, kind: "unlock" | "release"): Promise<void> {
  const t = tr(await guildLang(button.guild_id));
  if (kind === "unlock" && code.announce_unlocks && code.channel_id) {
    await rest
      .post(Routes.channelMessages(code.channel_id), {
        body: { content: t(`👋 <@${userId}> joined the channel.`, `👋 <@${userId}> a rejoint le salon.`), allowed_mentions: { users: [userId] } },
      })
      .catch((err) => logError("Announcement failed", err));
  }
  const text =
    kind === "unlock"
      ? t(`✅ <@${userId}> got <@&${code.role_id}> (button **${button.label}**)`, `✅ <@${userId}> a reçu <@&${code.role_id}> (bouton **${button.label}**)`)
      : t(`↩️ <@${userId}> removed <@&${code.role_id}> (button **${button.label}**)`, `↩️ <@${userId}> a retiré <@&${code.role_id}> (bouton **${button.label}**)`);
  await log(button.guild_id, kind === "unlock" ? COLORS.success : COLORS.muted, text);
}

export async function notifyLockout(button: Button, userId: string): Promise<void> {
  const t = tr(await guildLang(button.guild_id));
  await log(
    button.guild_id,
    COLORS.error,
    t(
      `⏳ <@${userId}> is locked out after ${button.max_attempts} incorrect codes (button **${button.label}**)`,
      `⏳ <@${userId}> est bloqué après ${button.max_attempts} codes incorrects (bouton **${button.label}**)`,
    ),
  );
}
