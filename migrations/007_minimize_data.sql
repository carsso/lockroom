-- Data minimization: no usernames, no code creator, and member IDs only on recent failures
-- (needed for the lockout, then dropped by the periodic purge).
alter table events alter column user_id drop not null;
update events set user_id = null where kind not in ('fail', 'cooldown') or created_at < now() - interval '1 day';
alter table events drop column username;
alter table codes drop column created_by;
