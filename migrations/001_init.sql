create table guilds (
  id text primary key,
  name text not null default '',
  icon text,
  log_channel_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A message in a channel showing one or more locks.
create table panels (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null references guilds(id) on delete cascade,
  channel_id text not null,
  message_id text,
  title text not null,
  description text not null default '',
  color integer not null default 16098596,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index panels_guild_idx on panels (guild_id);

create table locks (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null references guilds(id) on delete cascade,
  panel_id uuid references panels(id) on delete set null,
  position integer not null default 0,
  name text not null,
  description text not null default '',
  emoji text,
  role_id text not null,
  role_managed boolean not null default false,
  -- Channel the role opens. Null when unknown (imported locks).
  channel_id text,
  -- Whether Lockroom set the channel overwrites itself (and must undo them on delete).
  manage_permissions boolean not null default true,
  everyone_overwrite jsonb,
  hint text,
  welcome_message text,
  announce_unlocks boolean not null default false,
  password_hash text not null,
  case_sensitive boolean not null default false,
  max_attempts integer not null default 5,
  cooldown_seconds integer not null default 300,
  hint_after integer not null default 2,
  enabled boolean not null default true,
  imported_from text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index locks_guild_idx on locks (guild_id);
create index locks_panel_idx on locks (panel_id, position);

create table lock_events (
  id bigserial primary key,
  lock_id uuid not null references locks(id) on delete cascade,
  user_id text not null,
  username text not null default '',
  kind text not null check (kind in ('unlock', 'fail', 'cooldown', 'release', 'revoke')),
  created_at timestamptz not null default now()
);
create index lock_events_lock_idx on lock_events (lock_id, created_at desc);
create index lock_events_user_idx on lock_events (lock_id, user_id, created_at desc);

create table sessions (
  id text primary key,
  user_id text not null,
  username text not null,
  avatar text,
  access_token text not null,
  guilds jsonb not null default '[]',
  guilds_fetched_at timestamptz not null default now(),
  csrf text not null,
  expires_at timestamptz not null
);
create index sessions_expires_idx on sessions (expires_at);
