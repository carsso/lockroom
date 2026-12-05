-- Panel images uploaded from the dashboard, served at a public URL for Discord.
create table panel_images (
  panel_id uuid primary key references panels(id) on delete cascade,
  type text not null,
  hash text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
