-- Custom bot name per panel: the panel is then posted through a webhook owned by Lockroom.
alter table panels
  add column bot_name text,
  add column webhook_id text,
  add column webhook_token text,
  -- Name the current message was posted under; null when posted by the bot itself.
  add column posted_as text;
