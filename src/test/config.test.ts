import assert from "node:assert/strict";
import { test } from "node:test";
import { config, safeNextOf } from "./unit-harness.js";

test("database URL comes from POSTGRES_PASSWORD alone, DATABASE_URL overrides", async () => {
  const { databaseUrlFrom } = await import("../config.js");
  assert.equal(databaseUrlFrom({ POSTGRES_PASSWORD: "p@ss/word" }), "postgres://lockroom:p%40ss%2Fword@postgres:5432/lockroom");
  assert.equal(databaseUrlFrom({ POSTGRES_PASSWORD: "x", POSTGRES_HOST: "db" }), "postgres://lockroom:x@db:5432/lockroom");
  assert.equal(databaseUrlFrom({ DATABASE_URL: "postgres://a@b/c", POSTGRES_PASSWORD: "x" }), "postgres://a@b/c");
  assert.throws(() => databaseUrlFrom({}), /POSTGRES_PASSWORD/);
});

test("legal details and Discord API base come from the environment", () => {
  assert.equal(config.legal.publisher, null);
  assert.equal(config.legal.contact, "privacy@example.test");
  assert.match(config.discordApi, /^http:\/\/127\.0\.0\.1:\d+\/api$/);
});

test("safeNext keeps same-site paths only", () => {
  const safeNext = safeNextOf();
  assert.equal(safeNext("/guilds/1?x=1#y"), "/guilds/1?x=1#y");
  for (const evil of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example", "evil", "", null, 42]) {
    assert.equal(safeNext(evil), "/", JSON.stringify(evil));
  }
  // Still encoded: a harmless path on this site.
  const encoded = safeNext("/%09/evil.example");
  assert.equal(new URL(encoded, "https://lockroom.test").origin, "https://lockroom.test");
});
