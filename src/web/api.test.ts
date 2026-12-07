import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { app, call, discordRest, eventually, fake, hasDb, login, OWNER_ID, reset, seed, snowflake, sql, store, userGuild } from "../test/harness.js";
import type { FakeGuild } from "../test/fake-discord.js";

const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });

/** Guild owner session: allowed everything. */
async function ownerOf(g: FakeGuild) {
  const s = await login({ id: g.owner_id, guilds: [userGuild(g, P.Administrator, true)] });
  fake.addMember(g, [], g.owner_id);
  return s;
}

/** Manager with Manage Server (and optionally Manage Roles) whose top role sits at `position`. */
async function managerOf(g: FakeGuild, opts: { manageRoles?: boolean; position?: number } = {}) {
  const perms = P.ManageGuild | (opts.manageRoles ? P.ManageRoles : 0n);
  const role = fake.addRole(g, { name: "Staff", permissions: String(perms), position: opts.position ?? 5 });
  const m = fake.addMember(g, [role.id]);
  // Roles are cached for a few seconds; a role added mid-test must be seen.
  discordRest.clearCache();
  return login({ id: m.user.id, guilds: [userGuild(g, perms)] });
}

describe("API basics", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("security headers are set", async () => {
    const res = await app.request("/health");
    assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'self'.*frame-ancestors 'none'/);
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.match(res.headers.get("strict-transport-security") ?? "", /max-age=/);
  });

  test("the deep health check reports the database and Discord", async () => {
    const { clearHealthCache } = await import("../health.js");
    clearHealthCache();
    assert.deepEqual(await json(await app.request("/health/deep")), { status: 200, body: { status: "ok", database: "ok", discord: "ok" } });
    clearHealthCache();
    fake.failNext("GET", /^\/users\/@me$/, 50001);
    assert.deepEqual(await json(await app.request("/health/deep")), { status: 503, body: { status: "down", database: "ok", discord: "down" } });
  });

  test("the legal endpoint is public and holds no secret", async () => {
    const { status, body } = await json(await app.request("/api/legal"));
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["contact", "hostAddress", "hostName", "hostPhone", "publisher"]);
    assert.equal(body.publisher, null);
  });

  test("the API needs a session, and a CSRF token for writes", async () => {
    assert.equal((await call("GET", "/api/me")).status, 401);
    const s = await login();
    assert.equal((await call("GET", "/api/me", { session: s })).status, 200);
    assert.equal((await call("DELETE", "/api/me/data", { session: s, csrf: false })).status, 403);
    assert.equal((await call("DELETE", "/api/me/data", { session: s, csrf: "wrong" })).status, 403);
  });

  test("bot owners alone see the overview", async () => {
    assert.equal((await call("GET", "/api/admin/overview", { session: await login() })).status, 403);
    assert.equal((await call("GET", "/api/admin/overview", { session: await login({ id: OWNER_ID }) })).status, 200);
  });
});

describe("server access", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("the server list holds only servers the user manages", async () => {
    const managed = fake.addGuild();
    const left = { id: snowflake(), name: "Gone" };
    await store.upsertGuild(left.id, left.name, null);
    const s = await login({
      guilds: [userGuild(managed, P.ManageGuild), userGuild({ id: snowflake(), name: "Member only" }, 0n), userGuild(left, P.Administrator)],
    });
    const { body } = await json(await call("GET", "/api/guilds", { session: s }));
    const byId = Object.fromEntries(body.mine.map((g: any) => [g.id, g]));
    assert.deepEqual(Object.keys(byId).sort(), [managed.id, left.id].sort());
    assert.equal(byId[managed.id].botPresent, true);
    assert.equal(byId[managed.id].admin, false);
    assert.equal(byId[left.id].leftData, true);
    assert.equal(byId[left.id].admin, true);
  });

  test("a server page needs Manage Server and the bot present", async () => {
    const g = fake.addGuild();
    assert.equal((await call("GET", `/api/guilds/${g.id}`, { session: await login() })).status, 403);
    const absent = { id: snowflake(), name: "No bot" };
    assert.equal((await call("GET", `/api/guilds/${absent.id}`, { session: await login({ guilds: [userGuild(absent, P.ManageGuild)] }) })).status, 404);
    const { status, body } = await json(await call("GET", `/api/guilds/${g.id}`, { session: await managerOf(g) }));
    assert.equal(status, 200);
    assert.ok(body.channels.some((c: any) => c.id === g.channels[0]!.id));
  });

  test("a server page lists only the channels the manager can see", async () => {
    const g = fake.addGuild();
    const secret = fake.addChannel(g, { name: "secret", permission_overwrites: [{ id: g.id, type: 0, allow: "0", deny: String(P.ViewChannel) }] });
    const { body } = await json(await call("GET", `/api/guilds/${g.id}`, { session: await managerOf(g) }));
    assert.ok(body.channels.some((c: any) => c.id === g.channels[0]!.id));
    assert.ok(!body.channels.some((c: any) => c.id === secret.id));
    const { body: all } = await json(await call("GET", `/api/guilds/${g.id}`, { session: await ownerOf(g) }));
    assert.ok(all.channels.some((c: any) => c.id === secret.id));
  });

  test("writes are limited per user and minute", async () => {
    const g = fake.addGuild();
    const s = await managerOf(g);
    for (let n = 0; n < 60; n++) assert.equal((await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: {} })).status, 200);
    const res = await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: {} });
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("retry-after")) > 0);
    assert.equal((await call("GET", `/api/guilds/${g.id}`, { session: s })).status, 200);
  });

  test("a server page lists the custom emoji the bot can use", async () => {
    const g = fake.addGuild();
    g.emojis = [
      { id: snowflake(), name: "blob" },
      { id: snowflake(), name: "dance", animated: true },
      { id: snowflake(), name: "gone", available: false },
    ];
    const { body } = await json(await call("GET", `/api/guilds/${g.id}`, { session: await managerOf(g) }));
    assert.deepEqual(body.emojis, [
      { id: g.emojis[0]!.id, name: "blob", animated: false },
      { id: g.emojis[1]!.id, name: "dance", animated: true },
    ]);
  });

  test("the log channel must belong to the server", async () => {
    const g = fake.addGuild();
    const other = fake.addGuild();
    const s = await managerOf(g);
    const bad = await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { logChannelId: other.channels[0]!.id } });
    assert.equal(bad.status, 400);
    const ok = await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { logChannelId: g.channels[0]!.id } });
    assert.equal(ok.status, 200);
    assert.equal((await store.guildSettings(g.id)).log_channel_id, g.channels[0]!.id);
  });
});

describe("panels, buttons and codes", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("creating a panel and a button posts the panel on Discord", async () => {
    const g = fake.addGuild();
    const role = fake.addRole(g, { name: "VIP", position: 10 });
    const s = await ownerOf(g);
    const { body: p } = await json(await call("POST", `/api/guilds/${g.id}/panels`, { session: s, body: { channelId: g.channels[0]!.id, title: "Doors" } }));
    assert.equal(p.panel.message_id, null, "a panel without buttons stays a draft");
    assert.ok(!("webhook_token" in p.panel));
    const res = await call("POST", `/api/panels/${p.panel.id}/buttons`, { session: s, body: { button: { label: "Enter" }, code: { password: "secret", roleId: role.id } } });
    assert.equal(res.status, 200);
    const [panel] = await sql<{ message_id: string | null }[]>`select message_id from panels`;
    assert.ok(panel!.message_id && fake.messages.has(panel!.message_id));
  });

  test("a manager can't hand out a role above their own", async () => {
    const { g, panelId } = await seed();
    const high = fake.addRole(g, { name: "Mods", position: 20 });
    const s = await managerOf(g, { manageRoles: true, position: 5 });
    const res = await call("POST", `/api/panels/${panelId}/buttons`, { session: s, body: { button: { label: "X" }, code: { password: "pw", roleId: high.id } } });
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as any).error, /Manage Roles/);
  });

  test("codes above the manager's permissions are hidden and locked", async () => {
    const { g, buttonId, codeId } = await seed();
    const low = await managerOf(g, { manageRoles: true, position: 5 });
    const { body } = await json(await call("GET", `/api/buttons/${buttonId}`, { session: low }));
    assert.equal(body.codes[0].locked, true);
    assert.equal(body.codes[0].code, null);
    assert.equal((await call("PATCH", `/api/codes/${codeId}`, { session: low, body: { password: "new" } })).status, 400);
    assert.equal((await call("DELETE", `/api/buttons/${buttonId}`, { session: low })).status, 400);
    // Loosening the attempt limits would help guess the hidden code.
    assert.equal((await call("PATCH", `/api/buttons/${buttonId}`, { session: low, body: { label: "Enter", maxAttempts: 50, cooldownSeconds: 10 } })).status, 400);
    assert.equal((await store.getButton(buttonId))!.max_attempts, 3);

    const high = await managerOf(g, { manageRoles: true, position: 30 });
    const { body: seen } = await json(await call("GET", `/api/buttons/${buttonId}`, { session: high }));
    assert.equal(seen.codes[0].locked, false);
    assert.equal(seen.codes[0].code, "open sesame");
    assert.ok(!("password_enc" in seen.codes[0]));
  });

  test("a code's announcement channel is saved as is, without touching its permissions", async () => {
    const { g, panelId } = await seed();
    const role = fake.addRole(g, { name: "VIP", position: 1 });
    const room = fake.addChannel(g, { name: "arrivals" });
    const s = await managerOf(g, { manageRoles: true, position: 5 });
    const res = await json(await call("POST", `/api/panels/${panelId}/buttons`, {
      session: s,
      body: { button: { label: "X" }, code: { password: "pw", roleId: role.id, announceChannelId: room.id } },
    }));
    assert.equal(res.status, 200);
    const [code] = await sql<{ announce_channel_id: string }[]>`select announce_channel_id from codes where role_id = ${role.id}`;
    assert.equal(code!.announce_channel_id, room.id);
    assert.equal(room.permission_overwrites.length, 0);
  });

  test("a code without a role creates one only for those who may manage roles", async () => {
    const { g, panelId } = await seed();
    const s = await managerOf(g, { position: 5 });
    const before = g.roles.length;
    const res = await call("POST", `/api/panels/${panelId}/buttons`, { session: s, body: { button: { label: "X" }, code: { password: "pw" } } });
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as any).error, /Manage Roles/);
    assert.equal(g.roles.length, before);
  });

  test("panels, announcements and logs only go where the manager can post", async () => {
    const { g, panelId } = await seed();
    const s = await managerOf(g, { manageRoles: true, position: 5 });
    const hidden = fake.addChannel(g, { name: "staff", permission_overwrites: [{ id: g.id, type: 0, allow: "0", deny: String(P.SendMessages) }] });
    // Lockroom itself may post there.
    const botRole = g.roles.find((r) => r.name === "Lockroom")!;
    hidden.permission_overwrites.push({ id: botRole.id, type: 0, allow: String(P.SendMessages), deny: "0" });
    discordRest.clearCache();
    const role = fake.addRole(g, { name: "VIP", position: 1 });
    const refused = [
      await call("POST", `/api/guilds/${g.id}/panels`, { session: s, body: { channelId: hidden.id, title: "Here" } }),
      await call("PATCH", `/api/panels/${panelId}`, { session: s, body: { channelId: hidden.id, title: "Panel" } }),
      await call("POST", `/api/panels/${panelId}/buttons`, { session: s, body: { button: { label: "X" }, code: { password: "pw", roleId: role.id, announceChannelId: hidden.id } } }),
      await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { logChannelId: hidden.id } }),
    ];
    for (const res of refused) {
      assert.equal(res.status, 400);
      assert.match(((await res.json()) as any).error, /yourself/);
    }
    const owner = await ownerOf(g);
    assert.equal((await call("PATCH", `/api/guilds/${g.id}/settings`, { session: owner, body: { logChannelId: hidden.id } })).status, 200);
  });

  test("quick role creation: a bare role, for those who may manage roles", async () => {
    const { g } = await seed();
    const s = await ownerOf(g);
    const res = await json(await call("POST", `/api/guilds/${g.id}/roles`, { session: s, body: { name: "  Club  " } }));
    assert.equal(res.status, 200);
    assert.equal(res.body.role.name, "Club");
    const made = g.roles.find((r) => r.id === res.body.role.id)!;
    assert.equal(made.permissions, "0");
    assert.equal((await call("POST", `/api/guilds/${g.id}/roles`, { session: s, body: { name: " " } })).status, 400);
    const noRoles = await managerOf(g, { manageRoles: false });
    assert.equal((await call("POST", `/api/guilds/${g.id}/roles`, { session: noRoles, body: { name: "X" } })).status, 400);
    const stranger = await ownerOf(fake.addGuild());
    assert.equal((await call("POST", `/api/guilds/${g.id}/roles`, { session: stranger, body: { name: "X" } })).status, 403);
  });

  test("deleting a code keeps the role Lockroom created, and members keep it", async () => {
    const g = fake.addGuild();
    const s = await ownerOf(g);
    const { body: p } = await json(await call("POST", `/api/guilds/${g.id}/panels`, { session: s, body: { channelId: g.channels[0]!.id, title: "Doors" } }));
    const { body: b } = await json(await call("POST", `/api/panels/${p.panel.id}/buttons`, { session: s, body: { button: { label: "Enter" }, code: { password: "one", name: "Club" } } }));
    const [code] = await sql<{ id: string; role_id: string; role_managed: boolean }[]>`select id, role_id, role_managed from codes`;
    assert.ok(code!.role_managed, "role created by Lockroom");
    const member = fake.addMember(g, [code!.role_id]);
    await call("POST", `/api/buttons/${b.button.id}/codes`, { session: s, body: { password: "two", roleId: code!.role_id } });
    assert.equal((await call("DELETE", `/api/codes/${code!.id}`, { session: s })).status, 200);
    assert.ok(g.roles.some((r) => r.id === code!.role_id), "role still on Discord");
    assert.ok(member.roles.includes(code!.role_id), "member keeps it");
    assert.equal(fake.callsTo("DELETE", /\/roles\//).length, 0);
  });

  test("there is no revoke route any more", async () => {
    const { g, codeId } = await seed();
    assert.equal((await call("POST", `/api/codes/${codeId}/revoke`, { session: await ownerOf(g), body: {} })).status, 404);
  });

  test("stats carry counts only", async () => {
    const { g, buttonId, codeId } = await seed();
    await store.recordEvent(buttonId, codeId, snowflake(), "unlock");
    const { body } = await json(await call("GET", `/api/buttons/${buttonId}/stats`, { session: await ownerOf(g) }));
    assert.equal(body.stats.assigned_30d, 1);
    assert.ok(!("members" in body.stats));
    assert.ok(!("members" in body.codes[0]));
    const { body: events } = await json(await call("GET", `/api/buttons/${buttonId}`, { session: await ownerOf(g) }));
    assert.deepEqual(Object.keys(events.events[0]).sort(), ["code_id", "created_at", "kind"]);
  });
});

describe("my data", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("shows my recent failures, and erasing ends every session", async () => {
    const { buttonId } = await seed();
    const s = await login({ username: "carol" });
    const other = await login({ id: s.userId });
    await store.recordEvent(buttonId, null, s.userId, "fail");
    const { body } = await json(await call("GET", "/api/me/data", { session: s }));
    assert.equal(body.user.id, s.userId);
    assert.equal(body.events.length, 1);
    assert.equal(body.sessions.length, 2);
    assert.ok(!JSON.stringify(body).includes("token-"), "no token in the export");

    const res = await call("DELETE", "/api/me/data", { session: s });
    assert.equal(res.status, 200);
    assert.match(res.headers.getSetCookie().join(), /lr_sid=;/);
    assert.equal((await sql`select 1 from sessions`).length, 0);
    assert.equal((await call("GET", "/api/me", { session: other })).status, 401);
    await eventually(() => fake.revoked.length === 2);
    const [{ n } = { n: -1 }] = await sql<{ n: number }[]>`select count(*)::int as n from events where user_id = ${s.userId}`;
    assert.equal(n, 1, "recent failures stay so a lockout can't be lifted");
  });
});

describe("server data", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("export: code values only for codes the manager may see, no member IDs", async () => {
    const { g, buttonId } = await seed();
    await store.recordEvent(buttonId, null, snowflake(), "fail");
    const owner = await json(await call("GET", `/api/guilds/${g.id}/export`, { session: await ownerOf(g) }));
    assert.equal(owner.body.codes[0].code, "open sesame");
    assert.ok(!("user_id" in owner.body.events[0]));
    assert.ok(!JSON.stringify(owner.body).includes("webhook_token"));
    const low = await json(await call("GET", `/api/guilds/${g.id}/export`, { session: await managerOf(g, { manageRoles: true, position: 5 }) }));
    assert.equal(low.status, 200);
    assert.equal(low.body.codes[0].code, null);
  });

  test("erase: admins only; removes panels, roles stay", async () => {
    const { g, role, panelId } = await seed();
    const owner = await ownerOf(g);
    await call("POST", `/api/panels/${panelId}/republish`, { session: owner, body: {} });
    const member = fake.addMember(g, [role.id]);
    const [{ message_id } = { message_id: "" }] = await sql<{ message_id: string }[]>`select message_id from panels`;
    assert.ok(fake.messages.has(message_id));

    assert.equal((await call("DELETE", `/api/guilds/${g.id}/data`, { session: await managerOf(g, { manageRoles: true, position: 40 }) })).status, 403);
    assert.equal((await call("DELETE", `/api/guilds/${g.id}/data`, { session: owner })).status, 200);

    assert.ok(!fake.messages.has(message_id), "panel message deleted");
    assert.ok(g.roles.some((r) => r.id === role.id) && member.roles.includes(role.id), "role kept");
    for (const table of ["guilds", "panels", "buttons", "codes", "events"]) {
      assert.equal((await sql.unsafe(`select 1 from ${table}`)).length, 0, table);
    }
  });

  test("erase after the bot left: judged on the session's server list", async () => {
    const gone = { id: snowflake(), name: "Gone" };
    await store.upsertGuild(gone.id, gone.name, null);
    const manager = await login({ guilds: [userGuild(gone, P.ManageGuild)] });
    assert.equal((await call("DELETE", `/api/guilds/${gone.id}/data`, { session: manager })).status, 403);
    assert.equal((await call("GET", `/api/guilds/${gone.id}/export`, { session: manager })).status, 403);
    const admin = await login({ guilds: [userGuild(gone, P.Administrator)] });
    assert.equal((await call("GET", `/api/guilds/${gone.id}/export`, { session: admin })).status, 200);
    assert.equal((await call("DELETE", `/api/guilds/${gone.id}/data`, { session: admin })).status, 200);
    assert.equal((await sql`select 1 from guilds`).length, 0);
  });
});

describe("remaining routes", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("edits a panel and republishes it in place", async () => {
    const { g, panelId } = await seed();
    const s = await ownerOf(g);
    await call("POST", `/api/panels/${panelId}/republish`, { session: s });
    const res = await json(await call("PATCH", `/api/panels/${panelId}`, { session: s, body: { channelId: g.channels[0]!.id, title: "New title", color: 0x123456 } }));
    assert.equal(res.status, 200);
    const [p] = await sql<{ title: string; message_id: string }[]>`select title, message_id from panels where id = ${panelId}`;
    assert.equal(p!.title, "New title");
    assert.match(JSON.stringify(fake.messages.get(p!.message_id)!.body), /New title/);
  });

  test("reorders buttons, ignoring ids from other panels", async () => {
    const { g, panelId, buttonId } = await seed();
    const s = await ownerOf(g);
    const role = fake.addRole(g, { name: "Two", position: 9 });
    const { body } = await json(await call("POST", `/api/panels/${panelId}/buttons`, { session: s, body: { button: { label: "Second" }, code: { password: "two", roleId: role.id } } }));
    const other = await seed();
    await call("POST", `/api/panels/${panelId}/order`, { session: s, body: { buttonIds: [body.button.id, buttonId, other.buttonId, 42] } });
    const rows = await sql<{ label: string }[]>`select label from buttons where panel_id = ${panelId} order by position`;
    assert.deepEqual(rows.map((r) => r.label), ["Second", "Enter"]);
    const [untouched] = await sql<{ position: number }[]>`select position from buttons where id = ${other.buttonId}`;
    assert.equal(untouched!.position, 0);
  });

  test("edits a button's settings within bounds", async () => {
    const { g, buttonId } = await seed();
    const s = await ownerOf(g);
    const res = await call("PATCH", `/api/buttons/${buttonId}`, { session: s, body: { label: "Door", maxAttempts: 9999, cooldownSeconds: -5, caseSensitive: true } });
    assert.equal(res.status, 200);
    const [b] = await sql<{ label: string; max_attempts: number; cooldown_seconds: number; case_sensitive: boolean }[]>`
      select label, max_attempts, cooldown_seconds, case_sensitive from buttons where id = ${buttonId}`;
    assert.equal(b!.label, "Door");
    assert.ok(b!.max_attempts < 9999 && b!.cooldown_seconds >= 0, "values are clamped");
    assert.equal(b!.case_sensitive, true);
    assert.equal((await call("PATCH", `/api/buttons/${buttonId}`, { session: s, body: { label: " " } })).status, 400);
  });

  test("deleting a panel removes its message and rows, roles stay", async () => {
    const { g, panelId, role } = await seed();
    const s = await ownerOf(g);
    await call("POST", `/api/panels/${panelId}/republish`, { session: s });
    const [{ message_id } = { message_id: "" }] = await sql<{ message_id: string }[]>`select message_id from panels where id = ${panelId}`;
    assert.equal((await call("DELETE", `/api/panels/${panelId}`, { session: s })).status, 200);
    assert.equal((await sql`select 1 from panels where id = ${panelId}`).length, 0);
    assert.equal(fake.messages.has(message_id), false);
    assert.ok(g.roles.some((r) => r.id === role.id));
  });

  test("server and panel stats answer with counts and a daily series", async () => {
    const { g, panelId, buttonId, codeId } = await seed();
    const s = await managerOf(g);
    await store.recordEvent(buttonId, codeId, snowflake(), "unlock");
    for (const path of [`/api/guilds/${g.id}/stats`, `/api/panels/${panelId}/stats`]) {
      const { status, body } = await json(await call("GET", path, { session: s }));
      assert.equal(status, 200);
      assert.equal(body.stats.assigned_all, 1);
      assert.equal(body.daily.length, 30);
      assert.equal(body.buttons[0].assigned_30d, 1);
    }
    // An unknown time zone falls back to the server's instead of failing.
    const res = await call("GET", `/api/guilds/${g.id}/stats`, { session: s, headers: { "X-Time-Zone": "Mars/Olympus" } });
    assert.equal(res.status, 200);
  });

  test("settings: bot name and language; a language change republishes the panels", async () => {
    const { g, panelId } = await seed();
    const s = await ownerOf(g);
    await call("POST", `/api/panels/${panelId}/republish`, { session: s });
    const edits = () => fake.callsTo("PATCH", /\/channels\/\d+\/messages\/\d+$/).length;
    const before = edits();
    await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { botName: "Doorman", language: "fr" } });
    assert.equal((fake.callsTo("PATCH", /\/members\/@me$/).at(-1)!.body as { nick: string }).nick, "Doorman");
    assert.equal((await store.guildSettings(g.id)).language, "fr");
    await eventually(() => edits() > before);
    await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { language: "klingon" } });
    assert.equal((await store.guildSettings(g.id)).language, null);
  });

  test("the bot owner also sees servers they don't manage", async () => {
    const g = fake.addGuild();
    const { body } = await json(await call("GET", "/api/guilds", { session: await login({ id: OWNER_ID }) }));
    assert.ok(body.others.some((x: any) => x.id === g.id));
    const { body: plain } = await json(await call("GET", "/api/guilds", { session: await login() }));
    assert.deepEqual(plain.others, []);
  });

  test("unknown ids answer 404, not 500", async () => {
    const s = await login({ id: OWNER_ID });
    for (const path of ["/api/panels/nope", "/api/buttons/00000000-0000-0000-0000-000000000000", "/api/codes/x", "/api/guilds/abc"]) {
      const method = path.startsWith("/api/codes") ? "PATCH" : "GET";
      const res = await call(method, path.startsWith("/api/panels") ? `${path}/stats` : path, { session: s, body: method === "PATCH" ? {} : undefined });
      assert.equal(res.status, 404, path);
    }
  });
});

describe("bot avatar per server", { skip: !hasDb }, () => {
  beforeEach(reset);
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const dataUrl = (bytes: Buffer, type = "png") => `data:image/${type};base64,${bytes.toString("base64")}`;
  const avatarCalls = () => fake.callsTo("PATCH", /\/members\/@me$/).filter((c) => "avatar" in (c.body as object));

  test("uploads an avatar, shows it on the server page, and resets it", async () => {
    const { g } = await seed();
    const s = await ownerOf(g);
    // Declared type is ignored: the bytes decide.
    const res = await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { botAvatar: dataUrl(PNG, "gif") } });
    assert.equal(res.status, 200);
    assert.equal((avatarCalls()[0]!.body as { avatar: string }).avatar, dataUrl(PNG));
    const { body } = await json(await call("GET", `/api/guilds/${g.id}`, { session: s }));
    assert.equal(body.bot.customAvatar, true);
    assert.match(body.bot.avatarUrl, new RegExp(`/guilds/${g.id}/users/\\d+/avatars/`));

    await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { botAvatar: null } });
    assert.equal((avatarCalls()[1]!.body as { avatar: null }).avatar, null);
    const after = await json(await call("GET", `/api/guilds/${g.id}`, { session: s }));
    assert.equal(after.body.bot.customAvatar, false);
  });

  test("panels posted under a custom name use the server avatar", async () => {
    const { g, panelId } = await seed();
    const s = await ownerOf(g);
    await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { botAvatar: dataUrl(PNG) } });
    await sql`update panels set bot_name = 'Doorman' where id = ${panelId}`;
    await call("POST", `/api/panels/${panelId}/republish`, { session: s });
    const post = fake.callsTo("POST", /^\/webhooks\/\d+\/[^/]+$/).at(-1)!;
    assert.match((post.body as { avatar_url: string }).avatar_url, new RegExp(`/guilds/${g.id}/users/`));
  });

  test("refuses files that aren't images, oversized ones, and too-large requests", async () => {
    const { g } = await seed();
    const s = await ownerOf(g);
    const send = (botAvatar: string) => call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { botAvatar } });
    assert.equal((await send(dataUrl(Buffer.from("<svg onload=alert(1)>"), "svg+xml"))).status, 400);
    assert.equal((await send("https://example.test/a.png")).status, 400);
    assert.equal((await send(dataUrl(Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)])))).status, 400);
    assert.equal((await send(dataUrl(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])))).status, 413);
    assert.equal(avatarCalls().length, 0);
  });

  test("an image Discord rejects gets a clear message", async () => {
    const { g } = await seed();
    const s = await ownerOf(g);
    fake.failNext("PATCH", /\/members\/@me$/, 50035, 400);
    const res = await json(await call("PATCH", `/api/guilds/${g.id}/settings`, { session: s, body: { botAvatar: dataUrl(PNG) } }));
    assert.equal(res.status, 400);
    assert.match(res.body.error, /refused this image/);
  });
});

describe("panel images", { skip: !hasDb }, () => {
  beforeEach(reset);
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
  const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;
  const path = (url: string) => new URL(url).pathname;

  test("an uploaded image gets a public URL for Discord; a new one changes it, removing it stops serving it", async () => {
    const g = fake.addGuild();
    const s = await ownerOf(g);
    const created = await json(await call("POST", `/api/guilds/${g.id}/panels`, { session: s, body: { channelId: g.channels[0]!.id, title: "Doors", image: dataUrl(PNG) } }));
    assert.equal(created.status, 200);
    const url: string = created.body.panel.image_url;
    assert.match(url, new RegExp(`^https://lockroom\\.test/images/panels/${created.body.panel.id}/[0-9a-f]{16}\\.png$`));
    const served = await app.request(path(url));
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/png");
    assert.match(served.headers.get("cache-control") ?? "", /immutable/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);

    const id = created.body.panel.id;
    const base = { channelId: g.channels[0]!.id, title: "Doors" };
    const kept = await json(await call("PATCH", `/api/panels/${id}`, { session: s, body: base }));
    assert.equal(kept.body.panel.image_url, url, "no image field: the image stays");

    const other = Buffer.concat([PNG, Buffer.from([1])]);
    const replaced = await json(await call("PATCH", `/api/panels/${id}`, { session: s, body: { ...base, image: dataUrl(other) } }));
    assert.notEqual(replaced.body.panel.image_url, url);
    assert.equal((await app.request(path(url))).status, 404, "the old URL is gone");

    const removed = await json(await call("PATCH", `/api/panels/${id}`, { session: s, body: { ...base, image: null } }));
    assert.equal(removed.body.panel.image_url, null);
    assert.equal((await app.request(path(replaced.body.panel.image_url))).status, 404);
    assert.equal((await sql`select 1 from panel_images`).length, 0);
  });

  test("a panel's own bot avatar posts it through a webhook, even without a custom name; changing it reposts", async () => {
    const { g, panelId } = await seed();
    const s = await ownerOf(g);
    const base = { channelId: g.channels[0]!.id, title: "Panel" };
    await call("POST", `/api/panels/${panelId}/republish`, { session: s, body: { force: true } });
    const first = await json(await call("PATCH", `/api/panels/${panelId}`, { session: s, body: { ...base, botAvatar: dataUrl(PNG) } }));
    const avatarUrl: string = first.body.panel.bot_avatar_url;
    assert.match(avatarUrl, /\/images\/panels\/.+\.png$/);
    assert.equal((await app.request(path(avatarUrl))).status, 200);
    const post = fake.callsTo("POST", /^\/webhooks\/\d+\/[^/]+$/).at(-1)!;
    const body = post.body as { avatar_url: string; username: string };
    assert.equal(body.avatar_url, avatarUrl);
    assert.ok(body.username, "named after the bot");

    const posts = () => fake.callsTo("POST", /^\/webhooks\/\d+\/[^/]+$/).length;
    const before = posts();
    await call("PATCH", `/api/panels/${panelId}`, { session: s, body: { ...base, title: "Renamed" } });
    assert.equal(posts(), before, "same author: edited in place");
    await call("PATCH", `/api/panels/${panelId}`, { session: s, body: { ...base, botAvatar: null } });
    const [row] = await sql<{ bot_avatar_url: string | null; posted_as: string | null }[]>`select bot_avatar_url, posted_as from panels where id = ${panelId}`;
    assert.equal(row!.bot_avatar_url, null);
    assert.equal(row!.posted_as, null, "back to a message from the bot");
    assert.equal((await app.request(path(avatarUrl))).status, 404);
  });

  test("refuses files that aren't images and URLs instead of files", async () => {
    const g = fake.addGuild();
    const s = await ownerOf(g);
    const body = (image: string) => ({ channelId: g.channels[0]!.id, title: "Doors", image });
    const bad = await json(await call("POST", `/api/guilds/${g.id}/panels`, { session: s, body: body(dataUrl(Buffer.from("<svg/>"))) }));
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /PNG, JPEG, GIF or WebP/);
    assert.equal((await call("POST", `/api/guilds/${g.id}/panels`, { session: s, body: body("https://example.test/a.png") })).status, 400);
    assert.equal((await sql`select 1 from panels`).length, 0, "no half-made panel left");
    assert.equal((await app.request("/images/panels/not-a-uuid/0123456789abcdef.png")).status, 404);
  });
});

