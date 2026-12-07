import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { discordRest, eventually, fake, hasDb, reset, seed, service, snowflake, sql, store } from "../test/harness.js";
import { MAX_IMAGE_BYTES_PER_GUILD, MAX_PANELS_PER_GUILD, type Code } from "./types.js";

async function owner(g: ReturnType<typeof fake.addGuild>) {
  fake.addMember(g, [], g.owner_id);
  return { id: g.owner_id };
}

/** Bot owner: bypasses every permission check. */
const SYSTEM = { id: "system", bypass: true };

const code = async (id: string) => (await store.getCode(id))!;
const button = async (id: string) => (await store.getButton(id))!;
const panel = async (id: string) => (await store.getPanel(id))!;

describe("channel permissions", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("creating, editing or deleting a code never touches channel permissions", async () => {
    const { g, buttonId, role } = await seed();
    const actor = await owner(g);
    const first = fake.addChannel(g, { permission_overwrites: [{ id: g.id, type: 0, allow: "2048", deny: "0" }] });
    const second = fake.addChannel(g);
    const created = await service.createCode(await button(buttonId), { password: "x", roleId: role.id, announceChannelId: first.id }, actor);
    const other = fake.addRole(g, { name: "Other", position: 1 });
    discordRest.clearCache();
    await service.updateCode(await code(created.id), { roleId: other.id, announceChannelId: second.id }, actor);
    await service.createCode(await button(buttonId), { password: "y", roleId: role.id }, actor);
    await service.deleteCode(await code(created.id), actor);
    assert.deepEqual(first.permission_overwrites, [{ id: g.id, type: 0, allow: "2048", deny: "0" }]);
    assert.equal(second.permission_overwrites.length, 0);
    assert.equal(fake.callsTo("PUT", /\/permissions\//).length + fake.callsTo("DELETE", /\/permissions\//).length, 0);
  });

  test("the announcement channel must be one Lockroom can post in", async () => {
    const { g, buttonId, role } = await seed();
    const actor = await owner(g);
    await assert.rejects(service.createCode(await button(buttonId), { password: "x", roleId: role.id, announceChannelId: snowflake() }, actor), /doesn't exist/);
    const created = await service.createCode(await button(buttonId), { password: "x", roleId: role.id, announceChannelId: g.channels[0]!.id }, actor);
    const updated = await service.updateCode(await code(created.id), { announceChannelId: null }, actor);
    assert.equal(updated.announce_channel_id, null);
  });

  test("deleting a button or a panel leaves roles alone", async () => {
    const { g, buttonId, panelId, role } = await seed();
    const actor = await owner(g);
    await service.deleteButton(await button(buttonId), actor);
    await service.deletePanel(await panel(panelId), actor);
    assert.ok(g.roles.some((r) => r.id === role.id));
  });
});

describe("validation and limits", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("refuses bot names Discord rejects, non-https images and empty titles", async () => {
    const { g, channel } = await seed();
    const base = { channelId: channel.id, title: "Panel" };
    await assert.rejects(service.createPanel(g.id, { ...base, botName: "Discord helper" }, SYSTEM), /isn't allowed by Discord/);
    await assert.rejects(service.createPanel(g.id, { ...base, botName: "@everyone" }, SYSTEM), /isn't allowed by Discord/);
    await assert.rejects(service.createPanel(g.id, { ...base, imageUrl: "http://example.test/a.png" }, SYSTEM), /https:\/\//);
    await assert.rejects(service.createPanel(g.id, { ...base, title: "  " }, SYSTEM), /needs a title/);
    await assert.rejects(service.createPanel(g.id, { ...base, channelId: snowflake() }, SYSTEM), /doesn't exist/);
  });

  test("emoji shortcodes are saved as emoji, since Discord leaves them as text in bot messages", async () => {
    const { g, channel } = await seed();
    const p = await service.createPanel(g.id, { channelId: channel.id, title: ":circus_tent: Events", description: "Hi :wave: `:x:`" }, SYSTEM);
    assert.equal(p.title, "🎪 Events");
    assert.equal(p.description, "Hi 👋 `:x:`");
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

  test("a server holds a limited number of panels", async () => {
    const { g, channel } = await seed();
    await sql`insert into panels (guild_id, channel_id, title) select ${g.id}, ${channel.id}, 'P' from generate_series(2, ${MAX_PANELS_PER_GUILD})`;
    await assert.rejects(service.createPanel(g.id, { channelId: channel.id, title: "One more" }, SYSTEM), /at most \d+ panels/);
  });

  test("a server's uploaded images share a fixed budget; a refused upload leaves no panel", async () => {
    const { g, channel, panelId } = await seed();
    await sql`insert into panel_images (panel_id, kind, type, hash, data)
      values (${panelId}, 'image', 'png', 'full', convert_to(repeat('a', ${MAX_IMAGE_BYTES_PER_GUILD - 32}), 'UTF8'))`;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const image = `data:image/png;base64,${png.toString("base64")}`;
    await assert.rejects(service.createPanel(g.id, { channelId: channel.id, title: "Pic", image }, SYSTEM), /images take more than/);
    assert.equal((await store.guildPanels(g.id)).length, 1);
    // Replacing the file that fills the budget is still allowed.
    await service.updatePanel(await panel(panelId), { channelId: channel.id, title: "Panel", image }, SYSTEM);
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

  test("announces arrivals in the code's announcement channel, in the server's language", async () => {
    const { g, buttonId, codeId, channel } = await seed();
    g.preferred_locale = "fr";
    await sql`update codes set announce_channel_id = ${channel.id} where id = ${codeId}`;
    const userId = snowflake();
    await service.notify(await button(buttonId), await code(codeId), userId, "unlock");
    await eventually(() => fake.callsTo("POST", new RegExp(`/channels/${channel.id}/messages$`)).length === 1);
    const body = fake.callsTo("POST", new RegExp(`/channels/${channel.id}/messages$`))[0]!.body as { content: string; allowed_mentions: unknown };
    assert.match(body.content, /a rejoint <@&\d+>/);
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
