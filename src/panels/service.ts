import {
  ChannelType,
  ComponentType,
  MessageFlags,
  Routes,
  type APIChannel,
  type APIGuildMember,
  type APIMessage,
  type APIRole,
  type APIWebhook,
} from "discord-api-types/v10";
import { createHash } from "node:crypto";
import { config } from "../config.js";
import { sql } from "../db.js";
import { COLORS, renderPanel } from "../discord/components.js";
import { channelPermissions, has, highestRolePosition, memberPermissions, P } from "../discord/permissions.js";
import { apiErrorCode, botMember, guild, guildChannels, guildRoles, invalidate, memberAvatarUrl, rest } from "../discord/rest.js";
import { langOf, tr, tx, type Lang, type Text } from "../i18n.js";
import { checkLegacyHash, codesMatch, decryptCode, encryptCode } from "./password.js";
import * as store from "./store.js";
import {
  DEFAULT_COLOR,
  MAX_BUTTONS_PER_PANEL,
  MAX_CODES_PER_BUTTON,
  MAX_IMAGE_BYTES_PER_GUILD,
  MAX_PANELS_PER_GUILD,
  UserError,
  type Button,
  type Code,
  type Panel,
} from "./types.js";
import { logError } from "../log.js";
import { emojify } from "../emoji.js";
import shortcodes from "../emoji-shortcodes.json" with { type: "json" };

export const PANEL_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice];

export interface PanelInput {
  channelId: string;
  title: string;
  description?: string;
  color?: number;
  /** Uploaded image as a data: URL; null removes the image, undefined keeps it. */
  image?: string | null;
  /** External https image (importer only). */
  imageUrl?: string | null;
  /** Name the panel is posted under; null for the bot's own name, undefined keeps it. */
  botName?: string | null;
  /** Avatar the panel is posted under, as a data: URL; null for the bot's own, undefined keeps it. */
  botAvatar?: string | null;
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
  /** Where arrivals are announced; null for no announcement. */
  announceChannelId?: string | null;
  welcomeMessage?: string | null;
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
  const v = emojify((s ?? "").trim(), shortcodes);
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

/** Stops someone with only Manage Guild from handing out roles above their own. */
async function checkActorCanGrant(guildId: string, role: APIRole, actor: Actor): Promise<void> {
  const a = await authority(guildId, actor);
  if (!a.all && !a.member) throw new UserError(tx("You must be a member of the server to pick a role.", "Tu dois être membre du serveur pour choisir un rôle."));
  if (!mayGrant(a, role)) {
    throw new UserError(tx(`To hand out "${role.name}", you need Manage Roles and a role placed above it.`, `Pour distribuer « ${role.name} », il te faut « Gérer les rôles » et un rôle placé au-dessus.`));
  }
}

/** Owner, Administrator or bot owner: the only ones who may erase a server's data. */
export const isGuildAdmin = async (guildId: string, actor: Actor) => (await authority(guildId, actor)).all;

/**
 * Whether the actor may see, change or delete existing codes: the same rule as when
 * picking the role. A role Lockroom created without permissions is free.
 */
export async function codeAccess(guildId: string, actor: Actor): Promise<(code: Code) => Promise<boolean>> {
  const a = await authority(guildId, actor);
  if (a.all) return async () => true;
  const roles = await guildRoles(guildId);
  return async (code) => {
    const role = roles.find((r) => r.id === code.role_id);
    return !role || (code.role_managed && role.permissions === "0") || mayGrant(a, role);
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

/** A bare role at the bottom of the list, to hand out with a code. Same rights as handing a role out. */
export async function createRole(guildId: string, name: string, actor: Actor): Promise<APIRole> {
  const clean = name.trim().slice(0, 100);
  if (!clean) throw new UserError(tx("The role needs a name.", "Le rôle doit avoir un nom."));
  const { perms } = await botContext(guildId);
  if (!has(perms, P.ManageRoles)) throw missingPermission(guildId, tx("Manage Roles", "Gérer les rôles"));
  await checkActorCanCreateRole(guildId, actor);
  const role = (await rest.post(Routes.guildRoles(guildId), {
    body: { name: clean, permissions: "0", mentionable: false },
    reason: "Lockroom: role created from the dashboard",
  })) as APIRole;
  invalidate(`guild:${guildId}:roles`);
  return role;
}

async function checkActorCanCreateRole(guildId: string, actor: Actor): Promise<void> {
  const a = await authority(guildId, actor);
  if (!a.all && !has(a.perms, P.ManageRoles)) {
    throw new UserError(tx("Creating a role takes the Manage Roles permission.", "Créer un rôle demande la permission « Gérer les rôles »."));
  }
}

/** Channels the actor can see: the dashboard lists no others. */
export async function actorCanView(guildId: string, actor: Actor): Promise<(channel: APIChannel) => boolean> {
  const a = await authority(guildId, actor);
  if (a.all) return () => true;
  if (!a.member) return () => false;
  const { g, roles } = await botContext(guildId);
  const member = a.member;
  return (channel) => has(channelPermissions(g, roles, member, channel), P.ViewChannel);
}

/** The log channel must be a text channel of the guild where the bot and the actor can write. */
export const checkLogChannel = (guildId: string, channelId: string, actor: Actor) => checkPanelChannel(guildId, channelId, actor);

/** Lockroom must be able to post there, and so must the actor: it can't post where they can't. */
async function checkPanelChannel(guildId: string, channelId: string, actor: Actor): Promise<void> {
  const channel = await channelInGuild(guildId, channelId);
  if (!PANEL_CHANNEL_TYPES.includes(channel.type)) throw new UserError(tx("The panel must be posted in a text channel.", "Le panneau doit être posté dans un salon textuel."));
  const { g, roles, me } = await botContext(guildId);
  const perms = channelPermissions(g, roles, me, channel);
  if (!has(perms, P.ViewChannel) || !has(perms, P.SendMessages)) {
    throw new UserError(tx(`I can't send messages in <#${channelId}>.`, `Je ne peux pas écrire dans <#${channelId}>.`));
  }
  const a = await authority(guildId, actor);
  if (a.all) return;
  const mine = a.member ? channelPermissions(g, roles, a.member, channel) : 0n;
  if (!has(mine, P.ViewChannel) || !has(mine, P.SendMessages)) {
    throw new UserError(tx(`You can't send messages in <#${channelId}> yourself.`, `Tu ne peux pas écrire toi-même dans <#${channelId}>.`));
  }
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
  // Posted through a webhook as soon as the panel has its own name or avatar.
  const author = panel.bot_name || panel.bot_avatar_url ? `${panel.bot_name ?? ""}\n${panel.bot_avatar_url ?? ""}` : null;

  // A webhook message can't change its author, and a bot message can't become a webhook one.
  if (panel.message_id && (opts.repost || (panel.posted_as ?? null) !== author)) {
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
  if (author) {
    const me = await botMember(panel.guild_id);
    const username = panel.bot_name ?? me.nick ?? me.user.global_name ?? me.user.username;
    const avatarUrl = panel.bot_avatar_url ?? memberAvatarUrl(panel.guild_id, me);
    const post = async () => {
      const { id, token } = await panelWebhook(panel);
      const query = new URLSearchParams({ wait: "true", with_components: "true" });
      return (await rest.post(Routes.webhook(id, token), {
        body: { ...body, username, avatar_url: avatarUrl },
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
  await sql`update panels set message_id = ${message.id}, posted_as = ${author}, updated_at = now() where id = ${panel.id}`;
  return { ...panel, message_id: message.id, posted_as: author };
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

/** A PNG, JPEG, GIF or WebP image of at most 4 MB, from a data: URL. */
function parseImage(dataUrl: string): { type: string; bytes: Buffer } {
  const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  const bytes = m ? Buffer.from(m[1]!, "base64") : Buffer.alloc(0);
  const type = imageType(bytes);
  if (!type) throw new UserError(tx("The image must be a PNG, JPEG, GIF or WebP file.", "L'image doit être un fichier PNG, JPEG, GIF ou WebP."));
  if (bytes.length > MAX_AVATAR_BYTES) throw new UserError(tx("The image is too large (4 MB max).", "L'image est trop lourde (4 Mo maximum)."));
  return { type, bytes };
}

/** Bot avatar on one server, from a data: URL; null restores the global avatar. Not stored by Lockroom. */
export async function setBotAvatar(guildId: string, dataUrl: string | null): Promise<void> {
  let avatar: string | null = null;
  if (dataUrl) {
    const { type, bytes } = parseImage(dataUrl);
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

type ImageKind = "image" | "avatar";

/** Server-wide settings; undefined leaves a field as it is. */
export interface GuildSettingsInput {
  logChannelId?: string | null;
  /** null follows the server's Discord language. */
  language?: Lang | null;
  botName?: string | null;
  /** data: URL; null restores the global avatar. */
  botAvatar?: string | null;
}

export async function updateGuildSettings(guildId: string, input: GuildSettingsInput, actor: Actor): Promise<void> {
  await store.upsertGuild(guildId);
  if (input.logChannelId !== undefined) {
    if (input.logChannelId) await checkLogChannel(guildId, input.logChannelId, actor);
    await sql`update guilds set log_channel_id = ${input.logChannelId}, updated_at = now() where id = ${guildId}`;
  }
  if (input.botName !== undefined) await setBotNickname(guildId, input.botName);
  if (input.botAvatar !== undefined) await setBotAvatar(guildId, input.botAvatar);
  if (input.language !== undefined) {
    const before = await guildLang(guildId);
    await sql`update guilds set language = ${input.language}, updated_at = now() where id = ${guildId}`;
    // Panels carry default labels in the guild language.
    if ((await guildLang(guildId)) !== before) {
      for (const p of await store.guildPanels(guildId)) void publishPanel(p.id).catch((err) => logError("Republish failed", err));
    }
  }
}

/** Stores an uploaded panel image or bot avatar and returns its public URL; the hash in it changes with the file. */
async function savePanelImage(panelId: string, kind: ImageKind, dataUrl: string): Promise<string> {
  const { type, bytes } = parseImage(dataUrl);
  // Images live in the database: a server gets a fixed budget, the file being replaced excluded.
  const [{ used } = { used: 0 }] = await sql<{ used: number }[]>`
    select coalesce(sum(octet_length(i.data)), 0)::bigint::float8 as used
    from panel_images i join panels p on p.id = i.panel_id
    where p.guild_id = (select guild_id from panels where id = ${panelId}) and not (i.panel_id = ${panelId} and i.kind = ${kind})`;
  if (used + bytes.length > MAX_IMAGE_BYTES_PER_GUILD) {
    throw new UserError(
      tx(
        `This server's images take more than ${MAX_IMAGE_BYTES_PER_GUILD / 1024 / 1024} MB: remove some before adding new ones.`,
        `Les images de ce serveur dépassent ${MAX_IMAGE_BYTES_PER_GUILD / 1024 / 1024} Mo : supprime-en avant d'en ajouter.`,
      ),
    );
  }
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  await sql`
    insert into panel_images (panel_id, kind, type, hash, data) values (${panelId}, ${kind}, ${type}, ${hash}, ${bytes})
    on conflict (panel_id, kind) do update set type = excluded.type, hash = excluded.hash, data = excluded.data, created_at = now()`;
  return `${config.publicUrl}/images/panels/${panelId}/${hash}.${type === "jpeg" ? "jpg" : type}`;
}

/** The image behind a public URL, if the hash still matches. */
export async function panelImage(panelId: string, hash: string): Promise<{ type: string; data: Buffer } | null> {
  if (!/^[0-9a-f-]{36}$/.test(panelId)) return null;
  const [row] = await sql<{ type: string; data: Buffer }[]>`select type, data from panel_images where panel_id = ${panelId} and hash = ${hash}`;
  return row ?? null;
}

/** undefined keeps the current URL, null removes the file, a data: URL replaces it. */
async function panelImageUrl(panelId: string, kind: ImageKind, value: string | null | undefined, current: string | null): Promise<string | null> {
  if (value === undefined) return current;
  if (value === null) {
    await sql`delete from panel_images where panel_id = ${panelId} and kind = ${kind}`;
    return null;
  }
  return savePanelImage(panelId, kind, value);
}

export async function createPanel(guildId: string, input: PanelInput, actor: Actor): Promise<Panel> {
  const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select count(*)::int as n from panels where guild_id = ${guildId}`;
  if (n >= MAX_PANELS_PER_GUILD) {
    throw new UserError(tx(`A server holds at most ${MAX_PANELS_PER_GUILD} panels.`, `Un serveur contient au plus ${MAX_PANELS_PER_GUILD} panneaux.`));
  }
  await checkPanelChannel(guildId, input.channelId, actor);
  const title = clean(input.title, 200);
  if (!title) throw new UserError(tx("The panel needs a title.", "Le panneau a besoin d'un titre."));
  const botName = cleanBotName(input.botName);
  if (botName || input.botAvatar) await checkWebhookPermission(guildId, input.channelId);
  const [panel] = await sql<Panel[]>`
    insert into panels (guild_id, channel_id, title, description, color, image_url, bot_name)
    values (${guildId}, ${input.channelId}, ${title}, ${clean(input.description, 2000) ?? ""},
            ${input.color ?? DEFAULT_COLOR}, ${validImageUrl(clean(input.imageUrl, 500))}, ${botName})
    returning *`;
  if (!input.image && !input.botAvatar) return panel!;
  try {
    const imageUrl = input.image ? await savePanelImage(panel!.id, "image", input.image) : panel!.image_url;
    const avatarUrl = input.botAvatar ? await savePanelImage(panel!.id, "avatar", input.botAvatar) : null;
    const [withImages] = await sql<Panel[]>`
      update panels set image_url = ${imageUrl}, bot_avatar_url = ${avatarUrl} where id = ${panel!.id} returning *`;
    return withImages!;
  } catch (err) {
    await sql`delete from panels where id = ${panel!.id}`;
    throw err;
  }
}

export async function updatePanel(panel: Panel, input: PanelInput, actor: Actor): Promise<Panel> {
  const title = clean(input.title, 200);
  if (!title) throw new UserError(tx("The panel needs a title.", "Le panneau a besoin d'un titre."));
  const moved = input.channelId !== panel.channel_id;
  if (moved) await checkPanelChannel(panel.guild_id, input.channelId, actor);
  const botName = input.botName === undefined ? panel.bot_name : cleanBotName(input.botName);
  const webhook = botName || (input.botAvatar === undefined ? panel.bot_avatar_url : input.botAvatar);
  if (webhook && (moved || !panel.webhook_id)) await checkWebhookPermission(panel.guild_id, input.channelId);
  const imageUrl = await panelImageUrl(panel.id, "image", input.image, panel.image_url);
  const botAvatarUrl = await panelImageUrl(panel.id, "avatar", input.botAvatar, panel.bot_avatar_url);
  if (moved) await deletePanelMessage(panel);
  // The webhook belongs to the old channel.
  await sql`
    update panels set channel_id = ${input.channelId}, title = ${title},
      description = ${clean(input.description, 2000) ?? ""}, color = ${input.color ?? panel.color},
      image_url = ${imageUrl}, bot_name = ${botName}, bot_avatar_url = ${botAvatarUrl},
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

/** Same rule as deleting: attempt limits and the on/off switch guard every code of the button. */
export async function updateButton(button: Button, input: ButtonInput, actor: Actor): Promise<Button> {
  await checkCodesAccess(await store.buttonCodes(button.id), actor);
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

export async function createCode(button: Button, input: CodeInput, actor: Actor, opts: { publish?: boolean } = {}): Promise<Code> {
  const password = (input.password ?? "").trim();
  if (!password) throw new UserError(tx("A code is required.", "Il faut un code."));
  const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select count(*)::int as n from codes where button_id = ${button.id}`;
  if (n >= MAX_CODES_PER_BUTTON) {
    throw new UserError(tx(`A button holds at most ${MAX_CODES_PER_BUTTON} codes.`, `Un bouton contient au plus ${MAX_CODES_PER_BUTTON} codes.`));
  }
  const name = clean(input.name, 80);
  const announceChannelId = input.announceChannelId || null;
  if (announceChannelId) await checkPanelChannel(button.guild_id, announceChannelId, actor);
  if (input.roleId) await checkRole(button.guild_id, input.roleId, actor);

  let roleId = input.roleId ?? null;
  let roleManaged = false;
  if (!roleId) {
    const { perms } = await botContext(button.guild_id);
    if (!has(perms, P.ManageRoles)) throw missingPermission(button.guild_id, tx("Manage Roles", "Gérer les rôles"));
    await checkActorCanCreateRole(button.guild_id, actor);
    const role = (await rest.post(Routes.guildRoles(button.guild_id), {
      body: { name: (name ?? button.label).slice(0, 100), permissions: "0", mentionable: false },
      reason: "Lockroom: role assigned by a code",
    })) as APIRole;
    roleId = role.id;
    roleManaged = true;
    invalidate(`guild:${button.guild_id}:roles`);
  }

  const [code] = await sql<Code[]>`
    insert into codes (guild_id, button_id, name, role_id, role_managed, announce_channel_id, welcome_message, password_enc)
    values (${button.guild_id}, ${button.id}, ${name}, ${roleId}, ${roleManaged}, ${announceChannelId},
      ${clean(input.welcomeMessage, 1500)}, ${encrypt(password)})
    returning *`;
  if (opts.publish !== false) await publishPanel(button.panel_id);
  return code!;
}

export async function updateCode(code: Code, input: CodeInput, actor: Actor): Promise<Code> {
  const roleId = input.roleId ?? code.role_id;
  const announceChannelId = input.announceChannelId === undefined ? code.announce_channel_id : input.announceChannelId || null;
  const roleChanged = roleId !== code.role_id;
  await checkCodesAccess([code], actor);
  if (roleChanged) await checkRole(code.guild_id, roleId, actor);
  if (announceChannelId && announceChannelId !== code.announce_channel_id) await checkPanelChannel(code.guild_id, announceChannelId, actor);

  const password = (input.password ?? "").trim();
  const [updated] = await sql<Code[]>`
    update codes set
      name = ${input.name === undefined ? code.name : clean(input.name, 80)},
      role_id = ${roleId}, role_managed = ${roleChanged ? false : code.role_managed},
      announce_channel_id = ${announceChannelId},
      welcome_message = ${input.welcomeMessage === undefined ? code.welcome_message : clean(input.welcomeMessage, 1500)},
      password_enc = ${password ? encrypt(password) : code.password_enc},
      password_hash = ${password ? null : code.password_hash},
      updated_at = now()
    where id = ${code.id} returning *`;
  return updated!;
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
  if (kind === "unlock" && code.announce_channel_id) {
    await rest
      .post(Routes.channelMessages(code.announce_channel_id), {
        body: { content: t(`👋 <@${userId}> joined <@&${code.role_id}>.`, `👋 <@${userId}> a rejoint <@&${code.role_id}>.`), allowed_mentions: { users: [userId] } },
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
