import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { fake, hasDb, reset, snowflake, sql } from "../test/harness.js";
import type { FakeGuild } from "../test/fake-discord.js";

const lib = await import("./easy-roles-lib.js");

/** An easy-roles menu posted through a webhook, with one button per role. */
function menu(g: FakeGuild, buttons: { roleId: string; secretId?: string; label?: string }[], embed: Record<string, unknown> = { title: "Old menu" }) {
  const channel = g.channels[0]!;
  const hook = { id: snowflake(), token: `hook-${snowflake()}`, channel_id: channel.id, application_id: "other-app" };
  fake.webhooks.set(hook.id, hook);
  const messageId = snowflake();
  fake.messages.set(messageId, { id: messageId, channel_id: channel.id, body: { embeds: [embed] }, webhook_id: hook.id });
  const components = JSON.stringify([
    { components: buttons.map((b) => ({ type: 2, style: 1, label: b.label, custom_id: `addRole|${JSON.stringify({ roleId: b.roleId, secretId: b.secretId })}` })) },
  ]);
  return { id: g.id, webhooks: { [hook.id]: { channelId: channel.id, id: hook.id, token: hook.token, messages: { [messageId]: { id: messageId, components } } } } };
}

describe("easy-roles import", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("plans one button per protected role and skips unsafe roles", async () => {
    const g = fake.addGuild();
    const ok = fake.addRole(g, { name: "VIP", position: 5 });
    const admin = fake.addRole(g, { name: "Admin", position: 6, permissions: String(P.Administrator) });
    const managed = fake.addRole(g, { name: "Bot role", position: 7, managed: true });
    const exported = menu(g, [
      { roleId: ok.id, secretId: "s1", label: "VIP" },
      { roleId: admin.id, secretId: "s1" },
      { roleId: managed.id, secretId: "s1" },
      { roleId: snowflake(), secretId: "s1" },
      { roleId: ok.id, label: "No secret" },
    ]);
    const [panel] = await lib.plan([exported], new Map([["s1", "pw"]]));
    assert.equal(panel!.title, "Old menu");
    assert.deepEqual(panel!.buttons.map((b) => [b.name, b.roleId, b.password]), [["VIP", ok.id, "pw"]]);
    assert.equal(panel!.warnings.filter((w) => /missing, managed or Administrator/.test(w)).length, 3);
    assert.ok(panel!.warnings.some((w) => /no secret code/.test(w)));
  });

  test("servers without the bot are skipped, and --guild filters", async () => {
    const g = fake.addGuild();
    const role = fake.addRole(g, { position: 5 });
    const exported = menu(g, [{ roleId: role.id, secretId: "s" }]);
    fake.guilds.delete(g.id);
    assert.deepEqual(await lib.plan([exported], new Map([["s", "pw"]])), []);
    const h = fake.addGuild();
    const r2 = fake.addRole(h, { position: 5 });
    assert.deepEqual(await lib.plan([menu(h, [{ roleId: r2.id, secretId: "s" }])], new Map([["s", "pw"]]), { guild: snowflake() }), []);
  });

  test("apply creates the panel with encrypted codes, and a second run skips it", async () => {
    const g = fake.addGuild();
    const role = fake.addRole(g, { name: "VIP", position: 5 });
    const exported = menu(g, [{ roleId: role.id, secretId: "s1", label: "VIP" }]);
    const panels = await lib.plan([exported], new Map([["s1", "hunter2"]]));
    await lib.apply(panels, { deleteOld: true });
    const [code] = await sql<{ role_id: string; password_enc: string; imported_from: string }[]>`select role_id, password_enc, imported_from from codes`;
    assert.equal(code!.role_id, role.id);
    assert.ok(!code!.password_enc.includes("hunter2"));
    assert.match(code!.imported_from, /^easy-roles:/);
    assert.equal(fake.callsTo("DELETE", /^\/webhooks\//).length, 1, "old menu deleted");
    assert.deepEqual(await lib.plan([exported], new Map([["s1", "hunter2"]])), []);
  });

  test("readExport accepts JSON arrays and one document per line", async () => {
    const { writeFile, mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const dir = await mkdtemp(`${tmpdir()}/lockroom-`);
    await writeFile(`${dir}/a.json`, '[{"a":1},{"a":2}]');
    await writeFile(`${dir}/b.json`, '{"a":1}\n{"a":2}\n');
    assert.deepEqual(await lib.readExport(`${dir}/a.json`), [{ a: 1 }, { a: 2 }]);
    assert.deepEqual(await lib.readExport(`${dir}/b.json`), [{ a: 1 }, { a: 2 }]);
    assert.equal(lib.oid({ $oid: "abc" }), "abc");
  });
});
