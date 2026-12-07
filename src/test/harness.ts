/**
 * Test harness: fake Discord, environment, then the app modules (imported after the env is set).
 * Integration tests need TEST_DATABASE_URL pointing at a throwaway Postgres database.
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { after } from "node:test";
import { FakeDiscord, snowflake, type OAuthUser } from "./fake-discord.js";

export { snowflake };

const APP_ID = "100000000000000001";
export const OWNER_ID = "900000000000000009";

export const fake = new FakeDiscord(APP_ID);
await fake.start();

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const rawPublic = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");

export const dbUrl = process.env.TEST_DATABASE_URL;
export const hasDb = !!dbUrl;
// Integration tests skip without a database; in CI that would hide them.
if (process.env.CI && !hasDb) throw new Error("TEST_DATABASE_URL is required in CI");

Object.assign(process.env, {
  DISCORD_APP_ID: APP_ID,
  DISCORD_PUBLIC_KEY: rawPublic,
  DISCORD_CLIENT_SECRET: "test-secret",
  DISCORD_TOKEN: "test-bot-token",
  PUBLIC_URL: "https://lockroom.test",
  DATABASE_URL: dbUrl ?? "postgres://nobody@127.0.0.1:1/none",
  ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  OWNER_IDS: OWNER_ID,
  DISCORD_API_URL: fake.url,
  LEGAL_CONTACT: "privacy@example.test",
  LEGAL_HOST_NAME: "Example Host",
});
delete process.env.LEGAL_PUBLISHER;

export const { config } = await import("../config.js");
export const { sql, migrate } = await import("../db.js");
export const { app } = await import("../server.js");
export const store = await import("../panels/store.js");
export const service = await import("../panels/service.js");
export const discordRest = await import("../discord/rest.js");
const { clearWriteLimits } = await import("../web/api.js");
const { encryptCode } = await import("../panels/password.js");

if (hasDb) await migrate();
// The pool keeps the process alive otherwise.
after(() => sql.end({ timeout: 1 }));

/** Clean database, fake Discord and caches: each test starts from nothing. */
export async function reset(): Promise<void> {
  fake.reset();
  discordRest.clearCache();
  clearWriteLimits();
  if (hasDb) await sql`truncate guilds, sessions restart identity cascade`;
}

export interface TestSession {
  id: string;
  cookie: string;
  csrf: string;
  userId: string;
  token: string;
}

/** Inserts a logged-in session as the OAuth callback would. */
export async function login(user: Partial<OAuthUser> & { id?: string } = {}): Promise<TestSession> {
  const u: OAuthUser = { id: user.id ?? snowflake(), username: user.username ?? "tester", avatar: null, guilds: user.guilds ?? [] };
  const token = `token-${snowflake()}`;
  fake.tokens.set(token, u);
  const id = randomBytes(32).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  await sql`
    insert into sessions (id, user_id, username, avatar, access_token, guilds, csrf, expires_at)
    values (${createHash("sha256").update(id).digest("base64url")}, ${u.id}, ${u.username}, ${null},
            ${encryptCode(token, config.encryptionKey)}, ${sql.json(u.guilds)}, ${csrf}, now() + interval '7 days')`;
  return { id, cookie: `lr_sid=${id}`, csrf, userId: u.id, token };
}

/** Partial guild entry as Discord's /users/@me/guilds returns it. */
export const userGuild = (g: { id: string; name: string }, perms: bigint, owner = false) => ({ id: g.id, name: g.name, icon: null, permissions: String(perms), owner });

export async function call(
  method: string,
  path: string,
  opts: { session?: TestSession; body?: unknown; csrf?: string | false; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.session) headers.cookie = opts.session.cookie;
  if (opts.session && method !== "GET" && opts.csrf !== false) headers["x-csrf-token"] = opts.csrf || opts.session.csrf;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
}

/** Signs an interaction body like Discord does. */
export function signed(body: unknown, opts: { timestamp?: number; tamper?: boolean } = {}): RequestInit {
  const raw = JSON.stringify(body);
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const signature = sign(null, Buffer.from(timestamp + raw), privateKey).toString("hex");
  return {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature-ed25519": signature, "x-signature-timestamp": timestamp },
    body: opts.tamper ? raw.replace("}", ',"x":1}') : raw,
  };
}

export async function interact(body: Record<string, unknown>): Promise<{ status: number; json: any }> {
  const res = await app.request("/interactions", signed({ id: snowflake(), application_id: APP_ID, token: `itoken-${snowflake()}`, version: 1, ...body }));
  return { status: res.status, json: res.status === 200 ? await res.json() : await res.text() };
}

/** A guild member as interactions carry it. */
export function memberOf(userId: string, roles: string[] = [], permissions = "0") {
  return { user: { id: userId, username: `user${userId.slice(-4)}`, global_name: null, avatar: null }, roles, permissions, nick: null };
}

/** A fake guild with one panel, one button and one code, stored like the dashboard would. */
export async function seed(opts: { password?: string; maxAttempts?: number; cooldown?: number; announce?: boolean } = {}) {
  const g = fake.addGuild();
  const role = fake.addRole(g, { name: "Member", position: 10 });
  const channel = g.channels[0]!;
  await store.upsertGuild(g.id, g.name, null);
  const [panel] = await sql<{ id: string }[]>`
    insert into panels (guild_id, channel_id, title) values (${g.id}, ${channel.id}, 'Panel') returning id`;
  const [button] = await sql<{ id: string }[]>`
    insert into buttons (guild_id, panel_id, label, max_attempts, cooldown_seconds)
    values (${g.id}, ${panel!.id}, 'Enter', ${opts.maxAttempts ?? 3}, ${opts.cooldown ?? 300}) returning id`;
  const [code] = await sql<{ id: string }[]>`
    insert into codes (guild_id, button_id, role_id, announce_channel_id, password_enc)
    values (${g.id}, ${button!.id}, ${role.id}, ${opts.announce ? channel.id : null},
            ${service.encrypt(opts.password ?? "open sesame")}) returning id`;
  return { g, role, channel, panelId: panel!.id, buttonId: button!.id, codeId: code!.id };
}

/** Waits for fire-and-forget work (token revocation, notifications) to land. */
export async function eventually(check: () => boolean | Promise<boolean>, timeoutMs = 2000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 10));
  }
}
