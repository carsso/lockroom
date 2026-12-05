import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, json, mockFetch, settle, testRouter } from "../../test/helpers";
import { toasts } from "../toast";
import Admin from "./Admin.vue";

const NOW = new Date("2026-06-15T12:00:00Z");

const overview = {
  totals: { guilds: 3, buttons: 8, panels: 2, unlocks: 120, unlocks_24h: 5, fails_24h: 4 },
  daily: [
    { day: "2026-06-13", unlocks: 2, fails: 2 },
    { day: "2026-06-14", unlocks: 0, fails: 0 },
    { day: "2026-06-15", unlocks: 1, fails: 0 },
  ],
  guilds: [
    { id: "100", name: "Test server", icon: "abc", buttons: 5, unlocks: 100, last_activity: new Date(NOW.getTime() - 3 * 3600_000).toISOString() },
    { id: "200", name: "quiet place", icon: null, buttons: 3, unlocks: 20, last_activity: null },
  ],
};

async function render(reply: unknown = overview) {
  const fn = mockFetch({ "GET /api/admin/overview": reply });
  const router = testRouter();
  const w = mount(Admin, { global: { plugins: [router] } });
  return { w, fn, router };
}

describe("Admin", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("shows a skeleton, then the totals", async () => {
    const { w, fn } = await render();
    expect(w.find(".skeleton").exists()).toBe(true);
    await settle();
    expect(calls(fn)).toEqual([["GET", "/api/admin/overview"]]);
    const tiles = w.findAll(".tile").map((t) => t.text());
    expect(tiles).toEqual(["Servers3", "Buttons82 panels", "Roles assigned120+5 in 24 h", "Incorrect codes, 24 h4"]);
  });

  it("draws stacked bars scaled to the busiest day", async () => {
    const { w } = await render();
    await settle();
    const bars = w.findAll(".bar");
    expect(bars).toHaveLength(3);
    const heights = bars.map((b) => [b.find(".unlock"), b.find(".fail")].map((s) => (s.element as HTMLElement).style.height));
    expect(heights).toEqual([
      ["50%", "50%"],
      ["0%", "0%"],
      ["25%", "0%"],
    ]);
    expect(bars[0]!.attributes("title")).toMatch(/^Jun 13: 2 assigned, 2 incorrect$/);
    expect(w.find(".axis").text()).toContain("today");
  });

  it("lists servers with links, icons or initials, and last activity", async () => {
    const { w } = await render();
    await settle();
    const rows = w.findAll("tbody tr");
    expect(rows.map((r) => r.findAll("td").map((c) => c.text()))).toEqual([
      ["Test server", "5", "100", "3 hours ago"],
      ["QP quiet place", "3", "20", "never"],
    ]);
    expect(rows[0]!.find("a").attributes("href")).toBe("/guilds/100");
    expect(rows[0]!.find("img").attributes("src")).toBe("https://cdn.discordapp.com/icons/100/abc.png?size=64");
    expect(rows[1]!.find(".fallback").text()).toBe("QP");
  });

  it("toasts a load error and keeps the skeleton", async () => {
    const { w } = await render(json({ error: "Owner only" }, 403));
    await settle();
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Owner only" });
    expect(w.find(".skeleton").exists()).toBe(true);
  });
});
