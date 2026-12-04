import { createPublicKey, verify, type KeyObject } from "node:crypto";

// DER prefix turning a raw 32-byte ed25519 key into SPKI.
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function loadPublicKey(hex: string): KeyObject {
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(hex, "hex")]), format: "der", type: "spki" });
}

export function verifySignature(key: KeyObject, body: string, signature: string, timestamp: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(signature)) return false;
  return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, "hex"));
}
