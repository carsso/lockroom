-- Bot avatar per panel, stored with the panel image.
alter table panels add column bot_avatar_url text;
alter table panel_images add column kind text not null default 'image';
alter table panel_images drop constraint panel_images_pkey;
alter table panel_images add primary key (panel_id, kind);
-- posted_as now holds the webhook author: "name\navatar URL".
update panels set posted_as = posted_as || E'\n' where posted_as is not null;
