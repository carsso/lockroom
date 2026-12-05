import { describe, expect, it } from "vitest";
import { guildDetail } from "../test/helpers";
import type { Channel, Role } from "./api";
import { channelChoices, channelIcon, channelName, groupChannels, mentionNames, roleChoices, roleOf } from "./guild";
import { setLang } from "./i18n";

const ch = (id: string, name: string, type: number, position: number, parentId: string | null = null): Channel => ({
  id,
  name,
  type,
  position,
  parentId,
  canLock: true,
  canPost: true,
  canWebhook: true,
});

const role = (id: string, name: string, color: number, assignable: boolean, position = 0): Role => ({ id, name, color, assignable, position });

// Deliberately shuffled: categories and channels out of order.
const channels: Channel[] = [
  ch("c2", "Staff", 4, 2),
  ch("t3", "mods", 0, 1, "c2"),
  ch("t1", "rules", 0, 1),
  ch("c1", "General", 4, 1),
  ch("v1", "Voice", 2, 3, "c1"),
  ch("t2", "chat", 0, 0, "c1"),
  ch("t0", "welcome", 0, 0),
  ch("c3", "Empty", 4, 3),
];

describe("channelIcon", () => {
  it("maps known channel types and defaults to #", () => {
    expect(channelIcon(0)).toBe("#");
    expect(channelIcon(2)).toBe("🔊");
    expect(channelIcon(5)).toBe("📢");
    expect(channelIcon(15)).toBe("💬");
    expect(channelIcon(99)).toBe("#");
  });
});

describe("groupChannels", () => {
  it("puts uncategorized channels first, then categories in sidebar order, each sorted by position", () => {
    const groups = groupChannels(channels, () => true);
    expect(groups.map((g) => [g.label, g.channels.map((c) => c.id)])).toEqual([
      ["No category", ["t0", "t1"]],
      ["General", ["t2", "v1"]],
      ["Staff", ["t3"]],
    ]);
  });

  it("drops empty groups, including ones emptied by the filter", () => {
    const groups = groupChannels(channels, (c) => c.type === 2);
    expect(groups.map((g) => g.label)).toEqual(["General"]);
  });

  it("never lists categories as channels", () => {
    const ids = groupChannels(channels, () => true).flatMap((g) => g.channels.map((c) => c.type));
    expect(ids).not.toContain(4);
  });

  it("translates the no-category label", () => {
    setLang("fr");
    expect(groupChannels(channels, () => true)[0]!.label).toBe("Sans catégorie");
  });

  it("does not mutate its input", () => {
    const copy = channels.map((c) => c.id);
    groupChannels(channels, () => true);
    expect(channels.map((c) => c.id)).toEqual(copy);
  });
});

describe("channelChoices", () => {
  it("shapes groups for SearchSelect with icons", () => {
    const groups = channelChoices(channels, (c) => c.parentId === "c1");
    expect(groups).toEqual([
      {
        label: "General",
        options: [
          { value: "t2", label: "chat", icon: "#" },
          { value: "v1", label: "Voice", icon: "🔊" },
        ],
      },
    ]);
  });
});

describe("roleChoices", () => {
  const roles = [role("r1", "Admin", 0xff0000, false), role("r2", "Member", 0, true), role("r3", "Mod", 0x00ff00, false)];

  it("keeps the order and colors roles", () => {
    const [group] = roleChoices(roles);
    expect(group!.options.map((o) => o.value)).toEqual(["r1", "r2", "r3"]);
    expect(group!.options[0]!.color).toBe("#ff0000");
    expect(group!.options[1]!.color).toBe("var(--muted)");
  });

  it("disables roles above the bot with a hint without parentheses", () => {
    const [group] = roleChoices(roles);
    expect(group!.options[0]).toMatchObject({ disabled: true, hint: "above Lockroom" });
    expect(group!.options[1]).toMatchObject({ disabled: false, hint: undefined });
  });

  it("keeps the current role pickable even if above the bot", () => {
    const [group] = roleChoices(roles, "r3");
    expect(group!.options[2]!.disabled).toBe(false);
    expect(group!.options[0]!.disabled).toBe(true);
  });

  it("translates the hint", () => {
    setLang("fr");
    expect(roleChoices(roles)[0]!.options[0]!.hint).toBe("au-dessus de Lockroom");
  });
});

describe("mention and lookup helpers", () => {
  const d = guildDetail({ channels: [ch("1", "general", 0, 0), ch("2", "Voice", 2, 1)], roles: [role("9", "Staff", 0xabcdef, true)] });

  it("mentionNames maps ids to names and colors", () => {
    expect(mentionNames(d)).toEqual({ channels: { "1": "general", "2": "Voice" }, roles: { "9": { name: "Staff", color: 0xabcdef } } });
    expect(mentionNames(null)).toEqual({});
  });

  it("channelName shows the icon and name, a dash when unset and a placeholder when gone", () => {
    expect(channelName(d, "2")).toBe("🔊 Voice");
    expect(channelName(d, null)).toBe("—");
    expect(channelName(d, undefined)).toBe("—");
    expect(channelName(d, "404")).toBe("deleted channel");
    expect(channelName(null, "1")).toBe("deleted channel");
  });

  it("roleOf finds a role or returns undefined", () => {
    expect(roleOf(d, "9")?.name).toBe("Staff");
    expect(roleOf(d, "404")).toBeUndefined();
    expect(roleOf(null, "9")).toBeUndefined();
  });
});
