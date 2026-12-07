import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { hasDb, reset, seed, snowflake, sql, store } from "../test/harness.js";

describe("store", { skip: !hasDb }, () => {
  beforeEach(reset);

  test("only failures and lockouts keep the member's ID", async () => {
    const { buttonId, codeId } = await seed();
    const user = snowflake();
    for (const kind of ["unlock", "release", "fail", "cooldown"] as const) {
      await store.recordEvent(buttonId, kind === "unlock" || kind === "release" ? codeId : null, user, kind);
    }
    const rows = await sql<{ kind: string; user_id: string | null }[]>`select kind, user_id from events order by id`;
    assert.deepEqual(
      rows.map((r) => [r.kind, r.user_id]),
      [["unlock", null], ["release", null], ["fail", user], ["cooldown", user]],
    );
  });

  test("no username or code creator columns are left", async () => {
    const cols = await sql<{ table_name: string; column_name: string }[]>`
      select table_name, column_name from information_schema.columns
      where table_name in ('events', 'codes') and column_name in ('username', 'created_by')`;
    assert.deepEqual([...cols], []);
  });

  test("attemptState counts failures and blocks after a lockout until it expires", async () => {
    const { buttonId } = await seed();
    const user = snowflake();
    await store.recordEvent(buttonId, null, user, "fail");
    await store.recordEvent(buttonId, null, user, "fail");
    let state = await store.attemptState(buttonId, user, 300);
    assert.equal(state.fails, 2);
    assert.equal(state.blockedUntil, null);

    await store.recordEvent(buttonId, null, user, "cooldown");
    state = await store.attemptState(buttonId, user, 300);
    assert.ok(state.blockedUntil && state.blockedUntil > new Date());
    assert.equal(state.fails, 0, "the lockout resets the count");

    await sql`update events set created_at = now() - interval '10 minutes' where kind = 'cooldown'`;
    state = await store.attemptState(buttonId, user, 300);
    assert.equal(state.blockedUntil, null);
  });

  test("a success doesn't reset the failure count", async () => {
    const { buttonId, codeId } = await seed();
    const user = snowflake();
    await store.recordEvent(buttonId, null, user, "fail");
    await store.recordEvent(buttonId, codeId, user, "unlock");
    await store.recordEvent(buttonId, codeId, user, "release");
    assert.equal((await store.attemptState(buttonId, user, 300)).fails, 1);
  });

  test("failures older than the window don't count", async () => {
    const { buttonId } = await seed();
    const user = snowflake();
    await store.recordEvent(buttonId, null, user, "fail");
    await sql`update events set created_at = now() - interval '2 hours'`;
    assert.equal((await store.attemptState(buttonId, user, 300)).fails, 0);
  });

  test("withAttemptLock serializes concurrent checks of one member", async () => {
    const { buttonId } = await seed();
    const user = snowflake();
    const max = 3;
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () =>
        store.withAttemptLock(buttonId, user, async (tx) => {
          const state = await store.attemptState(buttonId, user, 300, tx);
          if (state.blockedUntil) return "blocked";
          await store.recordEvent(buttonId, null, user, "fail", tx);
          if (state.fails + 1 >= max) await store.recordEvent(buttonId, null, user, "cooldown", tx);
          return "fail";
        }),
      ),
    );
    assert.equal(outcomes.filter((o) => o === "fail").length, max);
    const [{ n } = { n: -1 }] = await sql<{ n: number }[]>`select count(*)::int as n from events where kind = 'cooldown'`;
    assert.equal(n, 1);
  });

  test("purgeOldData anonymizes IDs older than a day and drops expired sessions", async () => {
    const { buttonId } = await seed();
    const recent = snowflake();
    const old = snowflake();
    await store.recordEvent(buttonId, null, recent, "fail");
    await store.recordEvent(buttonId, null, old, "fail");
    await sql`update events set created_at = now() - interval '25 hours' where user_id = ${old}`;
    await sql`insert into sessions (id, user_id, username, access_token, csrf, expires_at)
              values ('expired', '1', 'x', 'x', 'x', now() - interval '1 minute'), ('live', '2', 'y', 'y', 'y', now() + interval '1 day')`;

    await store.purgeOldData();

    const ids = (await sql<{ user_id: string | null }[]>`select user_id from events order by id`).map((r) => r.user_id);
    assert.deepEqual(ids, [recent, null]);
    assert.deepEqual((await sql<{ id: string }[]>`select id from sessions`).map((r) => r.id), ["live"]);
    const [{ n } = { n: -1 }] = await sql<{ n: number }[]>`select count(*)::int as n from events`;
    assert.equal(n, 2, "anonymous rows stay for statistics");
  });

  test("userEvents lists a member's recent failures with server and button", async () => {
    const { buttonId, g } = await seed();
    const user = snowflake();
    await store.recordEvent(buttonId, null, user, "fail");
    await store.recordEvent(buttonId, null, snowflake(), "fail");
    const rows = await store.userEvents(user);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.guild, g.name);
    assert.equal(rows[0]!.button, "Enter");
  });

  test("stats count assignments and failures without identities", async () => {
    const { buttonId, codeId, g } = await seed();
    await store.recordEvent(buttonId, codeId, snowflake(), "unlock");
    await store.recordEvent(buttonId, codeId, snowflake(), "unlock");
    await store.recordEvent(buttonId, null, snowflake(), "fail");
    const s = await store.stats({ guildId: g.id });
    assert.equal(s.assigned_30d, 2);
    assert.equal(s.fails_24h, 1);
    assert.ok(!("members" in s));
    const days = await store.daily({ buttonId });
    assert.equal(days.length, 30);
    assert.equal(days.at(-1)!.assigned, 2);
  });

  test("daily stats split days in the given time zone", async () => {
    const { buttonId, codeId } = await seed();
    await store.recordEvent(buttonId, codeId, snowflake(), "unlock");
    // 23:00 UTC two days ago: already the next day in Paris.
    await sql`update events set created_at = date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' - interval '2 days' + interval '23 hours'`;
    const utcDay = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    const dayOf = async (tz: string) => (await store.daily({ buttonId }, 30, tz)).find((d) => d.assigned)?.day;
    assert.equal(await dayOf("UTC"), utcDay(2));
    assert.equal(await dayOf("Europe/Paris"), utcDay(1));
    const { knownTimeZone } = await import("../db.js");
    assert.equal(await knownTimeZone("Europe/Paris"), "Europe/Paris");
    assert.equal(await knownTimeZone("Mars/Olympus"), null);
    assert.equal(await knownTimeZone("'; drop table events; --"), null);
  });
});
