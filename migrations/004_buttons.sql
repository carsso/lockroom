-- Panel → buttons → codes. A button holds its look and limits; each code assigns a role.
create table buttons (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null references guilds(id) on delete cascade,
  panel_id uuid not null references panels(id) on delete cascade,
  position integer not null default 0,
  label text not null,
  emoji text,
  style integer not null default 1,
  description text not null default '',
  enabled boolean not null default true,
  case_sensitive boolean not null default false,
  max_attempts integer not null default 5,
  cooldown_seconds integer not null default 300,
  imported_from text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index buttons_panel_idx on buttons (panel_id, position);

-- Each existing lock becomes a button (same id) holding one code.
insert into buttons (id, guild_id, panel_id, position, label, emoji, style, description, enabled,
                     case_sensitive, max_attempts, cooldown_seconds, imported_from, created_at)
select id, guild_id, panel_id, position, coalesce(button_label, name), emoji, button_style, description, enabled,
       case_sensitive, max_attempts, cooldown_seconds, imported_from, created_at
from locks where panel_id is not null;

alter table locks rename to codes;
alter table codes add column button_id uuid references buttons(id) on delete cascade;
update codes set button_id = id;
delete from codes where button_id is null;
alter table codes alter column button_id set not null;
-- `name` is now an optional admin label for the code.
alter table codes alter column name drop not null;
update codes set name = null;
alter table codes
  drop column panel_id, drop column position, drop column description, drop column emoji,
  drop column button_label, drop column button_style, drop column enabled, drop column case_sensitive,
  drop column max_attempts, drop column cooldown_seconds;
create index codes_button_idx on codes (button_id);
alter index locks_guild_idx rename to codes_guild_idx;

alter table lock_events rename to events;
alter table events rename column lock_id to code_id;
alter table events add column button_id uuid references buttons(id) on delete cascade;
update events e set button_id = c.button_id from codes c where c.id = e.code_id;
delete from events where button_id is null;
alter table events drop constraint lock_events_target;
alter table events drop column panel_id;
alter table events alter column button_id set not null;
drop index if exists lock_events_lock_idx;
drop index if exists lock_events_user_idx;
drop index if exists lock_events_panel_user_idx;
create index events_code_idx on events (code_id, created_at desc) where code_id is not null;
create index events_button_user_idx on events (button_id, user_id, created_at desc);

alter table panels drop column entry_mode, drop column combined_label;
