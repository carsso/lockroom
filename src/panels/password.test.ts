import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import { test } from "node:test";
import { checkLegacyHash, codesMatch, decryptCode, encryptCode, normalize } from "./password.js";

test("old scrypt hashes still match, and malformed ones never do", async () => {
  const salt = randomBytes(16);
  const legacy = (input: string, n = 1024, len = 32) =>
    `scrypt$${n}$8$1$${salt.toString("base64")}$${scryptSync(input, salt, len, { N: n, r: 8, p: 1, maxmem: 2 ** 31 }).toString("base64")}`;
  const stored = legacy(normalize("Open Sesame", false));
  assert.equal(await checkLegacyHash("open  sesame", stored, false), true);
  assert.equal(await checkLegacyHash("open sesam", stored, false), false);
  assert.equal(await checkLegacyHash("x", "bcrypt$1$2$3$4$5", false), false);
  assert.equal(await checkLegacyHash("x", `scrypt$1024$8$1$${salt.toString("base64")}$`, false), false, "empty hash");
  assert.equal(await checkLegacyHash("x", legacy("x", 2 ** 18), false), false, "absurd cost");
  assert.equal(await checkLegacyHash("x", legacy("x", 1024, 8), false), false, "short hash");
});

test("lenient normalization ignores case, accents and spacing", () => {
  assert.equal(normalize("  Clé   Dorée ", false), "cle doree");
  assert.equal(normalize("  Clé   Dorée ", true), "Clé Dorée");
});

test("codes round-trip through encryption", () => {
  const key = randomBytes(32);
  const stored = encryptCode("Éléphant Rose", key);
  assert.notEqual(stored, encryptCode("Éléphant Rose", key));
  assert.equal(decryptCode(stored, key), "Éléphant Rose");
  assert.throws(() => decryptCode(stored, randomBytes(32)));
});

test("matching respects the case setting", () => {
  assert.ok(codesMatch("elephant  ROSE", "Éléphant Rose", false));
  assert.ok(!codesMatch("elephant rose", "Éléphant Rose", true));
  assert.ok(codesMatch(" Éléphant Rose", "Éléphant Rose", true));
  assert.ok(!codesMatch("elephant", "Éléphant Rose", false));
});
