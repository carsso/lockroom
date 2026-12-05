import { createHash, randomBytes } from "node:crypto";
import { PermissionFlagsBits, type APIUser, type RESTAPIPartialCurrentUserGuild } from "discord-api-types/v10";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { config, secureCookies } from "../config.js";
import { sql } from "../db.js";
import { canManageGuild, REQUIRED_PERMISSIONS } from "../discord/permissions.js";
import { decryptCode, encryptCode } from "../panels/password.js";

export interface Session {
  id: string;
  user_id: string;
  username: string;
  avatar: string | null;
  access_token: string;
  guilds: { id: string; name: string; icon: string | null; permissions: string; owner: boolean }[];
  guilds_fetched_at: Date;
  csrf: string;
}

export type AppEnv = { Variables: { session: Session } };

const SESSION_COOKIE = "lr_sid";
const STATE_COOKIE = "lr_oauth";
const SESSION_DAYS = 7;
// Past this age, a guild list Discord can't refresh no longer grants access.
const GUILDS_MAX_AGE_MS = 30 * 60_000;
const API = `${config.discordApi}/v10`;
const redirectUri = `${config.publicUrl}/auth/callback`;

const BOT_PERMISSIONS = REQUIRED_PERMISSIONS.reduce((all, p) => all | p.flag, 0n);

async function discord<T>(path: string, accessToken: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 401) throw new SessionExpired();
  if (!res.ok) throw new Error(`Discord ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

class SessionExpired extends Error {}

async function fetchGuilds(accessToken: string): Promise<Session["guilds"]> {
  const guilds = await discord<RESTAPIPartialCurrentUserGuild[]>("/users/@me/guilds", accessToken);
  return guilds.map((g) => ({ id: g.id, name: g.name, icon: g.icon, permissions: g.permissions, owner: g.owner }));
}

/** The cookie holds the session id; the database only its hash. */
const sessionKey = (id: string) => createHash("sha256").update(id).digest("base64url");
const sealToken = (token: string) => encryptCode(token, config.encryptionKey);
const openToken = (sealed: string) => decryptCode(sealed, config.encryptionKey);

/** Only a path on this site: anything a URL parser could read as another host falls back to "/". */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  try {
    const base = new URL(config.publicUrl);
    const url = new URL(next, base);
    return url.origin === base.origin ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

export const isOwner = (s: Session) => config.ownerIds.has(s.user_id);

export function canAccessGuild(s: Session, guildId: string): boolean {
  if (isOwner(s)) return true;
  const g = s.guilds.find((x) => x.id === guildId);
  return !!g && (g.owner || canManageGuild(g.permissions));
}

export const auth = new Hono<AppEnv>();

auth.get("/login", (c) => {
  const state = randomBytes(16).toString("hex");
  setCookie(c, STATE_COOKIE, JSON.stringify({ state, next: safeNext(c.req.query("next")) }), {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "Lax",
    path: "/auth",
    maxAge: 600,
  });
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.appId,
    scope: "identify guilds",
    redirect_uri: redirectUri,
    state,
    prompt: "none",
  }).toString();
  return c.redirect(url.toString());
});

auth.get("/callback", async (c) => {
  const raw = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, { path: "/auth" });
  let saved: { state: string; next: string } | null = null;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    saved = null;
  }
  const code = c.req.query("code");
  const state = c.req.query("state");
  if (!saved || !code || typeof saved.state !== "string" || saved.state.length !== 32 || state !== saved.state) return c.redirect("/?login=failed");

  const tokenRes = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.appId,
      client_secret: config.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenRes.ok) {
    console.error("OAuth2 token exchange failed", tokenRes.status, await tokenRes.text());
    return c.redirect("/?login=failed");
  }
  const token = (await tokenRes.json()) as { access_token: string };
  const [user, guilds] = await Promise.all([discord<APIUser>("/users/@me", token.access_token), fetchGuilds(token.access_token)]);

  const id = randomBytes(32).toString("base64url");
  await sql`delete from sessions where expires_at < now()`;
  await sql`
    insert into sessions (id, user_id, username, avatar, access_token, guilds, csrf, expires_at)
    values (${sessionKey(id)}, ${user.id}, ${user.global_name ?? user.username}, ${user.avatar}, ${sealToken(token.access_token)},
            ${sql.json(guilds)}, ${randomBytes(24).toString("base64url")}, now() + ${`${SESSION_DAYS} days`}::interval)`;
  setCookie(c, SESSION_COOKIE, id, { httpOnly: true, secure: secureCookies, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86400 });
  return c.redirect(safeNext(saved.next));
});

auth.post("/logout", async (c) => {
  const id = getCookie(c, SESSION_COOKIE);
  if (id) {
    const [row] = await sql<{ access_token: string }[]>`delete from sessions where id = ${sessionKey(id)} returning access_token`;
    if (row) void revokeToken(row.access_token);
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true });
});

/** Ends every session of a user (all devices) and revokes their Discord tokens. */
export async function endAllSessions(c: Context, userId: string): Promise<void> {
  const rows = await sql<{ access_token: string }[]>`delete from sessions where user_id = ${userId} returning access_token`;
  for (const row of rows) void revokeToken(row.access_token);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

auth.get("/invite", (c) => {
  const url = new URL("https://discord.com/oauth2/authorize");
  const params = new URLSearchParams({
    client_id: config.appId,
    scope: "bot applications.commands",
    permissions: String(BOT_PERMISSIONS),
    integration_type: "0",
  });
  const guildId = c.req.query("guild_id");
  if (guildId && /^\d+$/.test(guildId)) {
    params.set("guild_id", guildId);
    params.set("disable_guild_select", "true");
  }
  url.search = params.toString();
  return c.redirect(url.toString());
});

/** Best effort: Discord forgets the token at logout. */
async function revokeToken(sealed: string): Promise<void> {
  try {
    await fetch(`${API}/oauth2/token/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.appId, client_secret: config.clientSecret, token: openToken(sealed), token_type_hint: "access_token" }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.error("Token revocation failed", err instanceof Error ? err.message : err);
  }
}

// One guild refresh at a time per session, however many requests arrive together.
const refreshing = new Map<string, Promise<Session["guilds"]>>();

async function loadSession(c: Context): Promise<Session | null> {
  const id = getCookie(c, SESSION_COOKIE);
  if (!id) return null;
  const key = sessionKey(id);
  const [session] = await sql<Session[]>`select * from sessions where id = ${key} and expires_at > now()`;
  if (!session) return null;
  // Guild permissions can change; refresh them every few minutes.
  const age = Date.now() - session.guilds_fetched_at.getTime();
  if (age > 5 * 60_000) {
    try {
      let pending = refreshing.get(key);
      if (!pending) {
        pending = fetchGuilds(openToken(session.access_token)).finally(() => refreshing.delete(key));
        refreshing.set(key, pending);
      }
      session.guilds = await pending;
      await sql`update sessions set guilds = ${sql.json(session.guilds)}, guilds_fetched_at = now() where id = ${key}`;
    } catch (err) {
      if (err instanceof SessionExpired) {
        await sql`delete from sessions where id = ${key}`;
        return null;
      }
      console.error("Guild refresh failed", err instanceof Error ? err.message : err);
      // A stale list may grant a server the user no longer manages.
      if (age > GUILDS_MAX_AGE_MS) return null;
    }
  }
  return session;
}

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await loadSession(c);
  if (!session) return c.json({ error: "Connexion requise." }, 401);
  if (c.req.method !== "GET" && c.req.header("x-csrf-token") !== session.csrf) {
    return c.json({ error: "Jeton CSRF invalide, recharge la page." }, 403);
  }
  c.set("session", session);
  await next();
};
