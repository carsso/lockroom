-- Codes become readable by admins: stored encrypted (AES-256-GCM) instead of hashed.
alter table locks add column password_enc text;
alter table locks alter column password_hash drop not null;
alter table locks drop column hint;
alter table locks drop column hint_after;
alter table locks add column button_label text;
alter table locks add column button_style integer not null default 1;

-- 'separate': one button per access, 'combined': a single button accepting any code, 'both'.
alter table panels add column entry_mode text not null default 'separate'
  check (entry_mode in ('separate', 'combined', 'both'));
alter table panels add column combined_label text;

-- Failed attempts on a combined button belong to the panel, not to one access.
alter table lock_events alter column lock_id drop not null;
alter table lock_events add column panel_id uuid references panels(id) on delete cascade;
alter table lock_events add constraint lock_events_target check (lock_id is not null or panel_id is not null);
create index lock_events_panel_user_idx on lock_events (panel_id, user_id, created_at desc) where panel_id is not null;
