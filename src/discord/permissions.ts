import { PermissionFlagsBits, type APIChannel, type APIGuild, type APIGuildMember, type APIRole } from "discord-api-types/v10";

export const P = PermissionFlagsBits;

/** What Lockroom asks for when invited, with display names for "missing permission" notices. */
export const REQUIRED_PERMISSIONS: { flag: bigint; en: string; fr: string }[] = [
  { flag: P.ViewChannel, en: "View Channels", fr: "Voir les salons" },
  { flag: P.SendMessages, en: "Send Messages", fr: "Envoyer des messages" },
  { flag: P.EmbedLinks, en: "Embed Links", fr: "Intégrer des liens" },
  { flag: P.ManageRoles, en: "Manage Roles", fr: "Gérer les rôles" },
  { flag: P.ManageWebhooks, en: "Manage Webhooks", fr: "Gérer les webhooks" },
  { flag: P.ChangeNickname, en: "Change Nickname", fr: "Changer le pseudo" },
];

export function has(perms: bigint, flag: bigint): boolean {
  return (perms & P.Administrator) === P.Administrator || (perms & flag) === flag;
}

export function canManageGuild(perms: string | bigint): boolean {
  return has(BigInt(perms), P.ManageGuild);
}

/** Guild-level permissions of a member, from its roles. */
export function memberPermissions(guild: APIGuild, roles: APIRole[], member: APIGuildMember): bigint {
  if (member.user?.id === guild.owner_id) return P.Administrator;
  let perms = 0n;
  for (const role of roles) {
    if (role.id === guild.id || member.roles.includes(role.id)) perms |= BigInt(role.permissions);
  }
  return perms;
}

export function highestRolePosition(roles: APIRole[], member: APIGuildMember): number {
  return roles.filter((r) => member.roles.includes(r.id)).reduce((max, r) => Math.max(max, r.position), 0);
}

/** Bot permissions in a given channel, applying overwrites. */
export function channelPermissions(guild: APIGuild, roles: APIRole[], member: APIGuildMember, channel: APIChannel): bigint {
  let perms = memberPermissions(guild, roles, member);
  if (has(perms, P.Administrator)) return perms;
  const overwrites = "permission_overwrites" in channel ? (channel.permission_overwrites ?? []) : [];
  const apply = (o: { allow: string; deny: string } | undefined) => {
    if (!o) return;
    perms &= ~BigInt(o.deny);
    perms |= BigInt(o.allow);
  };
  apply(overwrites.find((o) => o.id === guild.id));
  let allow = 0n;
  let deny = 0n;
  for (const o of overwrites) {
    if (o.type === 0 && o.id !== guild.id && member.roles.includes(o.id)) {
      allow |= BigInt(o.allow);
      deny |= BigInt(o.deny);
    }
  }
  perms = (perms & ~deny) | allow;
  apply(overwrites.find((o) => o.type === 1 && o.id === member.user?.id));
  return perms;
}
