import assert from "node:assert/strict";
import { test } from "node:test";
import { langOf, tr } from "./i18n.js";

test("langOf picks French only for fr locales", () => {
  assert.equal(langOf("fr"), "fr");
  assert.equal(langOf("fr-CA,fr;q=0.9"), "fr");
  assert.equal(langOf("en-US"), "en");
  assert.equal(langOf("de"), "en");
  assert.equal(langOf(undefined), "en");
});

test("tr returns the string for the language", () => {
  assert.equal(tr("fr")("Code", "Code"), "Code");
  assert.equal(tr("en")("Hello", "Bonjour"), "Hello");
});
