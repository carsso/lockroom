import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { calls, guildDetail, mockFetch, settle } from "../../test/helpers";
import StatsCard from "./StatsCard.vue";

const body = { stats: { assigned_7d: 0, assigned_30d: 7, assigned_all: 0, removed_30d: 0, fails_24h: 0, fails_7d: 0, lockouts_7d: 0, last_assigned: null }, daily: [], buttons: [] };
const props = { path: "/guilds/100/stats", d: guildDetail(), kind: "guild" as const };

async function toggle(w: ReturnType<typeof mount>, open: boolean) {
  const details = w.find("details").element as HTMLDetailsElement;
  details.open = open;
  await w.find("details").trigger("toggle");
  await settle();
}

describe("StatsCard", () => {
  it("stays collapsed and loads nothing until opened", async () => {
    const fn = mockFetch({ "GET /api/guilds/100/stats": body });
    const w = mount(StatsCard, { props });
    await settle();
    expect(w.find("h2").text()).toBe("Stats");
    expect(fn).not.toHaveBeenCalled();
    await toggle(w, true);
    expect(calls(fn)).toEqual([["GET", "/api/guilds/100/stats"]]);
    expect(w.findAll(".tile")[1]!.text()).toContain("7");
  });

  it("keeps the stats loaded when closed and reopened", async () => {
    const fn = mockFetch({ "GET /api/guilds/100/stats": body });
    const w = mount(StatsCard, { props });
    await toggle(w, true);
    await toggle(w, false);
    await toggle(w, true);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("reload() refetches once opened and is a no-op before", async () => {
    const fn = mockFetch({ "GET /api/guilds/100/stats": body });
    const w = mount(StatsCard, { props });
    const vm = w.vm as unknown as { reload: () => Promise<void> | undefined };
    await vm.reload();
    expect(fn).not.toHaveBeenCalled();
    await toggle(w, true);
    await vm.reload();
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
