import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { codesMatch, decryptCode, encryptCode, normalize } from "./password.js";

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
