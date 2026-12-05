import assert from "node:assert/strict";
import { test } from "node:test";
import "./unit-harness.js";

const { devIndexHtml, isDev, isDevName } = await import("../instance.js");

test("a bot named with a DEV word marks a DEV instance", () => {
  for (const name of ["Lockroom DEV", "lockroom-dev", "Dev Lockroom"]) assert.equal(isDevName(name), true, name);
  for (const name of ["Lockroom", "Lockroom Devices", "Devlin"]) assert.equal(isDevName(name), false, name);
});

test("the production bot is not DEV", async () => {
  assert.equal(await isDev(), false);
});

test("the DEV page gets a tag and a marked title", () => {
  const html = '<!doctype html>\n<html lang="en">\n<head><title>Lockroom · Discord Bot</title></head>';
  assert.equal(devIndexHtml(html), '<!doctype html>\n<html data-env="dev" lang="en">\n<head><title>Lockroom DEV · Discord Bot</title></head>');
});
