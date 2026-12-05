import assert from "node:assert/strict";
import { test } from "node:test";
import type { APIChannel, APIGuild, APIGuildMember, APIRole } from "discord-api-types/v10";
import { canManageGuild, channelPermissions, has, highestRolePosition, memberPermissions, P } from "./permissions.js";

const guild = { id: "1", owner_id: "99" } as APIGuild;
const role = (id: string, permissions: bigint, position: number) => ({ id, permissions: String(permissions), position }) as APIRole;
const roles = [role("1", P.ViewChannel, 0), role("10", P.ManageRoles, 5), role("20", P.Administrator, 9)];
const member = (id: string, r: string[]) => ({ user: { id }, roles: r }) as unknown as APIGuildMember;
const channel = (overwrites: { id: string; type: number; allow: bigint; deny: bigint }[]) =>
  ({ permission_overwrites: overwrites.map((o) => ({ ...o, allow: String(o.allow), deny: String(o.deny) })) }) as unknown as APIChannel;

test("has treats Administrator as every permission", () => {
  assert.ok(has(P.Administrator, P.ManageRoles));
  assert.ok(has(P.ManageRoles | P.ViewChannel, P.ManageRoles));
  assert.ok(!has(P.ViewChannel, P.ManageRoles));
});

test("canManageGuild reads Discord's string permissions", () => {
  assert.ok(canManageGuild(String(P.ManageGuild)));
  assert.ok(canManageGuild(String(P.Administrator)));
  assert.ok(!canManageGuild("0"));
});

test("memberPermissions combines @everyone and the member's roles; the owner has everything", () => {
  assert.equal(memberPermissions(guild, roles, member("5", [])), P.ViewChannel);
  assert.equal(memberPermissions(guild, roles, member("5", ["10"])), P.ViewChannel | P.ManageRoles);
  assert.equal(memberPermissions(guild, roles, member("99", [])), P.Administrator);
});

test("highestRolePosition ignores roles the member doesn't have", () => {
  assert.equal(highestRolePosition(roles, member("5", ["10"])), 5);
  assert.equal(highestRolePosition(roles, member("5", [])), 0);
});

test("channelPermissions applies @everyone, role then member overwrites", () => {
  const m = member("5", ["10"]);
  const hidden = channel([{ id: "1", type: 0, allow: 0n, deny: P.ViewChannel }]);
  assert.ok(!has(channelPermissions(guild, roles, m, hidden), P.ViewChannel));
  const roleAllowed = channel([
    { id: "1", type: 0, allow: 0n, deny: P.ViewChannel },
    { id: "10", type: 0, allow: P.ViewChannel, deny: 0n },
  ]);
  assert.ok(has(channelPermissions(guild, roles, m, roleAllowed), P.ViewChannel));
  const memberDenied = channel([
    { id: "10", type: 0, allow: P.ViewChannel, deny: 0n },
    { id: "5", type: 1, allow: 0n, deny: P.ViewChannel },
  ]);
  assert.ok(!has(channelPermissions(guild, roles, m, memberDenied), P.ViewChannel));
  assert.ok(has(channelPermissions(guild, roles, member("6", ["20"]), hidden), P.ViewChannel), "admins ignore overwrites");
});
