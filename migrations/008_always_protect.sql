-- A code with a channel always protects it: the opt-out is gone.
alter table codes drop column manage_permissions;
