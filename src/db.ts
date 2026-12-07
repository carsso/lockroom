import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { config } from "./config.js";

// Session time zone, the fallback for daily stats: the process's (TZ, else the host's).
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const sql = postgres(config.databaseUrl, {
  onnotice: () => {},
  transform: { undefined: null },
  connection: timeZone && timeZone !== "Etc/Unknown" ? { TimeZone: timeZone } : {},
});

let zones: Promise<Set<string>> | undefined;

/** `name` if Postgres knows this time zone, else null. */
export async function knownTimeZone(name: string | undefined): Promise<string | null> {
  if (!name || name.length > 64) return null;
  zones ??= sql<{ name: string }[]>`select name from pg_timezone_names`.then(
    (rows) => new Set(rows.map((r) => r.name)),
    (err) => {
      zones = undefined;
      throw err;
    },
  );
  return (await zones).has(name) ? name : null;
}

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));

export async function migrate(): Promise<void> {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const applied = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const body = await readFile(migrationsDir + file, "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into schema_migrations (name) values (${file})`;
    });
    console.log(`Applied migration ${file}`);
  }
}
