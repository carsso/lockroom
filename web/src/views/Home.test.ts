import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, json, mockFetch, settle, testRouter } from "../../test/helpers";
import { session, type GuildSummary } from "../api";
import ConfirmButton from "../components/ConfirmButton.vue";
import GuildData from "../components/GuildData.vue";
import { toasts } from "../toast";
import Home from "./Home.vue";

const me = { user: { id: "1", username: "tester", avatar: null }, owner: false, csrf: "tok" };
const g = (over: Partial<GuildSummary>): GuildSummary => ({ id: "100", name: "Test server", icon: null, botPresent: true, buttons: 2, ...over });

const guilds = {
  mine: [
    g({ id: "100", icon: "abc", buttons: 2 }),
    g({ id: "200", name: "No bot here", botPresent: false, buttons: 0 }),
    g({ id: "300", name: "Old place", botPresent: false, buttons: 0, leftData: true, admin: true }),
  ],
  others: [g({ id: "400", name: "Someone else", buttons: 1 })],
};

async function render(routes: Record<string, unknown> = {}) {
  const fn = mockFetch({ "GET /api/guilds": guilds, ...routes });
  const router = testRouter();
  await router.push("/");
  const w = mount(Home, { global: { plugins: [router] } });
  await settle();
  return { w, fn, router };
}

const cards = (w: Awaited<ReturnType<typeof render>>["w"]) => w.findAll(".grid")[0]!.findAll(".guild");

describe("Home", () => {
  beforeEach(() => {
    session.me = me;
  });

  it("greets the user and shows skeletons while loading", () => {
    mockFetch({ "GET /api/guilds": guilds });
    const w = mount(Home, { global: { plugins: [testRouter()] } });
    expect(w.find("h1").text()).toBe("Hello tester");
    expect(w.findAll(".skeleton")).toHaveLength(6);
  });

  it("links servers with the bot to their page", async () => {
    const { w, fn } = await render();
    expect(calls(fn)).toEqual([["GET", "/api/guilds"]]);
    const first = cards(w)[0]!;
    expect(first.attributes("href")).toBe("/guilds/100");
    expect(first.text()).toContain("Test server");
    expect(first.text()).toContain("2 buttons");
    expect(first.find("img").attributes("src")).toBe("https://cdn.discordapp.com/icons/100/abc.png?size=96");
  });

  it("offers to add the bot elsewhere in a new tab", async () => {
    const { w } = await render();
    const absent = cards(w)[1]!;
    expect(absent.classes()).toContain("absent");
    expect(absent.attributes()).toMatchObject({ href: "/auth/invite?guild_id=200", target: "_blank", rel: "noopener" });
    expect(absent.text()).toContain("Add Lockroom →");
    expect(absent.find(".fallback").text()).toBe("NBH");
  });

  it("reloads the list with refresh=1 when coming back from an invite", async () => {
    const { w, fn } = await render({ "GET /api/guilds?refresh=1": { ...guilds, mine: [g({ id: "200", name: "No bot here" })] } });
    const absent = cards(w)[1]!;
    absent.element.addEventListener("click", (e) => e.preventDefault());
    await absent.trigger("click");
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(calls(fn)).toEqual([
      ["GET", "/api/guilds"],
      ["GET", "/api/guilds?refresh=1"],
    ]);
    expect(cards(w)).toHaveLength(1);
    expect(cards(w)[0]!.attributes("href")).toBe("/guilds/200");
  });

  it("does not reload on focus after clicking a server that has the bot", async () => {
    const { w, fn } = await render();
    await cards(w)[0]!.trigger("click");
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("lists servers Lockroom left with their data controls", async () => {
    const { w } = await render();
    expect(w.text()).toContain("Servers Lockroom left");
    const left = w.findAll("section.left");
    expect(left).toHaveLength(1);
    expect(left[0]!.text()).toContain("Old place");
    expect(left[0]!.findComponent(GuildData).props()).toMatchObject({ guildId: "300", botPresent: false, canErase: true });
  });

  it("reloads the list after erasing a left server", async () => {
    const { w, fn } = await render({ "DELETE /api/guilds/300/data": {} });
    fn.mockClear();
    const erase = w.find("section.left").findComponent(ConfirmButton);
    await erase.trigger("click");
    await erase.trigger("click");
    await settle();
    expect(calls(fn)).toEqual([
      ["DELETE", "/api/guilds/300/data"],
      ["GET", "/api/guilds"],
    ]);
  });

  it("hides erase on left servers the user doesn't administer", async () => {
    const { w } = await render({ "GET /api/guilds": { mine: [g({ id: "300", botPresent: false, leftData: true })], others: [] } });
    expect(w.find("section.left").findComponent(ConfirmButton).exists()).toBe(false);
  });

  it("shows other servers to the bot owner", async () => {
    const { w } = await render();
    expect(w.text()).toContain("Other servers with Lockroom");
    const other = w.findAll(".grid")[1]!.find(".guild");
    expect(other.attributes("href")).toBe("/guilds/400");
    expect(other.text()).toContain("1 button");
  });

  it("says when there is nothing to manage", async () => {
    const { w } = await render({ "GET /api/guilds": { mine: [], others: [] } });
    expect(w.find(".notice").text()).toBe("No server to manage yet.");
    expect(w.text()).not.toContain("Other servers");
    expect(w.text()).not.toContain("Servers Lockroom left");
  });

  it("toasts a load error and keeps the skeletons", async () => {
    const { w } = await render({ "GET /api/guilds": json({ error: "Discord is down" }, 502) });
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Discord is down" });
    expect(w.findAll(".skeleton")).toHaveLength(6);
  });

  it("navigates to a server on click", async () => {
    const { w, router } = await render();
    await cards(w)[0]!.trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/guilds/100");
  });
});
