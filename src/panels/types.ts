import type { Lang, Text } from "../i18n.js";

/** The Discord message. */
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
  webhook_id: string | null;
  /** Encrypted with ENCRYPTION_KEY. */
  webhook_token: string | null;
  /** Webhook author the message was posted as ("name\navatar URL"); null when posted by the bot. */
  posted_as: string | null;
  created_at: Date;
  updated_at: Date;
}

/** A button on a panel: its look and limits. Holds one or more codes. */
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
  created_at: Date;
  updated_at: Date;
}

/** What members type. Each code assigns a role, and may open a channel. */
export interface Code {
  id: string;
  guild_id: string;
  button_id: string;
  /** Optional label shown to admins, e.g. "Team A". */
  name: string | null;
  role_id: string;
  role_managed: boolean;
  /** Arrivals are announced there; null for none. */
  announce_channel_id: string | null;
  welcome_message: string | null;
  password_hash: string | null;
  password_enc: string | null;
  created_at: Date;
  updated_at: Date;
}

export type EventKind = "unlock" | "fail" | "cooldown" | "release" | "revoke";

/** Shown to the person who triggered it, in their language. */
export class UserError extends Error {
  /** Optional way out, e.g. the link that grants a missing permission. */
  constructor(
    public text: Text,
    public link?: { url: string; label: Text },
  ) {
    super(text.en);
  }
  in(lang: Lang): string {
    return this.text[lang];
  }
}

export const DEFAULT_COLOR = 0xf5a524;
export const MAX_BUTTONS_PER_PANEL = 20;
export const MAX_CODES_PER_BUTTON = 25;
export const MAX_PANELS_PER_GUILD = 50;
/** Uploaded panel images and avatars, all panels of a server together. */
export const MAX_IMAGE_BYTES_PER_GUILD = 50 * 1024 * 1024;
