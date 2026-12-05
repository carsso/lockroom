/**
 * Imports easy-roles menus from a mongoexport of its `guilds` and `secrets` collections.
 *
 *   node dist/import/easy-roles.js --dir ./export [--guild <id>] [--apply] [--delete-old]
 *
 * Each easy-roles menu message becomes a Lockroom panel, each password-protected button a button
 * with one code that reuses the existing role. Channel permissions are left as they are.
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { migrate, sql } from "../db.js";
import { apply, oid, plan, print, readExport, type ExportedGuild, type ExportedSecret } from "./easy-roles-lib.js";

const { values: args } = parseArgs({
  options: {
    dir: { type: "string", default: "." },
    guild: { type: "string" },
    apply: { type: "boolean", default: false },
    "delete-old": { type: "boolean", default: false },
  },
});

await migrate();
const guilds = await readExport<ExportedGuild>(join(args.dir!, "guilds.json"));
const secrets = new Map((await readExport<ExportedSecret>(join(args.dir!, "secrets.json"))).map((s) => [oid(s._id), s.text]));
const panels = await plan(guilds, secrets, { guild: args.guild });
print(panels);

if (!panels.some((p) => p.buttons.length)) {
  console.log("\nNothing to import.");
} else if (!args.apply) {
  console.log("\nDry run only. Run again with --apply to import (and --delete-old to delete the old menus).");
} else {
  await apply(panels, { deleteOld: args["delete-old"] });
  if (!args["delete-old"]) {
    console.log("\nThe old easy-roles menus are still there. Their buttons will stop working once easy-roles is stopped.");
  }
}
await sql.end();
