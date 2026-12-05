import assert from "node:assert/strict";
import { test } from "node:test";
import { redact } from "./log.js";

test("redact hides webhook and interaction tokens", () => {
  assert.equal(
    redact("POST https://discord.com/api/v10/webhooks/123/aBc-d_E/messages/@original"),
    "POST https://discord.com/api/v10/webhooks/123/***/messages/@original",
  );
  assert.equal(redact("/interactions/456/tok.en/callback?x=1"), "/interactions/456/***/callback?x=1");
  assert.equal(redact("/channels/789/messages"), "/channels/789/messages");
});
