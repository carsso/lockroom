import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { loadPublicKey, verifySignature } from "./verify.js";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const key = loadPublicKey(publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"));
const sig = (ts: string, body: string) => sign(null, Buffer.from(ts + body), privateKey).toString("hex");

test("accepts Discord's ed25519 signature over timestamp + body", () => {
  assert.ok(verifySignature(key, '{"type":1}', sig("1700000000", '{"type":1}'), "1700000000"));
});

test("rejects a changed body, timestamp or malformed signature", () => {
  const s = sig("1700000000", '{"type":1}');
  assert.ok(!verifySignature(key, '{"type":2}', s, "1700000000"));
  assert.ok(!verifySignature(key, '{"type":1}', s, "1700000001"));
  assert.ok(!verifySignature(key, '{"type":1}', "zz", "1700000000"));
  assert.ok(!verifySignature(key, '{"type":1}', "00".repeat(64), "1700000000"));
});
