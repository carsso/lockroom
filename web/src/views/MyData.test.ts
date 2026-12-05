import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, deferred, json, mockFetch, settle, testRouter } from "../../test/helpers";
import { session } from "../api";
import ConfirmButton from "../components/ConfirmButton.vue";
import { downloadJson } from "../download";
import { setLang } from "../i18n";
import { toasts } from "../toast";
import MyData from "./MyData.vue";

vi.mock("../download", () => ({ downloadJson: vi.fn() }));

const NOW = new Date("2026-06-15T12:00:00Z");
const me = { user: { id: "1", username: "u", avatar: null }, owner: false, csrf: "tok" };

const data = {
  exported_at: NOW.toISOString(),
  user: { id: "80351110224678912", username: "tester", avatar: "abc" },
  sessions: [{ expires_at: "2026-06-20T12:00:00Z", guilds_fetched_at: NOW.toISOString(), guilds: [{}, {}, {}] }],
  events: [
    { kind: "fail", created_at: new Date(NOW.getTime() - 5 * 60_000).toISOString(), guild: "Server A", button: "Team" },
    { kind: "cooldown", created_at: new Date(NOW.getTime() - 3600_000).toISOString(), guild: "Server B", button: "Beta" },
  ],
};

async function render(routes: Record<string, unknown> = {}) {
  const fn = mockFetch({ "GET /api/me/data": data, ...routes });
  const router = testRouter();
  await router.push("/me");
  const w = mount(MyData, { global: { plugins: [router] } });
  await settle();
  return { w, fn, router };
}

async function confirmErase(w: Awaited<ReturnType<typeof render>>["w"]) {
  const btn = w.findComponent(ConfirmButton);
  await btn.trigger("click");
  await btn.trigger("click");
  await settle();
}

describe("MyData", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.mocked(downloadJson).mockClear();
    session.me = me;
  });
  afterEach(() => vi.useRealTimers());

  it("shows a skeleton, then the profile", async () => {
    const fn = mockFetch({ "GET /api/me/data": data });
    const router = testRouter();
    const w = mount(MyData, { global: { plugins: [router] } });
    expect(w.find(".skeleton").exists()).toBe(true);
    await settle();
    expect(calls(fn)).toEqual([["GET", "/api/me/data"]]);
    const profile = w.find(".profile");
    expect(profile.text()).toContain("tester");
    expect(profile.text()).toContain("80351110224678912");
    expect(profile.text()).toContain("3 servers in your list");
    expect(profile.find("img").attributes("src")).toBe("https://cdn.discordapp.com/avatars/80351110224678912/abc.png?size=64");
  });

  it("copes with no session row", async () => {
    const { w } = await render({ "GET /api/me/data": { ...data, sessions: [] } });
    expect(w.find(".profile").text()).toContain("0 servers in your list");
  });

  it("lists recent incorrect codes and lockouts", async () => {
    const { w } = await render();
    const items = w.findAll("ol.list li").map((li) => li.text());
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("incorrect code");
    expect(items[0]).toContain("Server A · Team");
    expect(items[0]).toContain("5 minutes ago");
    expect(items[1]).toContain("locked out");
    expect(items[1]).toContain("1 hour ago");
    expect(w.find("time").attributes("datetime")).toBe(data.events[0]!.created_at);
  });

  it("says nothing was kept when there are no events", async () => {
    const { w } = await render({ "GET /api/me/data": { ...data, events: [] } });
    expect(w.find("ol.list").exists()).toBe(false);
    expect(w.text()).toContain("Nothing.");
  });

  it("downloads the data as JSON", async () => {
    const { w } = await render();
    await w.findAll("button").find((b) => b.text() === "Download")!.trigger("click");
    expect(downloadJson).toHaveBeenCalledWith("lockroom-data-80351110224678912.json", data);
  });

  it("erases with DELETE /api/me/data after confirmation, then goes to login", async () => {
    const { w, fn, router } = await render({ "DELETE /api/me/data": {} });
    await confirmErase(w);
    expect(calls(fn)).toContainEqual(["DELETE", "/api/me/data"]);
    const del = fn.mock.calls.find(([, init]) => init?.method === "DELETE")!;
    expect((del[1]!.headers as Record<string, string>)["X-CSRF-Token"]).toBe("tok");
    expect(session.me).toBeNull();
    expect(router.currentRoute.value.path).toBe("/login");
    expect(toasts[0]).toMatchObject({ kind: "success", text: "Your data was erased." });
  });

  it("shows the busy state while erasing", async () => {
    const reply = deferred<Response>();
    const { w } = await render({ "DELETE /api/me/data": () => reply.promise });
    const btn = w.findComponent(ConfirmButton);
    await btn.trigger("click");
    await btn.trigger("click");
    expect(btn.attributes("disabled")).toBeDefined();
    reply.resolve(json({}));
    await settle();
  });

  it("stays put and re-enables the button when erasing fails", async () => {
    const { w, router } = await render({ "DELETE /api/me/data": json({ error: "Try later" }, 500) });
    await confirmErase(w);
    expect(router.currentRoute.value.path).toBe("/me");
    expect(session.me).toEqual(me);
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Try later" });
    expect(w.findComponent(ConfirmButton).attributes("disabled")).toBeUndefined();
  });

  it("toasts a load error", async () => {
    const { w } = await render({ "GET /api/me/data": json({ error: "Down" }, 503) });
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Down" });
    expect(w.find(".skeleton").exists()).toBe(true);
  });

  it("links to the legal page and speaks French", async () => {
    setLang("fr");
    const { w } = await render();
    expect(w.find("h1").text()).toBe("Mes données");
    expect(w.find('a[href="/legal"]').exists()).toBe(true);
  });
});
