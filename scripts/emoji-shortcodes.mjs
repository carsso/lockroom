// Regenerates the emoji data from emojibase-data (MIT): `npm run emoji`.
// - src/emoji-shortcodes.json: `:name:` → emoji, merging the emojibase, GitHub and Slack (iamcal) names, which cover Discord's.
// - web/src/emoji-picker.json: the dashboard picker, by group, each emoji with its Discord-style name and search words.
import { readFile, writeFile } from "node:fs/promises";

const read = async (path) => JSON.parse(await readFile(new URL(`../node_modules/emojibase-data/en/${path}`, import.meta.url), "utf8"));
const compact = await read("compact.json");
const unicode = new Map(compact.flatMap((e) => [[e.hexcode, e.unicode], ...(e.skins ?? []).map((s) => [s.hexcode, s.unicode])]));

const names = {};
const firstName = new Map(); // hexcode → the name Discord most likely shows (Slack, then GitHub, then emojibase)
for (const set of ["emojibase", "github", "iamcal"]) {
  for (const [hex, codes] of Object.entries(await read(`shortcodes/${set}.json`))) {
    const list = [codes].flat();
    for (const name of list) if (unicode.has(hex)) names[name] = unicode.get(hex);
    if (list[0]) firstName.set(hex, list[0]);
  }
}
const sorted = Object.fromEntries(Object.entries(names).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(new URL("../src/emoji-shortcodes.json", import.meta.url), JSON.stringify(sorted) + "\n");

// Group 2 holds skin tone and hair components, not emoji to pick.
const groups = [];
for (const e of [...compact].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
  if (e.group === undefined || e.group === 2 || !firstName.has(e.hexcode)) continue;
  (groups[e.group] ??= []).push([e.unicode, firstName.get(e.hexcode), [e.label, ...(e.tags ?? [])].join(" ").toLowerCase()]);
}
const picker = groups.map((emoji, group) => emoji && { group, emoji }).filter(Boolean);
await writeFile(new URL("../web/src/emoji-picker.json", import.meta.url), JSON.stringify(picker) + "\n");
console.log(`${Object.keys(sorted).length} shortcodes, ${picker.reduce((n, g) => n + g.emoji.length, 0)} emoji in the picker`);
