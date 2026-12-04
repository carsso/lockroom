import { hex, type Channel, type GuildDetail, type Role } from "./api";
import type { SearchGroup } from "./components/SearchSelect.vue";
import { t } from "./i18n";
import type { MentionNames } from "./md";

const ICONS: Record<number, string> = { 0: "#", 2: "🔊", 5: "📢", 13: "🎙️", 15: "💬", 16: "🖼️" };
export const channelIcon = (type: number) => ICONS[type] ?? "#";

export interface ChannelGroup {
  label: string;
  channels: Channel[];
}

/** Channels grouped under their category, in Discord's sidebar order. */
export function groupChannels(channels: Channel[], keep: (c: Channel) => boolean): ChannelGroup[] {
  const categories = channels.filter((c) => c.type === 4).sort((a, b) => a.position - b.position);
  const items = channels.filter((c) => c.type !== 4 && keep(c)).sort((a, b) => a.position - b.position);
  const groups: ChannelGroup[] = [{ label: t.value.common.noCategory, channels: items.filter((c) => !c.parentId) }];
  for (const cat of categories) groups.push({ label: cat.name, channels: items.filter((c) => c.parentId === cat.id) });
  return groups.filter((g) => g.channels.length);
}

/** Same grouping, shaped for SearchSelect. */
export function channelChoices(channels: Channel[], keep: (c: Channel) => boolean): SearchGroup[] {
  return groupChannels(channels, keep).map((g) => ({
    label: g.label,
    options: g.channels.map((c) => ({ value: c.id, label: c.name, icon: channelIcon(c.type) })),
  }));
}

/** Roles from the top down; those above Lockroom can't be picked (except the current one). */
export function roleChoices(roles: Role[], current?: string): SearchGroup[] {
  return [
    {
      options: roles.map((r) => ({
        value: r.id,
        label: r.name,
        color: r.color ? hex(r.color) : "var(--muted)",
        hint: r.assignable ? undefined : t.value.code.aboveBot.replace(/^\s*\((.*)\)$/, "$1"),
        disabled: !r.assignable && r.id !== current,
      })),
    },
  ];
}

export function mentionNames(d: GuildDetail | null): MentionNames {
  if (!d) return {};
  return {
    channels: Object.fromEntries(d.channels.map((c) => [c.id, c.name])),
    roles: Object.fromEntries(d.roles.map((r) => [r.id, { name: r.name, color: r.color }])),
  };
}

export function channelName(d: GuildDetail | null, id: string | null | undefined): string {
  if (!id) return "—";
  const c = d?.channels.find((x) => x.id === id);
  return c ? `${channelIcon(c.type)} ${c.name}` : t.value.common.deletedChannel;
}

export function roleOf(d: GuildDetail | null, id: string) {
  return d?.roles.find((r) => r.id === id);
}
