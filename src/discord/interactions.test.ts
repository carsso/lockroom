import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { InteractionResponseType, InteractionType } from "discord-api-types/v10";
import { app, fake, hasDb, interact, memberOf, reset, seed, signed, snowflake, sql, store } from "../test/harness.js";

const text = (json: any) => JSON.stringify(json);

function enter(guildId: string, buttonId: string, member: ReturnType<typeof memberOf>) {
  return interact({ type: InteractionType.MessageComponent, guild_id: guildId, member, locale: "en-US", data: { custom_id: `lr:enter:${buttonId}`, component_type: 2 } });
}

function submit(guildId: string, buttonId: string, member: ReturnType<typeof memberOf>, value: string) {
  return interact({
    type: InteractionType.ModalSubmit,
    guild_id: guildId,
    member,
    locale: "en-US",
    data: { custom_id: `lr:code:${buttonId}`, components: [{ type: 1, components: [{ type: 4, custom_id: "code", value }] }] },
  });
}

describe("interactions endpoint", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("answers Discord's PING", async () => {
    const res = await interact({ type: InteractionType.Ping });
    assert.equal(res.status, 200);
    assert.equal(res.json.type, InteractionResponseType.Pong);
  });

  test("refuses missing, bad or tampered signatures", async () => {
    assert.equal((await app.request("/interactions", { method: "POST", body: "{}" })).status, 401);
    const bad = signed({ id: snowflake(), type: 1 });
    (bad.headers as Record<string, string>)["x-signature-ed25519"] = "00".repeat(64);
    assert.equal((await app.request("/interactions", bad)).status, 401);
    assert.equal((await app.request("/interactions", signed({ id: snowflake(), type: 1 }, { tamper: true }))).status, 401);
  });

  test("refuses stale timestamps and replays", async () => {
    const stale = signed({ id: snowflake(), type: 1 }, { timestamp: Math.floor(Date.now() / 1000) - 600 });
    assert.equal((await app.request("/interactions", stale)).status, 401);
    const once = signed({ id: snowflake(), type: 1 });
    assert.equal((await app.request("/interactions", once)).status, 200);
    assert.equal((await app.request("/interactions", once)).status, 409);
  });

  test("refuses oversized bodies before reading them", async () => {
    const big = signed({ id: snowflake(), type: 1, pad: "x".repeat(300 * 1024) });
    assert.equal((await app.request("/interactions", big)).status, 413);
  });
});

describe("member flow", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("the button opens the code form", async () => {
    const { g, buttonId } = await seed();
    const m = fake.addMember(g);
    const res = await enter(g.id, buttonId, memberOf(m.user.id));
    assert.equal(res.json.type, InteractionResponseType.Modal);
  });

  test("a correct code gives the role and records an anonymous unlock", async () => {
    const { g, role, buttonId } = await seed({ password: "Open Sesame" });
    const m = fake.addMember(g);
    const res = await submit(g.id, buttonId, memberOf(m.user.id), "  open sésame ");
    assert.equal(res.json.type, InteractionResponseType.ChannelMessageWithSource);
    assert.ok(m.roles.includes(role.id), "role added on Discord");
    const events = await sql<{ kind: string; user_id: string | null }[]>`select kind, user_id from events`;
    assert.deepEqual(events.map((e) => [e.kind, e.user_id]), [["unlock", null]]);
  });

  test("wrong codes lock the member out after the limit, with their ID kept", async () => {
    const { g, role, buttonId } = await seed({ maxAttempts: 2 });
    const m = fake.addMember(g);
    const member = memberOf(m.user.id);
    const first = await submit(g.id, buttonId, member, "nope");
    assert.match(text(first.json), /Incorrect code/);
    const second = await submit(g.id, buttonId, member, "nope");
    assert.match(text(second.json), /Too many incorrect codes/);
    const third = await submit(g.id, buttonId, member, "open sesame");
    assert.match(text(third.json), /Too many incorrect codes/, "even the right code is refused while locked");
    assert.ok(!m.roles.includes(role.id));
    const blocked = await enter(g.id, buttonId, member);
    assert.match(text(blocked.json), /Too many incorrect codes/);
    const events = await sql<{ kind: string; user_id: string | null }[]>`select kind, user_id from events order by id`;
    assert.deepEqual(events.map((e) => [e.kind, e.user_id]), [["fail", m.user.id], ["fail", m.user.id], ["cooldown", m.user.id]]);
  });

  test("typing the code again removes the role, and the form opens even for a member who has it", async () => {
    const { g, role, buttonId } = await seed({ password: "hush" });
    const m = fake.addMember(g, [role.id]);
    assert.equal((await enter(g.id, buttonId, memberOf(m.user.id, [role.id]))).json.type, InteractionResponseType.Modal);
    const res = await submit(g.id, buttonId, memberOf(m.user.id, [role.id]), "hush");
    assert.match(text(res.json), /Role removed/);
    assert.ok(!m.roles.includes(role.id), "role removed on Discord");
    const events = await sql<{ kind: string }[]>`select kind from events`;
    assert.deepEqual(events.map((e) => e.kind), ["release"]);
  });

  test("a member who has the role can remove it; one who doesn't is told so", async () => {
    const { g, role, codeId } = await seed();
    const m = fake.addMember(g, [role.id]);
    const res = await interact({ type: InteractionType.MessageComponent, guild_id: g.id, member: memberOf(m.user.id, [role.id]), locale: "en-US", data: { custom_id: `lr:release:${codeId}`, component_type: 2 } });
    assert.match(text(res.json), /Role removed/);
    assert.ok(!m.roles.includes(role.id));
    const [e] = await sql<{ kind: string; user_id: string | null }[]>`select kind, user_id from events`;
    assert.deepEqual([e!.kind, e!.user_id], ["release", null]);

    const again = await interact({ type: InteractionType.MessageComponent, guild_id: g.id, member: memberOf(m.user.id), locale: "en-US", data: { custom_id: `lr:release:${codeId}`, component_type: 2 } });
    assert.match(text(again.json), /You don't have/);
  });

  test("a button from another server is refused", async () => {
    const { buttonId } = await seed();
    const other = fake.addGuild();
    const res = await enter(other.id, buttonId, memberOf(snowflake()));
    assert.match(text(res.json), /no longer exists/);
  });

  test("answers in French for French members", async () => {
    const { g, buttonId } = await seed({ maxAttempts: 5 });
    const m = fake.addMember(g);
    const res = await interact({
      type: InteractionType.ModalSubmit,
      guild_id: g.id,
      member: memberOf(m.user.id),
      locale: "fr",
      data: { custom_id: `lr:code:${buttonId}`, components: [{ type: 1, components: [{ type: 4, custom_id: "code", value: "faux" }] }] },
    });
    assert.match(text(res.json), /Code incorrect/);
  });
});

describe("manager commands", { skip: !hasDb }, () => {
  beforeEach(reset);
  const MANAGE = String(1n << 5n);

  function command(g: { id: string }, member: ReturnType<typeof memberOf>, sub: string) {
    return interact({ type: InteractionType.ApplicationCommand, guild_id: g.id, member, locale: "en-US", data: { type: 1, name: "lockroom", options: [{ type: 1, name: sub }] } });
  }

  test("settings opens a form with the current values and saves them, avatar included", async () => {
    const g = fake.addGuild();
    const logs = fake.addChannel(g, { name: "logs" });
    const owner = memberOf(g.owner_id, [], MANAGE);
    const open = await command(g, owner, "settings");
    assert.equal(open.json.type, InteractionResponseType.Modal);
    assert.equal(open.json.data.custom_id, "lr:settings");
    const ids = open.json.data.components.map((c: { component: { custom_id: string } }) => c.component.custom_id);
    assert.deepEqual(ids, ["log", "lang", "botname", "avatar", "resetavatar"]);

    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const realFetch = globalThis.fetch;
    const fetched: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://cdn.discordapp.com/")) return realFetch(input, init);
      fetched.push(url);
      return new Response(PNG);
    }) as typeof fetch;
    const fileId = snowflake();
    const submit = (avatarUrl: string) =>
      interact({
        type: InteractionType.ModalSubmit,
        guild_id: g.id,
        member: owner,
        locale: "fr",
        data: {
          custom_id: "lr:settings",
          components: [
            { type: 18, component: { type: 8, custom_id: "log", values: [logs.id] } },
            { type: 18, component: { type: 21, custom_id: "lang", value: "fr" } },
            { type: 18, component: { type: 4, custom_id: "botname", value: "Portier" } },
            { type: 18, component: { type: 19, custom_id: "avatar", values: [fileId] } },
            { type: 18, component: { type: 23, custom_id: "resetavatar", value: false } },
          ],
          resolved: { attachments: { [fileId]: { id: fileId, filename: "a.png", size: PNG.length, url: avatarUrl, proxy_url: avatarUrl } } },
        },
      });
    try {
      const res = await submit(`https://cdn.discordapp.com/ephemeral-attachments/1/2/a.png`);
      assert.match(text(res.json), /Réglages enregistrés/);
      const [row] = await sql<{ log_channel_id: string; language: string }[]>`select log_channel_id, language from guilds where id = ${g.id}`;
      assert.deepEqual([row!.log_channel_id, row!.language], [logs.id, "fr"]);
      const patch = fake.callsTo("PATCH", /\/members\/@me$/).map((c) => c.body as { nick?: string; avatar?: string });
      assert.ok(patch.some((b) => b.nick === "Portier"));
      assert.ok(patch.some((b) => b.avatar === `data:image/png;base64,${PNG.toString("base64")}`));
      assert.equal(fetched.length, 1);

      const elsewhere = await submit("https://evil.example.test/a.png");
      assert.match(text(elsewhere.json), /Emplacement de fichier inattendu/);
      assert.equal(fetched.length, 1, "files are only fetched from Discord's CDN");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test("commands need Manage Server", async () => {
    const g = fake.addGuild();
    const res = await command(g, memberOf(snowflake()), "dashboard");
    assert.match(text(res.json), /Manage Server/);
  });

  test("dashboard links to the server's page", async () => {
    const g = fake.addGuild();
    const res = await command(g, memberOf(snowflake(), [], MANAGE), "dashboard");
    assert.ok(text(res.json).includes(`https://lockroom.test/guilds/${g.id}`));
  });

  test("panel opens a form whose submit posts an empty panel in the channel", async () => {
    const g = fake.addGuild();
    const owner = fake.addMember(g, [], g.owner_id);
    const member = memberOf(owner.user.id, [], MANAGE);
    const form = await command(g, member, "panel");
    assert.equal(form.json.type, InteractionResponseType.Modal);
    const field = (custom_id: string, value: string) => ({ type: 1, components: [{ type: 4, custom_id, value }] });
    const res = await interact({
      type: InteractionType.ModalSubmit,
      guild_id: g.id,
      channel: { id: g.channels[0]!.id, type: 0 },
      member,
      locale: "en-US",
      data: { custom_id: "lr:newpanel", components: [field("title", "Doors"), field("description", ""), field("color", ""), field("image", ""), field("botname", "")] },
    });
    assert.equal(res.status, 200);
    const [panel] = await sql<{ title: string; message_id: string | null }[]>`select title, message_id from panels`;
    assert.equal(panel!.title, "Doors");
    assert.ok(panel!.message_id && fake.messages.has(panel!.message_id));
  });

  test("stats summarize the server without member counts", async () => {
    const { g } = await seed();
    const res = await command(g, memberOf(snowflake(), [], MANAGE), "stats");
    assert.match(text(res.json), /Roles assigned/);
    assert.doesNotMatch(text(res.json), /Members with a role/);
  });
});

describe("panel manager", { skip: !hasDb }, () => {
  beforeEach(reset);
  const MANAGE = String(1n << 5n);
  type Member = ReturnType<typeof memberOf>;

  /** The guild owner may grant anything, so no code is locked for them. */
  async function setup(opts: Parameters<typeof seed>[0] = {}) {
    const s = await seed(opts);
    fake.addMember(s.g, [], s.g.owner_id);
    const owner = memberOf(s.g.owner_id, [], MANAGE);
    return { ...s, owner };
  }

  const click = (guildId: string, member: Member, custom_id: string, values?: string[]) =>
    interact({ type: InteractionType.MessageComponent, guild_id: guildId, member, locale: "en-US", data: { custom_id, component_type: values ? 3 : 2, ...(values && { values }) } });

  function form(guildId: string, member: Member, custom_id: string, fields: Record<string, string>, selects: Record<string, string> = {}, channelId?: string) {
    const components = [
      ...Object.entries(fields).map(([id, value]) => ({ type: 1, components: [{ type: 4, custom_id: id, value }] })),
      ...Object.entries(selects).map(([id, v]) => ({ type: 18, component: { type: 6, custom_id: id, values: [v] } })),
    ];
    return interact({ type: InteractionType.ModalSubmit, guild_id: guildId, member, locale: "en-US", ...(channelId && { channel: { id: channelId, type: 0 } }), data: { custom_id, components } });
  }

  async function postedPanel(panelId: string, channelId: string) {
    const messageId = snowflake();
    await sql`update panels set message_id = ${messageId}, channel_id = ${channelId} where id = ${panelId}`;
    return messageId;
  }

  test("right-click on a message that isn't a panel explains how to make one", async () => {
    const { g, owner } = await setup();
    const res = await interact({ type: InteractionType.ApplicationCommand, guild_id: g.id, member: owner, locale: "en-US", data: { type: 3, name: "Manage this panel", target_id: snowflake() } });
    assert.match(text(res.json), /isn't a Lockroom panel/);
  });

  test("right-click on a panel shows its buttons with the code in a spoiler", async () => {
    const { g, owner, panelId, channel } = await setup({ password: "letmein" });
    const messageId = await postedPanel(panelId, channel.id);
    const res = await interact({ type: InteractionType.ApplicationCommand, guild_id: g.id, member: owner, locale: "en-US", data: { type: 3, name: "Manage this panel", target_id: messageId } });
    assert.match(text(res.json), /\*\*Enter\*\*/);
    assert.match(text(res.json), /\|\|letmein\|\|/);
  });

  test("a code above the manager's permissions is hidden and can't be edited", async () => {
    const { g, codeId, panelId } = await setup({ password: "secret" });
    const low = fake.addMember(g);
    const member = memberOf(low.user.id, [], MANAGE);
    const view = await click(g.id, member, `lr:pm:home:${panelId}`);
    assert.doesNotMatch(text(view.json), /secret/);
    assert.match(text(view.json), /hidden/);
    const edit = await click(g.id, member, `lr:pm:editcode:${codeId}`);
    assert.match(text(edit.json), /above your own permissions/);
  });

  test("managers need Manage Server, and only for their own server", async () => {
    const { g, owner, panelId } = await setup();
    assert.match(text((await click(g.id, memberOf(g.owner_id), `lr:pm:home:${panelId}`)).json), /Manage Server/);
    const other = fake.addGuild();
    assert.match(text((await click(other.id, owner, `lr:pm:home:${panelId}`)).json), /no longer exists/);
  });

  test("edits the panel title through its form", async () => {
    const { g, owner, panelId } = await setup();
    const open = await click(g.id, owner, `lr:pm:text:${panelId}`);
    assert.equal(open.json.type, InteractionResponseType.Modal);
    const res = await form(g.id, owner, `lr:pm:textok:${panelId}`, { title: "Renamed", description: "", color: "#112233", image: "", botname: "" });
    assert.match(text(res.json), /Renamed/);
    const [p] = await sql<{ title: string; color: number }[]>`select title, color from panels where id = ${panelId}`;
    assert.deepEqual({ ...p }, { title: "Renamed", color: 0x112233 });
  });

  test("adds a button with a code and a role", async () => {
    const { g, owner, panelId, role } = await setup();
    const open = await click(g.id, owner, `lr:pm:pick:${panelId}`, ["add"]);
    assert.equal(open.json.type, InteractionResponseType.Modal);
    await form(g.id, owner, `lr:pm:addbtnok:${panelId}`, { label: "VIP", description: "", password: "gold" }, { role: role.id });
    const rows = await sql<{ label: string; role_id: string }[]>`
      select b.label, c.role_id from buttons b join codes c on c.button_id = b.id where b.panel_id = ${panelId} order by b.created_at`;
    assert.deepEqual(rows.map((r) => ({ ...r })), [
      { label: "Enter", role_id: role.id },
      { label: "VIP", role_id: role.id },
    ]);
  });

  test("opens, edits, toggles and deletes a button", async () => {
    const { g, owner, panelId, buttonId, role } = await setup();
    const view = await click(g.id, owner, `lr:pm:pick:${panelId}`, [buttonId]);
    assert.match(text(view.json), /enabled/);
    assert.equal((await click(g.id, owner, `lr:pm:editbtn:${buttonId}`)).json.type, InteractionResponseType.Modal);
    await form(g.id, owner, `lr:pm:editbtnok:${buttonId}`, { label: "Door", emoji: "", description: "Knock" });
    await click(g.id, owner, `lr:pm:togglebtn:${buttonId}`);
    const [b] = await sql<{ label: string; enabled: boolean; description: string }[]>`select label, enabled, description from buttons where id = ${buttonId}`;
    assert.deepEqual({ ...b }, { label: "Door", enabled: false, description: "Knock" });

    const confirm = await click(g.id, owner, `lr:pm:delbtn:${buttonId}`);
    assert.match(text(confirm.json), /Roles stay/);
    assert.equal((await sql`select 1 from buttons where id = ${buttonId}`).length, 1);
    await click(g.id, owner, `lr:pm:delbtnok:${buttonId}`);
    assert.equal((await sql`select 1 from buttons where id = ${buttonId}`).length, 0);
    assert.ok(g.roles.some((r) => r.id === role.id), "the role stays on the server");
  });

  test("adds, views, edits and deletes a code; the last one can't go", async () => {
    const { g, owner, buttonId, codeId, role } = await setup();
    assert.equal((await click(g.id, owner, `lr:pm:pickcode:${buttonId}`, ["add"])).json.type, InteractionResponseType.Modal);
    await form(g.id, owner, `lr:pm:addcodeok:${buttonId}`, { password: "second", name: "Two" }, { role: role.id });
    const [added] = await sql<{ id: string }[]>`select id from codes where button_id = ${buttonId} and name = 'Two'`;
    assert.ok(added);

    const view = await click(g.id, owner, `lr:pm:pickcode:${buttonId}`, [added.id]);
    assert.match(text(view.json), /\|\|second\|\|/);
    assert.equal((await click(g.id, owner, `lr:pm:editcode:${added.id}`)).json.type, InteractionResponseType.Modal);
    await form(g.id, owner, `lr:pm:editcodeok:${added.id}`, { password: "third", name: "Three" });
    const [edited] = await sql<{ name: string; role_id: string }[]>`select name, role_id from codes where id = ${added.id}`;
    assert.deepEqual({ ...edited }, { name: "Three", role_id: role.id });

    assert.match(text((await click(g.id, owner, `lr:pm:delcode:${added.id}`)).json), /Delete this code/);
    await click(g.id, owner, `lr:pm:delcodeok:${added.id}`);
    assert.equal((await sql`select 1 from codes where id = ${added.id}`).length, 0);
    const last = await click(g.id, owner, `lr:pm:delcodeok:${codeId}`);
    assert.match(text(last.json), /at least one code/);
  });

  test("panel and button stats show activity without naming members", async () => {
    const { g, owner, panelId, buttonId, codeId } = await setup();
    const userId = snowflake();
    await store.recordEvent(buttonId, codeId, userId, "unlock");
    await store.recordEvent(buttonId, null, userId, "fail");
    const panel = await click(g.id, owner, `lr:pm:stats:${panelId}`);
    assert.match(text(panel.json), /Roles assigned: \*\*1\*\*/);
    const button = await click(g.id, owner, `lr:pm:btnstats:${buttonId}`);
    assert.match(text(button.json), /Recent activity/);
    assert.match(text(button.json), /incorrect code/);
    assert.ok(!text(button.json).includes(userId));
  });

  test("unknown actions and forms are refused", async () => {
    const { g, owner, codeId } = await setup();
    assert.match(text((await click(g.id, owner, `lr:pm:nope:${codeId}`)).json), /Unknown action/);
    assert.match(text((await form(g.id, owner, "lr:pm:nope:x", {})).json), /Unknown form/);
  });

  test("there is no channel protection any more: protect and its form are gone", async () => {
    const { g, owner, channel } = await setup();
    const res = await interact({
      type: InteractionType.ApplicationCommand,
      guild_id: g.id,
      member: owner,
      locale: "en-US",
      data: { type: 1, name: "lockroom", options: [{ type: 1, name: "protect", options: [{ type: 7, name: "channel", value: channel.id }] }] },
    });
    assert.match(text(res.json), /Unknown subcommand/);
    assert.match(text((await form(g.id, owner, `lr:create:${channel.id}:-`, { label: "X", password: "x" })).json), /Unknown form/);
  });

  test("a code's channel only receives announcements: its permissions are never touched", async () => {
    const { g, owner, buttonId, role } = await setup();
    const room = fake.addChannel(g, { name: "arrivals" });
    await form(g.id, owner, `lr:pm:addcodeok:${buttonId}`, { password: "hush", name: "" }, { role: role.id, channel: room.id });
    const [code] = await sql<{ announce_channel_id: string }[]>`select announce_channel_id from codes where announce_channel_id is not null`;
    assert.equal(code!.announce_channel_id, room.id);
    assert.equal(room.permission_overwrites.length, 0);
    assert.equal(fake.callsTo("PUT", /\/permissions\//).length + fake.callsTo("DELETE", /\/permissions\//).length, 0);
  });
});
