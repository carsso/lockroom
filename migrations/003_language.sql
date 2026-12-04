-- Language of public messages (panels, announcements, log). Null: follow the server's Discord locale.
alter table guilds add column language text check (language in ('en', 'fr'));
