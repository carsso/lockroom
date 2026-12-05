import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { eventually, fake, hasDb, reset, seed, service, snowflake, sql, store } from "../test/harness.js";
import type { Code } from "./types.js";

const VIEW = 1n << 10n;

async function owner(g: ReturnType<typeof fake.addGuild>) {
  fake.addMember(g, [], g.owner_id);
  return { id: g.owner_id };
}

const code = async (id: string) => (await store.getCode(id))!;
const button = async (id: string) => (await store.getButton(id))!;
const panel = async (id: string) => (await store.getPanel(id))!;

describe("channel protection", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("hides the channel from @everyone, opens it to the role, and leaves it so when the code goes", async () => {
    const { g, buttonId, role } = await seed();
    const actor = await owner(g);
    const room = fake.addChannel(g, { type: 0, permission_overwrites: [{ id: g.id, type: 0, allow: "2048", deny: "0" }] });
    const created = await service.createCode(await button(buttonId), { password: "room", roleId: role.id, channelId: room.id, managePermissions: true }, actor);

    const ow = (id: string) => room.permission_overwrites.find((o) => o.id === id);
    assert.ok(BigInt(ow(g.id)!.deny) & VIEW, "@everyone loses View Channel");
    assert.equal(ow(g.id)!.allow, "2048", "its other permissions stay");
    assert.ok(BigInt(ow(role.id)!.allow) & VIEW, "the role sees the channel");
    assert.ok(ow(fake.appId), "the bot keeps access");

    const before = structuredClone(room.permission_overwrites);
    await service.deleteCode(await code(created.id), actor);
    assert.deepEqual(room.permission_overwrites, before);
    assert.equal(fake.callsTo("DELETE", /\/permissions\//).length, 0);
  });

  test("deleting a button or a panel leaves channel permissions and roles alone", async () => {
    const { g, buttonId, panelId, role } = await seed();
    const actor = await owner(g);
    const room = fake.addChannel(g);
    await service.createCode(await button(buttonId), { password: "x", roleId: role.id, channelId: room.id, managePermissions: true }, actor);
    const before = structuredClone(room.permission_overwrites);
    await service.deleteButton(await button(buttonId), actor);
    await service.deletePanel(await panel(panelId), actor);
    assert.deepEqual(room.permission_overwrites, before);
    assert.ok(g.roles.some((r) => r.id === role.id));
  });

  test("a code whose channel can't be set up is undone, with the role made for it", async () => {
    const { g, buttonId } = await seed();
    const actor = await owner(g);
    const room = fake.addChannel(g);
    const roles = g.roles.length;
    fake.failNext("PUT", new RegExp(`/channels/${room.id}/permissions/${g.id}$`), 50013);
    await assert.rejects(service.createCode(await button(buttonId), { password: "x", channelId: room.id, managePermissions: true }, actor));
    assert.equal(fake.callsTo("POST", /\/roles$/).length, 1, "a role was made for the code");
    assert.equal(g.roles.length, roles, "and deleted again");
    assert.equal((await sql`select 1 from codes where channel_id = ${room.id}`).length, 0);
  });
});

describe("validation and limits", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("refuses bot names Discord rejects, non-https images and empty titles", async () => {
    const { g, channel } = await seed();
    const base = { channelId: channel.id, title: "Panel" };
    await assert.rejects(service.createPanel(g.id, { ...base, botName: "Discord helper" }), /isn't allowed by Discord/);
    await assert.rejects(service.createPanel(g.id, { ...base, botName: "@everyone" }), /isn't allowed by Discord/);
    await assert.rejects(service.createPanel(g.id, { ...base, imageUrl: "http://example.test/a.png" }), /https:\/\//);
    await assert.rejects(service.createPanel(g.id, { ...base, title: "  " }), /needs a title/);
    await assert.rejects(service.createPanel(g.id, { ...base, channelId: snowflake() }), /doesn't exist/);
  });

  test("a code needs a password, and a button holds a limited number of codes", async () => {
    const { g, buttonId, role } = await seed();
    const actor = await owner(g);
    const b = await button(buttonId);
    await assert.rejects(service.createCode(b, { password: "  ", roleId: role.id }, actor), /code is required/);
    let error: unknown;
    for (let n = 0; n < 30 && !error; n++) {
      await service.createCode(b, { password: `p${n}`, roleId: role.id }, actor, { publish: false }).catch((e) => (error = e));
    }
    assert.match(String((error as Error)?.message), /at most \d+ codes/);
  });

  test("an unreadable stored code reads as null instead of throwing", async () => {
    const { codeId } = await seed();
    const c = await code(codeId);
    assert.equal(service.readCode({ ...c, password_enc: "garbage" } as Code), null);
    assert.equal(service.readCode({ ...c, password_enc: null } as Code), null);
  });
});

describe("Discord errors", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("role errors become messages an admin can act on", async () => {
    const { codeId } = await seed();
    const c = await code(codeId);
    fake.failNext("PUT", /\/members\/\d+\/roles\//, 50013);
    await assert.rejects(service.grantRole(c, snowflake()), /not allowed to assign/);
    fake.failNext("PUT", /\/members\/\d+\/roles\//, 10011, 404);
    await assert.rejects(service.grantRole(c, snowflake()), /was deleted/);
    fake.failNext("DELETE", /\/members\/\d+\/roles\//, 10007, 404);
    await service.removeRole(c, snowflake(), "test");
  });

  test("a missing Change Nickname permission is explained", async () => {
    const { g } = await seed();
    fake.failNext("PATCH", /\/members\/@me$/, 50013);
    await assert.rejects(service.setBotNickname(g.id, "Doorman"), /Change Nickname/);
    await service.setBotNickname(g.id, "Doorman");
    assert.equal((fake.callsTo("PATCH", /\/members\/@me$/).at(-1)!.body as { nick: string }).nick, "Doorman");
  });
});

describe("publishing", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("posts as the panel's bot name through a webhook, and makes a new one if it was deleted", async () => {
    const { g, panelId } = await seed();
    await sql`update panels set bot_name = 'Doorman' where id = ${panelId}`;
    const first = await service.publishPanel(panelId, { force: true });
    const msg = fake.messages.get(first.message_id!)!;
    assert.ok(msg.webhook_id);
    assert.equal((msg.body as { username: string }).username, "Doorman");

    fake.webhooks.clear();
    const again = await service.publishPanel(panelId, { repost: true });
    assert.notEqual(again.message_id, first.message_id);
    assert.equal(fake.webhooks.size, 1);
    assert.ok(g.id);
  });

  test("a panel without a bot name is posted by the bot itself", async () => {
    const { panelId } = await seed();
    const p = await service.publishPanel(panelId, { force: true });
    assert.equal(fake.messages.get(p.message_id!)!.webhook_id, undefined);
    assert.equal((await panel(panelId)).posted_as, null);
  });
});

describe("notifications", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("log lines go to the log channel without pinging anyone", async () => {
    const { g, buttonId, codeId } = await seed();
    const logs = fake.addChannel(g, { name: "logs" });
    await sql`update guilds set log_channel_id = ${logs.id} where id = ${g.id}`;
    const userId = snowflake();
    await service.notify(await button(buttonId), await code(codeId), userId, "unlock");
    await service.notifyLockout(await button(buttonId), userId);
    const posts = fake.callsTo("POST", new RegExp(`/channels/${logs.id}/messages$`));
    assert.equal(posts.length, 2);
    for (const p of posts) assert.deepEqual((p.body as { allowed_mentions: unknown }).allowed_mentions, { parse: [] });
    assert.match(JSON.stringify(posts[1]!.body), /locked out/);
  });

  test("nothing is logged without a log channel, or when it was deleted", async () => {
    const { g, buttonId, codeId } = await seed();
    await service.notify(await button(buttonId), await code(codeId), snowflake(), "release");
    await sql`update guilds set log_channel_id = ${snowflake()} where id = ${g.id}`;
    await service.notify(await button(buttonId), await code(codeId), snowflake(), "release");
    assert.equal(fake.callsTo("POST", /\/channels\/\d+\/messages$/).length, 0);
  });

  test("announces arrivals in the channel when the code asks for it, in the server's language", async () => {
    const { g, buttonId, codeId, channel } = await seed();
    g.preferred_locale = "fr";
    await sql`update codes set channel_id = ${channel.id}, announce_unlocks = true where id = ${codeId}`;
    const userId = snowflake();
    await service.notify(await button(buttonId), await code(codeId), userId, "unlock");
    await eventually(() => fake.callsTo("POST", new RegExp(`/channels/${channel.id}/messages$`)).length === 1);
    const body = fake.callsTo("POST", new RegExp(`/channels/${channel.id}/messages$`))[0]!.body as { content: string; allowed_mentions: unknown };
    assert.match(body.content, /a rejoint le salon/);
    assert.deepEqual(body.allowed_mentions, { users: [userId] });
  });

  test("the server's language setting wins over its Discord locale", async () => {
    const { g } = await seed();
    g.preferred_locale = "fr";
    assert.equal(await service.guildLang(g.id), "fr");
    await sql`update guilds set language = 'en' where id = ${g.id}`;
    assert.equal(await service.guildLang(g.id), "en");
  });
});
