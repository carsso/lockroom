import assert from "node:assert/strict";
import { test } from "node:test";
import { emojify } from "./emoji.js";
import shortcodes from "./emoji-shortcodes.json" with { type: "json" };

test("shortcodes become emoji, as the Discord app does", () => {
  assert.equal(emojify(":circus_tent: EVENTS :circus_tent:", shortcodes), "🎪 EVENTS 🎪");
  assert.equal(emojify(":thumbsup: :+1: :heart: :flag_fr: :White_Check_Mark:", shortcodes), "👍 👍 ❤️ 🇫🇷 ✅");
});

test("unknown names, times and code spans stay as typed", () => {
  assert.equal(emojify(":nope: 10:30:45 `:smile:` ``", shortcodes), ":nope: 10:30:45 `:smile:` ``");
});
