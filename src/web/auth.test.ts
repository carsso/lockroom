import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, describe, test } from "node:test";
import { app, call, config, eventually, fake, hasDb, login, reset, snowflake, sql } from "../test/harness.js";

const cookieOf = (res: Response, name: string) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));

async function startLogin(next: string) {
  const res = await app.request(`/auth/login?next=${encodeURIComponent(next)}`);
  const location = new URL(res.headers.get("location")!);
  const cookie = cookieOf(res, "lr_oauth")!;
  return { res, location, state: location.searchParams.get("state")!, cookie: cookie.split(";")[0]! };
}

describe("OAuth login", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("login redirects to Discord with a state kept in an HttpOnly cookie", async () => {
    const { res, location, state, cookie } = await startLogin("/guilds/1");
    assert.equal(res.status, 302);
    assert.equal(location.origin + location.pathname, "https://discord.com/oauth2/authorize");
    assert.equal(location.searchParams.get("client_id"), config.appId);
    assert.equal(state.length, 32);
    assert.match(cookieOf(res, "lr_oauth")!, /HttpOnly/i);
    assert.match(cookieOf(res, "lr_oauth")!, /Secure/i);
    assert.ok(cookie.startsWith("lr_oauth="));
  });

  test("the callback refuses a state that doesn't match", async () => {
    const { cookie } = await startLogin("/");
    const res = await app.request(`/auth/callback?code=x&state=${"a".repeat(32)}`, { headers: { cookie } });
    assert.equal(res.headers.get("location"), "/?login=failed");
  });

  test("a full login stores a hashed session id and an encrypted token, then goes to next", async () => {
    const user = { id: snowflake(), username: "alice", avatar: null, guilds: [] };
    fake.oauthCodes.set("good-code", user);
    const { state, cookie } = await startLogin("/guilds/42?tab=1");
    const res = await app.request(`/auth/callback?code=good-code&state=${state}`, { headers: { cookie } });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/guilds/42?tab=1");
    const sid = cookieOf(res, "lr_sid")!.split(";")[0]!.slice("lr_sid=".length);
    const [row] = await sql<{ id: string; access_token: string; user_id: string }[]>`select id, access_token, user_id from sessions`;
    assert.equal(row!.user_id, user.id);
    assert.equal(row!.id, createHash("sha256").update(sid).digest("base64url"));
    assert.ok(!row!.access_token.startsWith("token-"), "token not stored in clear");
    const me = await app.request("/api/me", { headers: { cookie: `lr_sid=${sid}` } });
    assert.equal(((await me.json()) as any).user.username, "alice");
  });

  test("an unsafe next falls back to the home page", async () => {
    fake.oauthCodes.set("c2", { id: snowflake(), username: "bob", avatar: null, guilds: [] });
    const { state, cookie } = await startLogin("//evil.example/x");
    const res = await app.request(`/auth/callback?code=c2&state=${state}`, { headers: { cookie } });
    assert.equal(res.headers.get("location"), "/");
  });

  test("logout deletes the session and revokes the Discord token", async () => {
    const s = await login();
    const res = await call("POST", "/auth/logout", { session: s });
    assert.equal(res.status, 200);
    assert.equal((await sql`select 1 from sessions`).length, 0);
    await eventually(() => fake.revoked.length > 0);
    assert.deepEqual(fake.revoked, [s.token]);
    assert.equal((await call("GET", "/api/me", { session: s })).status, 401);
  });

  test("expired sessions are refused", async () => {
    const s = await login();
    await sql`update sessions set expires_at = now() - interval '1 second'`;
    assert.equal((await call("GET", "/api/me", { session: s })).status, 401);
  });

  test("invite links can target one server only with a numeric id", async () => {
    const one = new URL((await app.request("/auth/invite?guild_id=123")).headers.get("location")!);
    assert.equal(one.searchParams.get("guild_id"), "123");
    assert.equal(one.searchParams.get("disable_guild_select"), "true");
    const bad = new URL((await app.request("/auth/invite?guild_id=1%26x")).headers.get("location")!);
    assert.equal(bad.searchParams.get("guild_id"), null);
  });
});
