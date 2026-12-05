import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import { calls, deferred, guildDetail, json, mockFetch, settle } from "../../test/helpers";
import type { GuildDetail } from "../api";
import { toasts } from "../toast";
import ListRefresh from "./ListRefresh.vue";

const freshChannels = [{ id: "c9", name: "new", type: 0, parentId: null, position: 0, canLock: true, canPost: true, canWebhook: true }];
const freshRoles = [{ id: "r9", name: "New role", color: 0, position: 1, assignable: true }];

describe("ListRefresh", () => {
  it("reloads with refresh=1 and replaces channels, roles and bot in place", async () => {
    const d = reactive(guildDetail({ panels: [{ id: "p1" } as GuildDetail["panels"][number]] }));
    const before = d;
    const fresh = guildDetail({ channels: freshChannels, roles: freshRoles, panels: [] });
    fresh.bot = { ...fresh.bot, manageRoles: false, missing: ["ManageRoles"] };
    const fn = mockFetch({ "GET /api/guilds/100?refresh=1": fresh });
    const w = mount(ListRefresh, { props: { d } });
    await w.trigger("click");
    await settle();
    expect(calls(fn)).toEqual([["GET", "/api/guilds/100?refresh=1"]]);
    expect(d).toBe(before);
    expect(d.channels).toEqual(freshChannels);
    expect(d.roles).toEqual(freshRoles);
    expect(d.bot.missing).toEqual(["ManageRoles"]);
    // Other fields, like panels being edited, are left alone.
    expect(d.panels).toHaveLength(1);
    expect(toasts.map((t) => [t.kind, t.text])).toEqual([["success", "Channels and roles reloaded."]]);
  });

  it("is disabled and spinning while busy, and ignores extra clicks", async () => {
    const reply = deferred<Response>();
    const fn = mockFetch({ "GET /api/guilds/100?refresh=1": () => reply.promise });
    const w = mount(ListRefresh, { props: { d: reactive(guildDetail()) } });
    await w.trigger("click");
    expect(w.attributes("disabled")).toBeDefined();
    expect(w.classes()).toContain("spinning");
    await w.trigger("click");
    expect(fn).toHaveBeenCalledTimes(1);
    reply.resolve(json(guildDetail()));
    await settle();
    expect(w.attributes("disabled")).toBeUndefined();
    expect(w.classes()).not.toContain("spinning");
  });

  it("shows the error and keeps the lists on failure", async () => {
    const d = reactive(guildDetail({ channels: freshChannels }));
    mockFetch({ "GET /api/guilds/100?refresh=1": json({ error: "Discord is down" }, 502) });
    const w = mount(ListRefresh, { props: { d } });
    await w.trigger("click");
    await settle();
    expect(d.channels).toEqual(freshChannels);
    expect(toasts.map((t) => [t.kind, t.text])).toEqual([["error", "Discord is down"]]);
    expect(w.attributes("disabled")).toBeUndefined();
  });

  it("has an accessible label", () => {
    const w = mount(ListRefresh, { props: { d: guildDetail() } });
    expect(w.attributes("aria-label")).toBe("Reload channels and roles from Discord");
    expect(w.attributes("type")).toBe("button");
  });
});
