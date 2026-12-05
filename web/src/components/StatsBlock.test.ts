import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, deferred, guildDetail, json, mockFetch, settle } from "../../test/helpers";
import type { GuildDetail } from "../api";
import { toasts } from "../toast";
import StatsBlock from "./StatsBlock.vue";

const NOW = new Date("2026-06-15T12:00:00Z");

const stats = {
  assigned_7d: 4,
  assigned_30d: 12,
  assigned_all: 40,
  removed_30d: 1,
  fails_24h: 2,
  fails_7d: 6,
  lockouts_7d: 3,
  last_assigned: new Date(NOW.getTime() - 2 * 3600_000).toISOString(),
};
const daily = [
  { day: "2026-06-13", assigned: 2, fails: 0 },
  { day: "2026-06-14", assigned: 0, fails: 4 },
  { day: "2026-06-15", assigned: 4, fails: 1 },
];
const buttons = [
  { id: "b1", panel_id: "p1", label: "Team", enabled: true, assigned_30d: 2, fails_7d: 1 },
  { id: "b2", panel_id: "p2", label: "Beta", enabled: false, assigned_30d: 9, fails_7d: 0 },
];

const d = guildDetail({
  panels: [
    { id: "p1", title: "Staff panel" },
    { id: "p2", title: "Testers" },
  ] as GuildDetail["panels"],
  roles: [{ id: "r1", name: "Member", color: 0xff0000, position: 1, assignable: true }],
});

function setup(kind: "guild" | "panel" | "button", body: object, path = "/guilds/100/stats") {
  const fn = mockFetch({ [`GET /api${path}`]: body });
  const w = mount(StatsBlock, { props: { path, d, kind } });
  return { fn, w };
}

const rowLabels = (w: ReturnType<typeof mount>) => w.findAll("tbody tr").map((r) => r.find("td").text());

describe("StatsBlock", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("shows a skeleton until the stats arrive, then the tiles", async () => {
    const { fn, w } = setup("guild", { stats, daily, buttons });
    expect(w.find(".skeleton").exists()).toBe(true);
    await settle();
    expect(calls(fn)).toEqual([["GET", "/api/guilds/100/stats"]]);
    expect(w.find(".skeleton").exists()).toBe(false);
    const tiles = w.findAll(".tile").map((t) => t.text());
    expect(tiles[0]).toContain("2 hours ago");
    expect(tiles[1]).toContain("12");
    expect(tiles[1]).toContain("4 in 7 days · 40 in total");
    expect(tiles[2]).toContain("2 in 24 h");
    expect(tiles[3]).toContain("1 role removed in 30 days");
  });

  it("says never when no role was ever assigned", async () => {
    const { w } = setup("guild", { stats: { ...stats, last_assigned: null }, daily, buttons: [] });
    await settle();
    expect(w.find(".tile").text()).toContain("never");
  });

  it("draws one bar per day scaled to the peak, with totals", async () => {
    const { w } = setup("guild", { stats, daily, buttons });
    await settle();
    const [assigned, fails] = w.findAll(".chart-box");
    expect(assigned!.find("figcaption").text()).toContain("6 in 30 days");
    expect(fails!.find("figcaption").text()).toContain("5 in 30 days");
    const heights = assigned!.findAll(".bar").map((b) => (b.element as HTMLElement).style.height);
    expect(heights).toEqual(["50%", "", "100%"]);
    expect(assigned!.findAll(".bar")[1]!.classes()).toContain("zero");
  });

  it("shows a tooltip on hover", async () => {
    const { w } = setup("guild", { stats, daily, buttons });
    await settle();
    const chart = w.findAll(".chart")[1]!;
    await chart.findAll(".col")[1]!.trigger("pointerenter");
    expect(chart.find(".tip").text()).toContain("4");
    await chart.trigger("pointerleave");
    expect(w.find(".tip").exists()).toBe(false);
  });

  it("copes with an empty history", async () => {
    const { w } = setup("guild", { stats, daily: [], buttons: [] });
    await settle();
    expect(w.findAll(".bar")).toHaveLength(0);
    expect(w.find("table").exists()).toBe(false);
  });

  it("on a server, sorts buttons by roles assigned and names their panel", async () => {
    const { w } = setup("guild", { stats, daily, buttons });
    await settle();
    expect(rowLabels(w)).toEqual(["Beta · disabled · Testers", "Team · Staff panel"]);
  });

  it("on a panel, keeps the button order and leaves out the panel name", async () => {
    const { w } = setup("panel", { stats, daily, buttons });
    await settle();
    expect(rowLabels(w)).toEqual(["Team", "Beta · disabled"]);
  });

  it("on a button, lists codes with their role and a default name", async () => {
    const codes = [
      { id: "k1", name: "Spring", role_id: "r1", assigned_30d: 3, last_assigned: null },
      { id: "k2", name: null, role_id: "gone", assigned_30d: 0, last_assigned: null },
    ];
    const { w } = setup("button", { stats, daily, codes, buttons });
    await settle();
    const rows = w.findAll("tbody tr").map((r) => r.findAll("td").map((c) => c.text()));
    expect(rows).toEqual([
      ["Spring", "Member", "3", "never"],
      ["Code 2", "deleted role", "0", "never"],
    ]);
  });

  it("reloads when the path changes and through reload()", async () => {
    const fn = mockFetch({ "GET /api/a": { stats, daily, buttons }, "GET /api/b": { stats: { ...stats, assigned_30d: 99 }, daily, buttons } });
    const w = mount(StatsBlock, { props: { path: "/a", d, kind: "guild" } });
    await settle();
    await w.setProps({ path: "/b" });
    await settle();
    expect(w.findAll(".tile")[1]!.text()).toContain("99");
    await (w.vm as unknown as { reload: () => Promise<void> }).reload();
    expect(calls(fn)).toEqual([
      ["GET", "/api/a"],
      ["GET", "/api/b"],
      ["GET", "/api/b"],
    ]);
  });

  it("ignores a slower answer for a previous path", async () => {
    const slow = deferred<Response>();
    mockFetch({ "GET /api/a": () => slow.promise, "GET /api/b": { stats: { ...stats, assigned_30d: 99 }, daily, buttons } });
    const w = mount(StatsBlock, { props: { path: "/a", d, kind: "guild" } });
    await w.setProps({ path: "/b" });
    await settle();
    slow.resolve(json({ stats: { ...stats, assigned_30d: 1 }, daily, buttons }));
    await settle();
    expect(w.findAll(".tile")[1]!.text()).toContain("99");
  });

  it("toasts a load error and keeps the skeleton", async () => {
    mockFetch({ "GET /api/x": json({ error: "Boom" }, 500) });
    const w = mount(StatsBlock, { props: { path: "/x", d, kind: "guild" } });
    await settle();
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Boom" });
    expect(w.find(".skeleton").exists()).toBe(true);
  });
});
