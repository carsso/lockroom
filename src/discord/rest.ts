import { DiscordAPIError, REST } from "@discordjs/rest";
import {
  Routes,
  type APIChannel,
  type APIGuild,
  type APIGuildMember,
  type APIPartialGuild,
  type APIRole,
  type APIUser,
} from "discord-api-types/v10";
import { config } from "../config.js";

export const rest = new REST({ version: "10", api: config.discordApi }).setToken(config.token);

export const botUserId = config.appId;

export function apiErrorCode(err: unknown): number | undefined {
  return err instanceof DiscordAPIError && typeof err.code === "number" ? err.code : undefined;
}

// Tiny TTL cache so the web UI doesn't hammer Discord on every page load.
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Tests only: forget everything cached. */
export const clearCache = () => cache.clear();

export function invalidate(prefix: string): void {
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
}

/** Drops entries older than a few seconds: a user-triggered refresh can't hammer Discord. */
function refresh(key: string): void {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at > 10_000) cache.delete(key);
}

/** Exact keys of one guild, so a guild id can't act as a prefix of others. */
export function invalidateGuild(guildId: string): void {
  for (const suffix of ["", ":channels", ":roles", ":bot"]) refresh(`guild:${guildId}${suffix}`);
}

export const refreshBotGuilds = () => refresh("bot-guilds");

export function botGuilds(): Promise<APIPartialGuild[]> {
  return cached("bot-guilds", 60_000, async () => {
    const all: APIPartialGuild[] = [];
    let after: string | undefined;
    for (;;) {
      const query = new URLSearchParams({ limit: "200" });
      if (after) query.set("after", after);
      const page = (await rest.get(Routes.userGuilds(), { query })) as APIPartialGuild[];
      all.push(...page);
      if (page.length < 200) return all;
      after = page[page.length - 1]!.id;
    }
  });
}

export function guild(guildId: string): Promise<APIGuild> {
  return cached(`guild:${guildId}`, 30_000, () => rest.get(Routes.guild(guildId)) as Promise<APIGuild>);
}

export function guildChannels(guildId: string): Promise<APIChannel[]> {
  return cached(`guild:${guildId}:channels`, 15_000, () => rest.get(Routes.guildChannels(guildId)) as Promise<APIChannel[]>);
}

export function guildRoles(guildId: string): Promise<APIRole[]> {
  return cached(`guild:${guildId}:roles`, 15_000, () => rest.get(Routes.guildRoles(guildId)) as Promise<APIRole[]>);
}

export function botMember(guildId: string): Promise<APIGuildMember> {
  return cached(`guild:${guildId}:bot`, 30_000, () => rest.get(Routes.guildMember(guildId, botUserId)) as Promise<APIGuildMember>);
}

export function botUser(): Promise<APIUser> {
  return cached("bot-user", 3_600_000, () => rest.get(Routes.user()) as Promise<APIUser>);
}

export function avatarUrl(user: APIUser): string {
  return user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=256`
    : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(user.id) >> 22n) % 6}.png`;
}

/** The bot's avatar on one server, falling back to its global one. */
export function memberAvatarUrl(guildId: string, member: APIGuildMember): string {
  return member.avatar && member.user
    ? `https://cdn.discordapp.com/guilds/${guildId}/users/${member.user.id}/avatars/${member.avatar}.png?size=256`
    : avatarUrl(member.user);
}

export function guildIconUrl(guildId: string, icon: string | null | undefined): string | null {
  return icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=128` : null;
}
