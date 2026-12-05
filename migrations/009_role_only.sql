-- Lockroom never touches channel permissions: a code only hands out a role.
-- A code's channel now only receives arrival announcements.
update codes set channel_id = null where not announce_unlocks;
alter table codes rename column channel_id to announce_channel_id;
alter table codes drop column announce_unlocks;
alter table codes drop column everyone_overwrite;
