import { DiscordAPIError } from "@discordjs/rest";

// Webhook and interaction routes carry a token in their path.
const TOKEN_PATH = /\/(webhooks|interactions)\/(\d+)\/[^/?\s]+/g;

export const redact = (text: string) => text.replace(TOKEN_PATH, "/$1/$2/***");

/** Logs an error without the tokens a Discord request URL may hold. */
export function logError(message: string, err: unknown): void {
  if (err instanceof DiscordAPIError) {
    console.error(message, `DiscordAPIError ${err.status} ${err.code} ${err.method} ${redact(err.url)}: ${err.message}`);
  } else if (err instanceof Error) {
    console.error(message, redact(err.stack ?? `${err.name}: ${err.message}`));
  } else {
    console.error(message, err);
  }
}
