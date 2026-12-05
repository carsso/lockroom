import assert from "node:assert/strict";
import { test } from "node:test";
import { PresenceUpdateStatus } from "discord-api-types/v10";
import "../test/harness.js";

// After the harness: config reads the environment it sets.
const { connectGateway, presence } = await import("./gateway.js");

function fakeManager(failures = 0) {
  const state = { options: null as any, connects: 0, handlers: new Map<string, Function>() };
  const make = (options: any) => {
    state.options = options;
    return {
      on: (event: string, fn: Function) => (state.handlers.set(event, fn), undefined as any),
      connect: async () => {
        if (state.connects++ < failures) throw new Error("gateway down");
      },
      destroy: async () => {},
    };
  };
  return { state, make };
}

test("connects with no intent, shown online", async () => {
  const { state, make } = fakeManager();
  await connectGateway(make as any);
  assert.equal(state.options.intents, 0);
  assert.equal(state.options.initialPresence, presence);
  assert.equal(presence.status, PresenceUpdateStatus.Online);
  assert.ok(state.handlers.has("error"), "errors are logged, not thrown");
});

test("retries until the first connection works", async () => {
  const { state, make } = fakeManager(2);
  await connectGateway(make as any, 1);
  assert.equal(state.connects, 3);
});
