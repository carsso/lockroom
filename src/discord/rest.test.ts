import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { discordRest, fake, reset } from "../test/harness.js";

describe("Discord cache", () => {
  beforeEach(reset);

  test("reads go to Discord once within the TTL", async () => {
    const g = fake.addGuild();
    await discordRest.guildRoles(g.id);
    await discordRest.guildRoles(g.id);
    assert.equal(fake.callsTo("GET", new RegExp(`^/guilds/${g.id}/roles$`)).length, 1);
  });

  test("invalidate drops a guild's entries; a user refresh can't drop fresh ones", async () => {
    const g = fake.addGuild();
    const roles = new RegExp(`^/guilds/${g.id}/roles$`);
    await discordRest.guildRoles(g.id);
    discordRest.invalidateGuild(g.id);
    await discordRest.guildRoles(g.id);
    assert.equal(fake.callsTo("GET", roles).length, 1, "entries under 10 s old survive a refresh");
    discordRest.invalidate(`guild:${g.id}`);
    await discordRest.guildRoles(g.id);
    assert.equal(fake.callsTo("GET", roles).length, 2);
  });

  test("the bot's server list follows Discord's pagination", async () => {
    for (let n = 0; n < 201; n++) fake.addGuild();
    const all = await discordRest.botGuilds();
    assert.equal(all.length, 201);
    assert.equal(new Set(all.map((g) => g.id)).size, 201);
    assert.equal(fake.callsTo("GET", /^\/users\/@me\/guilds$/).length, 2);
  });
});
