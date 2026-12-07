import { reactive } from "vue";
import { lang, t, type Lang } from "./i18n";

export interface Me {
  user: { id: string; username: string; avatar: string | null };
  owner: boolean;
  csrf: string;
}

export interface GuildSummary {
  id: string;
  name: string;
  icon: string | null;
  botPresent: boolean;
  buttons: number;
  /** Bot gone, data still stored. */
  leftData?: boolean;
  admin?: boolean;
}

export interface Channel {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
  position: number;
  canPost: boolean;
  canWebhook: boolean;
}

export interface Role {
  id: string;
  name: string;
  color: number;
  position: number;
  assignable: boolean;
}

export interface Panel {
  id: string;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  title: string;
  description: string;
  color: number;
  image_url: string | null;
  bot_name: string | null;
  bot_avatar_url: string | null;
  posted_as: string | null;
}

export interface Code {
  id: string;
  button_id: string;
  name: string | null;
  role_id: string;
  role_managed: boolean;
  announce_channel_id: string | null;
  welcome_message: string | null;
  code_readable: boolean;
  /** The viewer can't manage this code (role or channel above their permissions). */
  locked?: boolean;
  last_unlock: string | null;
}

export interface Button {
  id: string;
  guild_id: string;
  panel_id: string;
  position: number;
  label: string;
  emoji: string | null;
  style: number;
  description: string;
  enabled: boolean;
  case_sensitive: boolean;
  max_attempts: number;
  cooldown_seconds: number;
  fails_24h: number;
  codes: Code[];
}

export interface CustomEmoji {
  id: string;
  name: string;
  animated: boolean;
}

export interface GuildDetail {
  guild: { id: string; name: string; icon: string | null; lang: Lang };
  bot: { manageRoles: boolean; topRolePosition: number; nick: string | null; username: string; avatarUrl: string; customAvatar: boolean; missing: string[]; inviteUrl: string };
  channels: Channel[];
  roles: Role[];
  emojis: CustomEmoji[];
  settings: { log_channel_id: string | null; language: Lang | null };
  panels: Panel[];
  buttons: Button[];
}

export interface Event {
  kind: "unlock" | "fail" | "cooldown" | "release" | "revoke";
  code_id: string | null;
  created_at: string;
}

export const session = reactive<{ me: Me | null; loaded: boolean }>({ me: null, loaded: false });

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fix?: { url: string; label: string },
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { "X-Lang": lang.value, "X-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && session.me) headers["X-CSRF-Token"] = session.me.csrf;
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    session.me = null;
    if (!location.pathname.startsWith("/login")) location.href = `/login?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
  }
  if (!res.ok) throw new ApiError(res.status, data.error ?? t.value.common.error(res.status), data.fix);
  return data as T;
}

export async function loadMe(): Promise<Me | null> {
  try {
    session.me = await api<Me>("/me");
  } catch {
    session.me = null;
  }
  session.loaded = true;
  return session.me;
}

export async function logout(): Promise<void> {
  await fetch("/auth/logout", { method: "POST" });
  session.me = null;
  location.href = "/login";
}

export const guildIcon = (g: { id: string; icon: string | null }, size = 96) =>
  g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.${g.icon.startsWith("a_") ? "gif" : "png"}?size=${size}` : null;

export const avatarUrl = (u: { id: string; avatar: string | null }) =>
  u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(u.id) >> 22n) % 6}.png`;

export const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

export function relative(date: string | Date | null | undefined): string {
  if (!date) return t.value.common.never;
  const diff = (new Date(date).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang.value, { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, secs] of units) if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  return t.value.common.justNow;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Random code without look-alike characters, e.g. K7PD-4QXM-9MZA. */
export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}
