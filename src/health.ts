import { Routes } from "discord-api-types/v10";
import { sql } from "./db.js";
import { rest } from "./discord/rest.js";

export interface DeepHealth {
  ok: boolean;
  database: "ok" | "down";
  discord: "ok" | "down";
}

let last: { at: number; value: Promise<DeepHealth> } | null = null;

/** Database answers and Discord's API is reachable with the bot token. Cached 30 s so probes can't hammer Discord. */
export function deepHealth(): Promise<DeepHealth> {
  if (!last || Date.now() - last.at > 30_000) last = { at: Date.now(), value: check() };
  return last.value;
}

/** Tests only. */
export const clearHealthCache = () => (last = null);

async function check(): Promise<DeepHealth> {
  const signal = AbortSignal.timeout(5_000);
  const [database, discord] = await Promise.all([
    sql`select 1`.then(() => "ok" as const, () => "down" as const),
    rest.get(Routes.user(), { signal }).then(() => "ok" as const, () => "down" as const),
  ]);
  return { ok: database === "ok" && discord === "ok", database, discord };
}
