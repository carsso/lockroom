-- The easy-roles importer is gone.
alter table buttons drop column if exists imported_from;
alter table codes drop column if exists imported_from;
