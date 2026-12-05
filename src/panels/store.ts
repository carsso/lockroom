import type postgres from "postgres";
import { sql } from "../db.js";
import type { Lang } from "../i18n.js";
import type { Button, Code, EventKind, Panel } from "./types.js";

export async function upsertGuild(id: string, name?: string, icon?: string | null): Promise<void> {
  await sql`
    insert into guilds (id, name, icon) values (${id}, ${name ?? ""}, ${icon ?? null})
    on conflict (id) do update set
      name = coalesce(nullif(${name ?? ""}, ''), guilds.name),
      icon = case when ${name !== undefined} then ${icon ?? null} else guilds.icon end,
      updated_at = now()`;
}

export interface GuildSettings {
  log_channel_id: string | null;
  language: Lang | null;
}

export async function guildSettings(id: string): Promise<GuildSettings> {
  const [row] = await sql<GuildSettings[]>`select log_channel_id, language from guilds where id = ${id}`;
  return row ?? { log_channel_id: null, language: null };
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

// ---------- Panels ----------

export async function getPanel(id: string): Promise<Panel | undefined> {
  if (!isUuid(id)) return undefined;
  const [panel] = await sql<Panel[]>`select * from panels where id = ${id}`;
  return panel;
}

export async function panelByMessage(guildId: string, messageId: string): Promise<Panel | undefined> {
  const [panel] = await sql<Panel[]>`select * from panels where guild_id = ${guildId} and message_id = ${messageId}`;
  return panel;
}

export function guildPanels(guildId: string): Promise<Panel[]> {
  return sql<Panel[]>`select * from panels where guild_id = ${guildId} order by created_at`;
}

// ---------- Buttons ----------

export async function getButton(id: string): Promise<Button | undefined> {
  if (!isUuid(id)) return undefined;
  const [button] = await sql<Button[]>`select * from buttons where id = ${id}`;
  return button;
}

export function panelButtons(panelId: string): Promise<Button[]> {
  return sql<Button[]>`select * from buttons where panel_id = ${panelId} order by position, created_at`;
}

export function guildButtons(guildId: string) {
  return sql<(Button & { fails_24h: number })[]>`
    select b.*,
      (select count(*)::int from events e where e.button_id = b.id and e.kind = 'fail' and e.created_at > now() - interval '1 day') as fails_24h
    from buttons b where b.guild_id = ${guildId} order by b.position, b.created_at`;
}

// ---------- Codes ----------

export async function getCode(id: string): Promise<Code | undefined> {
  if (!isUuid(id)) return undefined;
  const [code] = await sql<Code[]>`select * from codes where id = ${id}`;
  return code;
}

export function buttonCodes(buttonId: string): Promise<Code[]> {
  return sql<Code[]>`select * from codes where button_id = ${buttonId} order by created_at`;
}

/** Codes of a whole panel, keyed by button, for rendering and the manager. */
export async function panelCodes(panelId: string): Promise<Map<string, Code[]>> {
  const rows = await sql<Code[]>`
    select c.* from codes c join buttons b on b.id = c.button_id where b.panel_id = ${panelId} order by c.created_at`;
  const out = new Map<string, Code[]>();
  for (const c of rows) out.set(c.button_id, [...(out.get(c.button_id) ?? []), c]);
  return out;
}

export function guildCodes(guildId: string) {
  return sql<(Code & { holders: number; last_unlock: Date | null })[]>`
    select c.*,
      (select max(created_at) from events e where e.code_id = c.id and e.kind = 'unlock') as last_unlock,
      (select count(*)::int from (${holdersQuery(sql`c.id`)}) h) as holders
    from codes c where c.guild_id = ${guildId} order by c.created_at`;
}

function holdersQuery(codeId: ReturnType<typeof sql>) {
  return sql`
    select user_id from (
      select distinct on (user_id) user_id, kind from events
      where code_id = ${codeId} and kind in ('unlock', 'release', 'revoke')
      order by user_id, created_at desc
    ) last where kind = 'unlock'`;
}

/** Users whose last recorded event on this code is an unlock: they should hold its role. */
export async function holders(codeId: string): Promise<string[]> {
  const rows = await sql<{ user_id: string }[]>`${holdersQuery(sql`${codeId}::uuid`)}`;
  return rows.map((r) => r.user_id);
}

// ---------- Events ----------

type Db = typeof sql | postgres.TransactionSql;

/** codeId is null for failures and lockouts, which count against the button. */
export async function recordEvent(buttonId: string, codeId: string | null, userId: string, username: string, kind: EventKind, db: Db = sql): Promise<void> {
  await db`insert into events (button_id, code_id, user_id, username, kind) values (${buttonId}, ${codeId}, ${userId}, ${username}, ${kind})`;
}

export function buttonEvents(buttonId: string, limit = 100) {
  return sql<{ user_id: string; username: string; kind: EventKind; code_id: string | null; created_at: Date }[]>`
    select user_id, username, kind, code_id, created_at from events where button_id = ${buttonId} order by created_at desc limit ${limit}`;
}

/** Runs fn in a transaction holding a lock per (button, member): code checks are serialized. */
export function withAttemptLock<T>(buttonId: string, userId: string, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${buttonId}), hashtext(${userId}))`;
    return fn(tx);
  }) as Promise<T>;
}

export interface AttemptState {
  fails: number;
  blockedUntil: Date | null;
}

/**
 * Failures on a button since the last lockout, within max(1 hour, lockout duration).
 * A success doesn't reset the count: on a button with several codes, entering a known
 * code and removing the role again would otherwise give unlimited guesses at the others.
 */
export async function attemptState(buttonId: string, userId: string, cooldownSeconds: number, db: Db = sql): Promise<AttemptState> {
  const window = Math.max(3600, cooldownSeconds);
  const [row] = await db<{ last_cooldown: Date | null; fails: number }[]>`
    with mine as (select kind, created_at from events where button_id = ${buttonId} and user_id = ${userId}),
    reset as (select max(created_at) as at from mine where kind = 'cooldown')
    select
      (select max(created_at) from mine where kind = 'cooldown') as last_cooldown,
      (select count(*)::int from mine, reset
        where kind = 'fail' and created_at > greatest(now() - ${window} * interval '1 second', coalesce(reset.at, '-infinity'))) as fails`;
  const lastCooldown = row?.last_cooldown ?? null;
  const until = lastCooldown ? new Date(lastCooldown.getTime() + cooldownSeconds * 1000) : null;
  return { fails: row?.fails ?? 0, blockedUntil: until && until > new Date() ? until : null };
}

// ---------- Stats ----------

export type StatsScope = { guildId: string } | { panelId: string } | { buttonId: string };

type Fragment = ReturnType<typeof sql>;

function scopeWhere(scope: StatsScope): Fragment {
  if ("guildId" in scope) return sql`b.guild_id = ${scope.guildId}`;
  if ("panelId" in scope) return sql`b.panel_id = ${scope.panelId}`;
  return sql`b.id = ${scope.buttonId}`;
}

export interface Stats {
  panels: number;
  buttons: number;
  codes: number;
  /** Distinct members who currently hold a role from a code in scope. */
  members: number;
  assigned_7d: number;
  assigned_30d: number;
  assigned_all: number;
  removed_30d: number;
  fails_24h: number;
  fails_7d: number;
  lockouts_7d: number;
  last_assigned: Date | null;
}

/** Latest unlock/release/revoke per (code, member): an unlock means the member holds the role. */
function currentHolders(where: Fragment): Fragment {
  return sql`
    select code_id, user_id from (
      select distinct on (e.code_id, e.user_id) e.code_id, e.user_id, e.kind
      from events e join buttons b on b.id = e.button_id
      where e.code_id is not null and e.kind in ('unlock', 'release', 'revoke') and ${where}
      order by e.code_id, e.user_id, e.created_at desc
    ) last where kind = 'unlock'`;
}

export async function stats(scope: StatsScope): Promise<Stats> {
  const where = scopeWhere(scope);
  const [row] = await sql<Stats[]>`
    select
      (select count(distinct b.panel_id)::int from buttons b where ${where}) as panels,
      (select count(*)::int from buttons b where ${where}) as buttons,
      (select count(*)::int from codes c join buttons b on b.id = c.button_id where ${where}) as codes,
      (select count(distinct user_id)::int from (${currentHolders(where)}) h) as members,
      count(*) filter (where e.kind = 'unlock' and e.created_at > now() - interval '7 days')::int as assigned_7d,
      count(*) filter (where e.kind = 'unlock' and e.created_at > now() - interval '30 days')::int as assigned_30d,
      count(*) filter (where e.kind = 'unlock')::int as assigned_all,
      count(*) filter (where e.kind in ('release', 'revoke') and e.created_at > now() - interval '30 days')::int as removed_30d,
      count(*) filter (where e.kind = 'fail' and e.created_at > now() - interval '1 day')::int as fails_24h,
      count(*) filter (where e.kind = 'fail' and e.created_at > now() - interval '7 days')::int as fails_7d,
      count(*) filter (where e.kind = 'cooldown' and e.created_at > now() - interval '7 days')::int as lockouts_7d,
      max(e.created_at) filter (where e.kind = 'unlock') as last_assigned
    from events e join buttons b on b.id = e.button_id
    where ${where}`;
  if ("guildId" in scope) {
    const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select count(*)::int as n from panels where guild_id = ${scope.guildId}`;
    row!.panels = n;
  }
  return row!;
}

export interface ButtonStatsRow {
  id: string;
  panel_id: string;
  label: string;
  enabled: boolean;
  members: number;
  assigned_30d: number;
  fails_7d: number;
}

export function buttonStats(scope: { guildId: string } | { panelId: string }) {
  const where = scopeWhere(scope);
  return sql<ButtonStatsRow[]>`
    select b.id, b.panel_id, b.label, b.enabled,
      (select count(distinct h.user_id)::int from (${currentHolders(sql`b.id = b2.id`)}) h) as members,
      (select count(*)::int from events e where e.button_id = b2.id and e.kind = 'unlock' and e.created_at > now() - interval '30 days') as assigned_30d,
      (select count(*)::int from events e where e.button_id = b2.id and e.kind = 'fail' and e.created_at > now() - interval '7 days') as fails_7d
    from buttons b2 join buttons b on b.id = b2.id
    where ${where}
    order by b.position, b.created_at`;
}

export interface CodeStatsRow {
  id: string;
  name: string | null;
  role_id: string;
  members: number;
  assigned_30d: number;
  last_assigned: Date | null;
}

export function codeStats(buttonId: string) {
  return sql<CodeStatsRow[]>`
    select c.id, c.name, c.role_id,
      (select count(*)::int from (${currentHolders(sql`b.id = ${buttonId}`)}) h where h.code_id = c.id) as members,
      (select count(*)::int from events e where e.code_id = c.id and e.kind = 'unlock' and e.created_at > now() - interval '30 days') as assigned_30d,
      (select max(e.created_at) from events e where e.code_id = c.id and e.kind = 'unlock') as last_assigned
    from codes c where c.button_id = ${buttonId}
    order by c.created_at`;
}

/** Roles assigned and incorrect codes per day, oldest first, today included. */
export function daily(scope: StatsScope, days = 30) {
  const where = scopeWhere(scope);
  return sql<{ day: string; assigned: number; fails: number }[]>`
    select to_char(d, 'YYYY-MM-DD') as day,
      count(e.button_id) filter (where e.kind = 'unlock')::int as assigned,
      count(e.button_id) filter (where e.kind = 'fail')::int as fails
    from generate_series(current_date - ${days - 1}::int, current_date, interval '1 day') d
    left join (select e.kind, e.created_at, e.button_id from events e join buttons b on b.id = e.button_id where ${where}) e
      on e.created_at >= d and e.created_at < d + interval '1 day'
    group by d order by d`;
}
