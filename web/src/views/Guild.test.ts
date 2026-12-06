import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodyOf, button, calls, channel, code, deferred, guildDetail, json, mockFetch, panel, role, settle, testRouter } from "../../test/helpers";
import type { GuildDetail } from "../api";
import ConfirmButton from "../components/ConfirmButton.vue";
import DiscordMessage from "../components/DiscordMessage.vue";
import ListRefresh from "../components/ListRefresh.vue";
import StatsCard from "../components/StatsCard.vue";
import { toasts } from "../toast";
import Guild from "./Guild.vue";

const NOW = new Date("2026-06-15T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

const detail = (over: Partial<GuildDetail> = {}) =>
  guildDetail({
    guild: { id: "100", name: "Test server", icon: "abc", lang: "fr" },
    channels: [channel({ id: "c1", name: "general" }), channel({ id: "c2", name: "logs" }), channel({ id: "c3", name: "voice", canPost: false })],
    roles: [role({ id: "r1", name: "Member", color: 0xff0000 }), role({ id: "r2", name: "Staff" })],
    panels: [panel({ id: "p1", title: "Private areas", channel_id: "c1" }), panel({ id: "p2", title: "Drafts", message_id: null, channel_id: "c2" })],
    buttons: [
      button({
        id: "b2",
        position: 1,
        label: "Beta",
        emoji: "<:beta:1>",
        enabled: false,
        imported_from: "easy-roles",
        fails_24h: 3,
        codes: [code({ id: "k2", role_id: "r2", code_readable: false, last_unlock: hoursAgo(5) }), code({ id: "k3", role_id: "r2", last_unlock: hoursAgo(2) })],
      }),
      button({ id: "b1", position: 0, label: "Team", emoji: "🔑", fails_24h: 1, codes: [code({ id: "k1", role_id: "r1" }), code({ id: "k4", role_id: "gone", locked: true })] }),
    ],
    ...over,
  });

async function render(d: GuildDetail = detail(), routes: Record<string, unknown> = {}) {
  const fn = mockFetch({ "GET /api/guilds/100": d, ...routes });
  const router = testRouter();
  await router.push("/guilds/100");
  const w = mount(Guild, { props: { gid: "100" }, global: { plugins: [router] }, attachTo: document.body });
  await settle();
  return { w, fn, router };
}

type W = Awaited<ReturnType<typeof render>>["w"];
const panelCards = (w: W) => w.findAll("section.panel");
const saveBtn = (w: W) => w.find(".settings-actions button");
const pickLog = async (w: W, label: string) => {
  await w.find("#log-channel").trigger("click");
  await w.findAll(".ss-opt").find((o) => o.find(".ss-text").text() === label)!.trigger("click");
};

describe("Guild", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("shows skeletons, then the server header with totals", async () => {
    mockFetch({ "GET /api/guilds/100": detail() });
    const w = mount(Guild, { props: { gid: "100" }, global: { plugins: [testRouter()] } });
    expect(w.findAll(".skeleton")).toHaveLength(2);
    await settle();
    expect(w.find("h1").text()).toBe("Test server");
    expect(w.find(".head img").attributes("src")).toBe("https://cdn.discordapp.com/icons/100/abc.png?size=128");
    expect(w.find(".head p").text()).toBe("2 panels · 2 buttons · 4 incorrect codes in 24 h");
    expect(w.find(".head a").attributes("href")).toBe("/guilds/100/panels/new");
    expect(w.find("a.back").attributes("href")).toBe("/");
  });

  it("uses initials without icon and leaves out fails when there are none", async () => {
    const { w } = await render(detail({ guild: { id: "100", name: "quiet place", icon: null, lang: "en" }, buttons: [button({ fails_24h: 0 })] }));
    expect(w.find(".head .fallback").text()).toBe("QP");
    expect(w.find(".head p").text()).toBe("2 panels · 1 button");
  });

  it("warns when the bot can't manage roles", async () => {
    const d = detail();
    d.bot.manageRoles = false;
    const { w } = await render(d);
    expect(w.find(".notice-danger").text()).toContain("missing the “Manage Roles” permission");
    expect((await render()).w.find(".notice-danger").exists()).toBe(false);
  });

  it("invites to create a first panel when there is none", async () => {
    const { w } = await render(detail({ panels: [], buttons: [] }));
    const empty = w.find("section.empty");
    expect(empty.text()).toContain("No panel yet");
    expect(empty.text()).not.toContain("protect");
    expect(empty.find("a").attributes("href")).toBe("/guilds/100/panels/new");
    expect(w.findComponent(StatsCard).exists()).toBe(false);
  });

  it("shows server stats once there are buttons", async () => {
    const { w } = await render();
    expect(w.findComponent(StatsCard).props()).toMatchObject({ path: "/guilds/100/stats", kind: "guild" });
  });

  it("previews each panel as posted, in the server language", async () => {
    const d = detail();
    d.bot = { ...d.bot, nick: "Gatekeeper", avatarUrl: "https://cdn.example.test/bot.png" };
    d.panels[1]!.bot_name = "Custom";
    const { w } = await render(d);
    const [first, second] = w.findAllComponents(DiscordMessage);
    expect(first!.props()).toMatchObject({ title: "Private areas", lang: "fr", author: "Gatekeeper", avatarUrl: "https://cdn.example.test/bot.png" });
    expect(first!.props("buttons").map((b: { label: string }) => b.label)).toEqual(["Team", "Beta"]);
    expect(second!.props("author")).toBe("Custom");
  });

  it("falls back to the bot username as author", async () => {
    const { w } = await render();
    expect(w.findComponent(DiscordMessage).props("author")).toBe("Lockroom");
  });

  it("says where each panel is posted and flags drafts", async () => {
    const { w } = await render();
    const [posted, draft] = panelCards(w);
    expect(posted!.find(".panel-head p").text()).toBe("Posted in # general");
    expect(posted!.find(".pill-accent").exists()).toBe(false);
    expect(draft!.find(".panel-head p").text()).toContain("# logs");
    expect(draft!.find(".pill-accent").text()).toBe("draft");
    expect(posted!.findAll("a").find((a) => a.text() === "Edit")!.attributes("href")).toBe("/guilds/100/panels/p1");
  });

  it("lists buttons in order with their codes, roles, pills and activity", async () => {
    const { w } = await render();
    const rows = panelCards(w)[0]!.findAll("li");
    expect(rows).toHaveLength(2);
    const [team, beta] = rows;
    expect(team!.find("a").attributes("href")).toBe("/guilds/100/panels/p1?button=b1");
    expect(team!.find(".button-emoji").text()).toBe("🔑");
    expect(team!.find(".button-meta").text()).toBe("2 codesMemberdeleted role");
    expect(team!.find(".button-stats").text()).toBe("never");
    expect(team!.find(".pill-danger").text()).toBe("1 ✕");

    expect(beta!.find(".button-emoji img").attributes("src")).toBe("https://cdn.discordapp.com/emojis/1.webp?size=48");
    expect(beta!.find("strong").text()).toBe("Beta disabledimportedcode to re-enter");
    // Two codes on one role: one chip, and the most recent unlock.
    expect(beta!.findAll(".chip")).toHaveLength(1);
    expect(beta!.find(".button-stats").text()).toBe("2 hours ago");
    expect(beta!.find('[title="Incorrect codes in 24 h"]').text()).toBe("3 ✕");
  });

  it("links to add a button until the panel holds 20", async () => {
    const { w } = await render();
    expect(panelCards(w)[0]!.find("a.add-button").attributes("href")).toBe("/guilds/100/panels/p1?add=1");
    const full = detail({ panels: [panel()], buttons: Array.from({ length: 20 }, (_, i) => button({ id: `b${i}`, position: i })) });
    expect((await render(full)).w.find("a.add-button").exists()).toBe(false);
  });

  it("offers republish only for posted panels or panels with buttons", async () => {
    const { w } = await render();
    const republish = (i: number) => panelCards(w)[i]!.findAll("button").find((b) => b.text() === "↻ Republish");
    expect(republish(0)).toBeDefined();
    expect(republish(1)).toBeUndefined();
  });

  it("republishes with POST, toasts and reloads", async () => {
    const { w, fn } = await render(detail(), { "POST /api/panels/p1/republish": {} });
    await panelCards(w)[0]!.find("button").trigger("click");
    await settle();
    expect(calls(fn)).toEqual([
      ["GET", "/api/guilds/100"],
      ["POST", "/api/panels/p1/republish"],
      ["GET", "/api/guilds/100"],
    ]);
    expect(bodyOf(fn, "POST", "/api/panels/p1/republish")).toEqual({});
    expect(toasts.map((t) => [t.kind, t.text])).toEqual([["success", "Panel updated on Discord."]]);
  });

  it("toasts a republish error with its fix link", async () => {
    const { w, fn } = await render(detail(), {
      "POST /api/panels/p1/republish": json({ error: "Missing access", fix: { url: "https://discord.example.test/fix", label: "Fix" } }, 403),
    });
    await panelCards(w)[0]!.find("button").trigger("click");
    await settle();
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Missing access", link: { url: "https://discord.example.test/fix", label: "Fix" } });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("asks for missing permissions and reloads with refresh=1 after the invite", async () => {
    const d = detail();
    d.bot = { ...d.bot, missing: ["ManageRoles", "ManageWebhooks"], inviteUrl: "/auth/invite?guild_id=100" };
    const fresh = detail();
    const { w, fn } = await render(d, { "GET /api/guilds/100?refresh=1": fresh });
    const missing = w.find("section.missing");
    expect(missing.text()).toContain("ManageRoles, ManageWebhooks");
    const a = missing.find("a");
    expect(a.attributes()).toMatchObject({ href: "/auth/invite?guild_id=100", target: "_blank" });
    a.element.addEventListener("click", (e) => e.preventDefault());
    await a.trigger("click");
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(calls(fn)).toContainEqual(["GET", "/api/guilds/100?refresh=1"]);
    expect(w.find("section.missing").exists()).toBe(false);
  });

  describe("settings", () => {
    const settingsDetail = () => {
      const d = detail({ settings: { log_channel_id: "c1", language: null } });
      d.bot.nick = "Gatekeeper";
      return d;
    };

    it("starts from the saved values with save disabled", async () => {
      const { w } = await render(settingsDetail());
      expect(w.find("#log-channel").text()).toContain("general");
      expect((w.find("#guild-lang").element as HTMLSelectElement).value).toBe("");
      expect((w.find("#guild-bot-name").element as HTMLInputElement).value).toBe("Gatekeeper");
      expect(w.find("#guild-bot-name").attributes("placeholder")).toBe("Lockroom");
      expect(saveBtn(w).attributes("disabled")).toBeDefined();
    });

    it("offers only channels Lockroom can post in, plus Off", async () => {
      const { w } = await render(settingsDetail());
      await w.find("#log-channel").trigger("click");
      expect(w.findAll(".ss-opt .ss-text").map((o) => o.text())).toEqual(["Off", "general", "logs"]);
    });

    it("saves a new log channel and language with PATCH, leaving the name out", async () => {
      const { w, fn } = await render(settingsDetail(), { "PATCH /api/guilds/100/settings": {} });
      await pickLog(w, "logs");
      await w.find("#guild-lang").setValue("en");
      expect(saveBtn(w).attributes("disabled")).toBeUndefined();
      await saveBtn(w).trigger("click");
      await settle();
      const body = bodyOf(fn, "PATCH", "/api/guilds/100/settings");
      expect(body).toMatchObject({ logChannelId: "c2", language: "en" });
      expect(body).not.toHaveProperty("botName");
      expect(calls(fn).at(-1)).toEqual(["GET", "/api/guilds/100"]);
      expect(toasts.map((t) => t.text)).toEqual(["Settings saved."]);
    });

    it("turns the log off and the language back to auto with null", async () => {
      const d = settingsDetail();
      d.settings.language = "fr";
      const { w, fn } = await render(d, { "PATCH /api/guilds/100/settings": {} });
      await pickLog(w, "Off");
      await w.find("#guild-lang").setValue("");
      await saveBtn(w).trigger("click");
      await settle();
      expect(bodyOf(fn, "PATCH", "/api/guilds/100/settings")).toMatchObject({ logChannelId: null, language: null });
    });

    it("sends the trimmed bot name, or null to clear it", async () => {
      const { w, fn } = await render(settingsDetail(), { "PATCH /api/guilds/100/settings": {} });
      await w.find("#guild-bot-name").setValue("  Doorman ");
      await saveBtn(w).trigger("click");
      await settle();
      expect(bodyOf(fn, "PATCH", "/api/guilds/100/settings")).toMatchObject({ botName: "Doorman" });

      fn.mockClear();
      await w.find("#guild-bot-name").setValue("   ");
      await saveBtn(w).trigger("click");
      await settle();
      expect(bodyOf(fn, "PATCH", "/api/guilds/100/settings")).toMatchObject({ botName: null });
    });

    describe("bot avatar", () => {
      const fileInput = (w: W) => w.find<HTMLInputElement>('input[type="file"]');
      async function choose(w: W, file: File) {
        Object.defineProperty(fileInput(w).element, "files", { value: [file], configurable: true });
        await fileInput(w).trigger("change");
      }
      const png = (size = 16) => new File([new Uint8Array(size)], "a.png", { type: "image/png" });

      it("shows the current avatar and offers a reset only for a custom one", async () => {
        const d = settingsDetail();
        d.bot.avatarUrl = "https://cdn.example.test/bot.png";
        const { w } = await render(d);
        expect(w.find("img.avatar").attributes("src")).toBe("https://cdn.example.test/bot.png");
        expect(fileInput(w).attributes("accept")).toBe("image/png,image/jpeg,image/gif,image/webp");
        expect(w.text()).not.toContain("Use the default avatar");
        d.bot.customAvatar = true;
        const custom = await render(d);
        expect(custom.w.text()).toContain("Use the default avatar");
      });

      it("previews a chosen image and sends it as a data URL with the settings", async () => {
        const { w, fn } = await render(settingsDetail(), { "PATCH /api/guilds/100/settings": {} });
        await choose(w, png());
        await vi.waitFor(() => expect(w.find("img.avatar").attributes("src")).toMatch(/^data:image\/png;base64,/));
        expect(saveBtn(w).attributes("disabled")).toBeUndefined();
        await saveBtn(w).trigger("click");
        await settle();
        const body = bodyOf(fn, "PATCH", "/api/guilds/100/settings") as { botAvatar: string };
        expect(body.botAvatar).toMatch(/^data:image\/png;base64,/);
        expect(body).not.toHaveProperty("botName");
      });

      it("resets to the default avatar with null", async () => {
        const d = settingsDetail();
        d.bot.customAvatar = true;
        const { w, fn } = await render(d, { "PATCH /api/guilds/100/settings": {} });
        await w.findAll("button").find((b) => b.text() === "Use the default avatar")!.trigger("click");
        expect(w.find("img.avatar").exists()).toBe(false);
        await saveBtn(w).trigger("click");
        await settle();
        expect(bodyOf(fn, "PATCH", "/api/guilds/100/settings")).toMatchObject({ botAvatar: null });
      });

      it("refuses other file types and files over 4 MB before any upload", async () => {
        const { w } = await render(settingsDetail());
        await choose(w, new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }));
        await choose(w, png(4 * 1024 * 1024 + 1));
        expect(toasts.map((t) => t.text)).toEqual(["Choose a PNG, JPEG, GIF or WebP image.", "This image is too large (4 MB max)."]);
        expect(saveBtn(w).attributes("disabled")).toBeDefined();
      });
    });

    it("ignores whitespace-only name edits", async () => {
      const { w } = await render(settingsDetail());
      await w.find("#guild-bot-name").setValue(" Gatekeeper ");
      expect(saveBtn(w).attributes("disabled")).toBeDefined();
    });

    it("disables save while saving and re-enables it on error", async () => {
      const reply = deferred<Response>();
      const { w, fn } = await render(settingsDetail(), { "PATCH /api/guilds/100/settings": () => reply.promise });
      await w.find("#guild-lang").setValue("en");
      await saveBtn(w).trigger("click");
      expect(saveBtn(w).attributes("disabled")).toBeDefined();
      reply.resolve(json({ error: "Name rejected" }, 400));
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Name rejected" });
      expect(saveBtn(w).attributes("disabled")).toBeUndefined();
      expect(calls(fn).filter(([m]) => m === "GET")).toHaveLength(1);
    });

    it("has a refresh button next to the log channel select", async () => {
      const { w, fn } = await render(settingsDetail(), {
        "GET /api/guilds/100?refresh=1": detail({ channels: [channel({ id: "c9", name: "new-logs" })] }),
      });
      const refresh = w.find(".settings .with-refresh").findComponent(ListRefresh);
      await refresh.trigger("click");
      await settle();
      expect(calls(fn)).toContainEqual(["GET", "/api/guilds/100?refresh=1"]);
      await w.find("#log-channel").trigger("click");
      expect(w.findAll(".ss-opt .ss-text").map((o) => o.text())).toEqual(["Off", "new-logs"]);
    });
  });

  it("goes back home once the server's data is erased", async () => {
    const { w, fn, router } = await render(detail(), { "DELETE /api/guilds/100/data": {} });
    const erase = w.findComponent(ConfirmButton);
    await erase.trigger("click");
    await erase.trigger("click");
    await settle();
    expect(calls(fn)).toContainEqual(["DELETE", "/api/guilds/100/data"]);
    expect(router.currentRoute.value.path).toBe("/");
  });

  it("toasts a load error and keeps the skeletons", async () => {
    const { w } = await render(json({ error: "Not your server" }, 403) as unknown as GuildDetail);
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Not your server" });
    expect(w.findAll(".skeleton")).toHaveLength(2);
  });
});
