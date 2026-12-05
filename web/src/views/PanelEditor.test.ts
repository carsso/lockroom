import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { bodiesOf, bodyOf, button, calls, channel, code, deferred, guildDetail, json, mockFetch, panel, role, settle, testRouter } from "../../test/helpers";
import type { Button, GuildDetail } from "../api";
import App from "../App.vue";
import ButtonForm from "../components/ButtonForm.vue";
import ConfirmButton from "../components/ConfirmButton.vue";
import DiscordMessage from "../components/DiscordMessage.vue";
import DiscordModal from "../components/DiscordModal.vue";
import ListRefresh from "../components/ListRefresh.vue";
import StatsCard from "../components/StatsCard.vue";
import { toasts } from "../toast";
import PanelEditor from "./PanelEditor.vue";

const buttons = [
  button({ id: "b1", position: 0, label: "Team", emoji: "🔑", codes: [code({ id: "k1", role_id: "r1" })] }),
  button({ id: "b2", position: 1, label: "Beta", enabled: false, codes: [code({ id: "k2", role_id: "r1" }), code({ id: "k3", role_id: "r2", locked: true, code_readable: false })] }),
];

const detail = (over: Partial<GuildDetail> = {}) => {
  const d = guildDetail({
    guild: { id: "100", name: "Test server", icon: null, lang: "fr" },
    channels: [
      channel({ id: "c0", name: "voice", canPost: false }),
      channel({ id: "c1", name: "general", position: 1 }),
      channel({ id: "c2", name: "nohook", position: 2, canWebhook: false }),
    ],
    roles: [role({ id: "r1", name: "Member" }), role({ id: "r2", name: "Admin", assignable: false })],
    panels: [panel({ id: "p1", title: "Private areas", description: "Type it.", channel_id: "c1", color: 0x5865f2 }), panel({ id: "p2", title: "Other" })],
    buttons: [buttons[1]!, buttons[0]!, button({ id: "x1", panel_id: "p2", label: "Elsewhere" })],
    ...over,
  });
  d.bot = { ...d.bot, nick: "Gatekeeper", avatarUrl: "https://cdn.example.test/bot.png", inviteUrl: "/auth/invite?guild_id=100" };
  return d;
};

const buttonData = (b: Button) => ({ button: b, codes: b.codes.map((c) => ({ ...c, code: c.locked ? null : "SOME-CODE" })), events: [] });

async function render(path = "/guilds/100/panels/p1", routes: Record<string, unknown> = {}, d: GuildDetail = detail()) {
  const fn = mockFetch({
    "GET /api/guilds/100": d,
    "GET /api/buttons/b1": buttonData(buttons[0]!),
    "GET /api/buttons/b2": buttonData(buttons[1]!),
    ...routes,
  });
  const router = testRouter();
  await router.push(path);
  const panelId = router.currentRoute.value.path.split("/").pop();
  const w = mount(PanelEditor, {
    props: { gid: "100", panelId: panelId === "new" ? undefined : panelId },
    global: { plugins: [router] },
    attachTo: document.body,
  });
  await settle();
  return { w, fn, router };
}

type W = Awaited<ReturnType<typeof render>>["w"];
const submit = (w: W) => w.find('form.block button[type="submit"]');
const rows = (w: W) => w.findAll("ul.buttons > li");
const preview = (w: W) => w.findComponent(DiscordMessage);
const addButton = (w: W) => w.findAll("button.add").find((b) => b.text() === "＋ Add a button");
async function pickChannel(w: W, label: string) {
  await w.find("#p-channel").trigger("click");
  await w.findAll(".ss-opt").find((o) => o.find(".ss-text").text() === label)!.trigger("click");
}

const img = (w: W) => w.find('[aria-labelledby="p-img-label"]');
const avatar = (w: W) => w.find('[aria-labelledby="p-avatar-label"]');

describe("PanelEditor", () => {
  describe("new panel", () => {
    it("starts empty on the first channel Lockroom can post in", async () => {
      const { w, fn } = await render("/guilds/100/panels/new");
      expect(calls(fn)).toEqual([["GET", "/api/guilds/100"]]);
      expect(w.find("h1").text()).toBe("New panel");
      expect(w.find("#p-channel").text()).toContain("general");
      expect(w.find('label[for="p-channel"]').text()).toBe("Channel to post the panel in");
      expect(submit(w).text()).toBe("Create the panel");
      expect(submit(w).attributes("disabled")).toBeUndefined();
      expect(w.find("section.locked").text()).toContain("Create the panel first");
      expect(w.findAll("a").find((a) => a.text() === "Cancel")!.attributes("href")).toBe("/guilds/100");
      expect(w.find("section.danger").exists()).toBe(false);
      expect(w.find("a.back").text()).toBe("← Test server");
    });

    it("creates the panel with POST and opens its page with the first button form", async () => {
      const created = panel({ id: "p9", message_id: null });
      const { w, fn, router } = await render("/guilds/100/panels/new", { "POST /api/guilds/100/panels": { panel: created } });
      await w.find("#p-title").setValue("Hello");
      await w.find("#p-desc").setValue("Some text");
      await w.find("form.block").trigger("submit");
      await settle();
      expect(bodyOf(fn, "POST", "/api/guilds/100/panels")).toEqual({
        channelId: "c1",
        title: "Hello",
        description: "Some text",
        color: 0xf5a524,
        botName: null,
      });
      expect(toasts.map((t) => t.text)).toEqual(["Panel created. Now add its first button."]);
      expect(router.currentRoute.value.fullPath).toBe("/guilds/100/panels/p9?add=1");
    });

    it("opens the first button form inside the real app shell, which remounts pages by path", async () => {
      const created = panel({ id: "p9", message_id: null });
      let d = detail({ panels: [], buttons: [] });
      mockFetch({
        "GET /api/guilds/100": () => d,
        "POST /api/guilds/100/panels": () => {
          d = { ...d, panels: [created] };
          return { panel: created };
        },
      });
      const router = testRouter([
        { path: "/guilds/:gid/panels/new", component: PanelEditor, props: true },
        { path: "/guilds/:gid/panels/:panelId", component: PanelEditor, props: true },
      ]);
      await router.push("/guilds/100/panels/new");
      const w = mount(App, { global: { plugins: [router], stubs: { transition: false } } });
      await settle();
      await w.find("#p-title").setValue("Hello");
      await w.find("form.block").trigger("submit");
      await settle();
      await settle();
      expect(w.find("h1").text()).toBe("Private areas");
      expect(w.findComponent(ButtonForm).props("button")).toBeNull();
    });

    it("shows the creating state and stays on error", async () => {
      const reply = deferred<Response>();
      const { w, router } = await render("/guilds/100/panels/new", { "POST /api/guilds/100/panels": () => reply.promise });
      await w.find("#p-title").setValue("Hello");
      await w.find("form.block").trigger("submit");
      expect(submit(w).text()).toBe("Creating…");
      expect(submit(w).attributes("disabled")).toBeDefined();
      reply.resolve(json({ error: "Missing access" }, 403));
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Missing access" });
      expect(router.currentRoute.value.path).toBe("/guilds/100/panels/new");
      expect(submit(w).attributes("disabled")).toBeUndefined();
    });
  });

  describe("existing panel", () => {
    it("fills the form from the panel and shows where it is posted", async () => {
      const { w } = await render();
      expect(w.find("h1").text()).toBe("Private areas");
      expect(w.find(".head .pill").text()).toBe("Posted in # general");
      expect((w.find("#p-title").element as HTMLInputElement).value).toBe("Private areas");
      expect((w.find("#p-desc").element as HTMLTextAreaElement).value).toBe("Type it.");
      expect(w.find(".swatch.on").attributes("aria-label")).toBe("#5865f2");
      expect(w.find("#p-bot").attributes("placeholder")).toBe("Gatekeeper");
      expect(submit(w).text()).toBe("Save the panel");
      expect(submit(w).attributes("disabled")).toBeDefined();
      expect(w.find(".dirty").exists()).toBe(false);
    });

    it("flags a draft panel", async () => {
      const d = detail();
      d.panels[0]!.message_id = null;
      const { w } = await render(undefined, {}, d);
      expect(w.find(".head .pill-accent").text()).toBe("draft");
      expect(w.find("form.block .notice").text()).toContain("Draft: posted on Discord as soon as its first button is saved.");
      expect(w.findAll("section.danger button").find((b) => b.text().includes("Post again"))!.attributes("disabled")).toBeDefined();
    });

    it("uploads an image instead of asking for a URL, and can remove it", async () => {
      const saved = panel({ id: "p1", channel_id: "c1", image_url: "https://lockroom.test/images/panels/p1/abc.png" });
      const { w, fn } = await render(undefined, { "PATCH /api/panels/p1": { panel: saved } });
      expect(w.find('input[type="url"]').exists()).toBe(false);
      const file = img(w).find<HTMLInputElement>('input[type="file"]');
      Object.defineProperty(file.element, "files", { value: [new File([new Uint8Array(16)], "a.png", { type: "image/png" })], configurable: true });
      await file.trigger("change");
      await vi.waitFor(() => expect(img(w).find(".image-thumb").attributes("src")).toMatch(/^data:image\/png;base64,/));
      expect(w.find(".dirty").exists()).toBe(true);
      await w.find("form.block").trigger("submit");
      await settle();
      expect((bodyOf(fn, "PATCH", "/api/panels/p1") as { image: string }).image).toMatch(/^data:image\/png;base64,/);
      expect(img(w).find(".image-thumb").attributes("src")).toBe(saved.image_url);
      expect(w.find(".dirty").exists()).toBe(false);
      await img(w).findAll("button").find((b) => b.text() === "Remove")!.trigger("click");
      expect(img(w).find(".image-thumb").exists()).toBe(false);
      await w.find("form.block").trigger("submit");
      await settle();
      expect((bodiesOf(fn, "PATCH", "/api/panels/p1").at(-1) as { image: unknown }).image).toBeNull();
    });

    it("refuses other file types and files over 4 MB", async () => {
      const { w, fn } = await render();
      const file = img(w).find<HTMLInputElement>('input[type="file"]');
      for (const f of [new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }), new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.png", { type: "image/png" })]) {
        Object.defineProperty(file.element, "files", { value: [f], configurable: true });
        await file.trigger("change");
      }
      expect(toasts.map((t) => t.text)).toEqual(["Choose a PNG, JPEG, GIF or WebP image.", "This image is too large (4 MB max)."]);
      expect(img(w).find(".image-thumb").exists()).toBe(false);
      expect(calls(fn).filter(([m]) => m !== "GET")).toEqual([]);
    });

    it("overrides the bot avatar on this panel, shown in the preview, and says it reposts", async () => {
      const saved = panel({ id: "p1", channel_id: "c1", bot_avatar_url: "https://lockroom.test/images/panels/p1/def.png" });
      const { w, fn } = await render(undefined, { "PATCH /api/panels/p1": { panel: saved } });
      expect(avatar(w).find(".image-thumb").classes()).toContain("placeholder");
      expect(avatar(w).find(".image-thumb").attributes("src")).toBe("https://cdn.example.test/bot.png");
      const file = avatar(w).find<HTMLInputElement>('input[type="file"]');
      Object.defineProperty(file.element, "files", { value: [new File([new Uint8Array(16)], "a.png", { type: "image/png" })], configurable: true });
      await file.trigger("change");
      await vi.waitFor(() => expect(preview(w).props("avatarUrl")).toMatch(/^data:image\/png;base64,/));
      expect(w.text()).toContain("Changing the name or the avatar posts the panel again");
      await w.find("form.block").trigger("submit");
      await settle();
      const body = bodyOf(fn, "PATCH", "/api/panels/p1") as { botAvatar: string; image?: unknown };
      expect(body.botAvatar).toMatch(/^data:image\/png;base64,/);
      expect(body).not.toHaveProperty("image");
      expect(preview(w).props("avatarUrl")).toBe(saved.bot_avatar_url);
    });

    it("saves changes with PATCH and tracks unsaved changes", async () => {
      const { w, fn } = await render(undefined, { "PATCH /api/panels/p1": { panel: panel({ id: "p1", title: "Renamed", channel_id: "c1" }) } });
      await w.find("#p-title").setValue("Renamed");
      await w.findAll(".swatch")[1]!.trigger("click");
      expect(w.find(".dirty").text()).toBe("Unsaved changes");
      expect(w.find("h1").text()).toBe("Renamed");
      await w.find("form.block").trigger("submit");
      await settle();
      expect(bodyOf(fn, "PATCH", "/api/panels/p1")).toEqual({
        channelId: "c1",
        title: "Renamed",
        description: "Type it.",
        color: 0xed4245,
        botName: null,
      });
      expect(toasts.map((t) => t.text)).toEqual(["Panel saved."]);
      expect(w.find(".dirty").exists()).toBe(false);
      expect(submit(w).attributes("disabled")).toBeDefined();
    });

    it("takes a custom color from the picker", async () => {
      const { w } = await render();
      await w.find('input[type="color"]').setValue("#123456");
      expect(preview(w).props("color")).toBe(0x123456);
      expect(w.find(".swatch.on").exists()).toBe(false);
    });

    it("warns that moving channels reposts, and says moved", async () => {
      const { w, fn } = await render(undefined, { "PATCH /api/panels/p1": { panel: panel({ id: "p1", channel_id: "c2" }) } });
      await pickChannel(w, "nohook");
      expect(w.find('label[for="p-channel"]').element.parentElement!.textContent).toContain("The old message will be deleted");
      await w.find("form.block").trigger("submit");
      await settle();
      expect(bodyOf(fn, "PATCH", "/api/panels/p1")).toMatchObject({ channelId: "c2" });
      expect(toasts.map((t) => t.text)).toEqual(["Panel moved."]);
    });

    it("only offers channels Lockroom can post in, with a refresh button", async () => {
      const { w, fn } = await render(undefined, {
        "GET /api/guilds/100?refresh=1": detail({ channels: [channel({ id: "c1", name: "general" }), channel({ id: "c7", name: "fresh" })] }),
      });
      await w.find("#p-channel").trigger("click");
      expect(w.findAll(".ss-opt .ss-text").map((o) => o.text())).toEqual(["general", "nohook"]);
      await w.find("#p-channel").trigger("click");
      await w.find(".with-refresh").findComponent(ListRefresh).trigger("click");
      await settle();
      expect(calls(fn)).toContainEqual(["GET", "/api/guilds/100?refresh=1"]);
      await w.find("#p-channel").trigger("click");
      expect(w.findAll(".ss-opt .ss-text").map((o) => o.text())).toEqual(["general", "fresh"]);
    });

    it("sends a trimmed panel bot name and warns it reposts the message", async () => {
      const { w, fn } = await render(undefined, { "PATCH /api/panels/p1": { panel: panel({ id: "p1", bot_name: "Doorman" }) } });
      expect(w.find("#p-bot").element.parentElement!.querySelector(".help")!.textContent).toContain("Shown as the author of this panel only");
      await w.find("#p-bot").setValue(" Doorman ");
      expect(w.find("#p-bot").element.parentElement!.querySelector(".help")!.textContent).toContain("posts the panel again at the bottom");
      expect(preview(w).props("author")).toBe("Doorman");
      await w.find("form.block").trigger("submit");
      await settle();
      expect(bodyOf(fn, "PATCH", "/api/panels/p1")).toMatchObject({ botName: "Doorman" });
    });

    it("blocks a custom name in a channel without webhook permission, and reloads after the invite", async () => {
      const fixed = detail();
      fixed.channels[2]!.canWebhook = true;
      const { w, fn } = await render(undefined, { "GET /api/guilds/100?refresh=1": fixed });
      await pickChannel(w, "nohook");
      await w.find("#p-bot").setValue("Doorman");
      const warn = w.find(".help.warn");
      expect(warn.text()).toContain("needs the Manage Webhooks permission in this channel");
      expect(submit(w).attributes("disabled")).toBeDefined();
      const a = warn.find("a");
      expect(a.attributes("href")).toBe("/auth/invite?guild_id=100");
      a.element.addEventListener("click", (e) => e.preventDefault());
      await a.trigger("click");
      window.dispatchEvent(new Event("focus"));
      await settle();
      expect(calls(fn)).toContainEqual(["GET", "/api/guilds/100?refresh=1"]);
      expect(w.find(".help.warn").exists()).toBe(false);
      expect(submit(w).attributes("disabled")).toBeUndefined();
    });

    it("toasts a save error and keeps the changes", async () => {
      const { w } = await render(undefined, { "PATCH /api/panels/p1": json({ error: "Bad image" }, 400) });
      await w.find("#p-title").setValue("Renamed");
      await w.find("form.block").trigger("submit");
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Bad image" });
      expect(w.find(".dirty").exists()).toBe(true);
    });

    it("says the panel was not found", async () => {
      const { w } = await render("/guilds/100/panels/nope");
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Panel not found." });
      expect(w.find(".skeleton").exists()).toBe(true);
    });

    it("toasts a load error", async () => {
      const { w } = await render(undefined, { "GET /api/guilds/100": json({ error: "Not your server" }, 403) });
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Not your server" });
      expect(w.find(".skeleton").exists()).toBe(true);
    });
  });

  describe("live preview", () => {
    it("mirrors the form, the panel's buttons and the server language", async () => {
      const { w } = await render();
      expect(preview(w).props()).toMatchObject({ title: "Private areas", color: 0x5865f2, lang: "fr", author: "Gatekeeper", avatarUrl: "https://cdn.example.test/bot.png", highlight: undefined });
      expect(preview(w).props("buttons").map((b: { label: string }) => b.label)).toEqual(["Team", "Beta"]);
      await w.find("#p-title").setValue("Live");
      expect(preview(w).props("title")).toBe("Live");
      expect(w.findComponent(DiscordModal).exists()).toBe(false);
    });

    it("previews the button being edited and its code window", async () => {
      const { w } = await render();
      await rows(w)[0]!.find(".row-main").trigger("click");
      await settle();
      expect(preview(w).props("highlight")).toBe(0);
      await w.find(".button-form input[required]").setValue("Team edited");
      await w.findAll(".button-form fieldset")[2]!.findAll('input[type="checkbox"]')[1]!.setValue(true);
      expect(preview(w).props("buttons")[0]).toMatchObject({ label: "Team edited" });
      expect(w.findComponent(DiscordModal).props()).toMatchObject({ title: "Team edited", caseSensitive: true, lang: "fr" });
    });

    it("adds a placeholder button while creating one", async () => {
      const { w } = await render();
      await addButton(w)!.trigger("click");
      await settle();
      expect(preview(w).props("buttons").map((b: { label: string }) => b.label)).toEqual(["Team", "Beta", "New button"]);
      expect(preview(w).props("highlight")).toBe(2);
      expect(w.findComponent(DiscordModal).props("title")).toBe("New button");
    });
  });

  describe("buttons", () => {
    it("lists the panel's buttons in order with codes, roles and pills", async () => {
      const { w } = await render();
      expect(rows(w)).toHaveLength(2);
      expect(rows(w)[0]!.find(".row-emoji").text()).toBe("🔑");
      expect(rows(w)[0]!.find(".row-meta").text()).toBe("1 codeMember");
      expect(rows(w)[1]!.find(".row-emoji").text()).toBe("🔘");
      expect(rows(w)[1]!.find(".row-meta").text()).toBe("2 codesMemberAdmindisabledcode to re-enter");
    });

    it("opens a button from ?button= and a new one from ?add=1", async () => {
      const { w, fn } = await render("/guilds/100/panels/p1?button=b2");
      expect(calls(fn)).toContainEqual(["GET", "/api/buttons/b2"]);
      expect(rows(w)[1]!.classes()).toContain("open");
      expect(rows(w)[1]!.find(".row-main").attributes("aria-expanded")).toBe("true");

      const added = await render("/guilds/100/panels/p1?add=1");
      expect(added.w.findComponent(ButtonForm).props("button")).toBeNull();
      expect(addButton(added.w)).toBeUndefined();
    });

    it("ignores ?button= for a button of another panel", async () => {
      const { w } = await render("/guilds/100/panels/p1?button=x1");
      expect(w.findComponent(ButtonForm).exists()).toBe(false);
    });

    it("shows a locked code read-only inside the button form", async () => {
      const { w } = await render("/guilds/100/panels/p1?button=b2");
      const locked = w.findAll(".code-card")[1]!;
      expect(locked.text()).toContain("above your permissions");
      expect(locked.find("input").exists()).toBe(false);
    });

    it("toggles a button open and closed", async () => {
      const { w } = await render();
      await rows(w)[0]!.find(".row-main").trigger("click");
      await settle();
      expect(w.findComponent(ButtonForm).props("button")).toMatchObject({ id: "b1" });
      expect(rows(w)[0]!.find(".chevron").text()).toBe("▴");
      await rows(w)[0]!.find(".row-main").trigger("click");
      expect(w.findComponent(ButtonForm).exists()).toBe(false);
    });

    it("asks before discarding unsaved button changes", async () => {
      const confirm = vi.fn().mockReturnValue(false);
      vi.stubGlobal("confirm", confirm);
      const { w } = await render();
      await rows(w)[0]!.find(".row-main").trigger("click");
      await settle();
      await w.find(".button-form input[required]").setValue("Changed");
      await rows(w)[1]!.find(".row-main").trigger("click");
      expect(confirm).toHaveBeenCalledWith("Discard the unsaved changes to this button?");
      expect(w.findComponent(ButtonForm).props("button")).toMatchObject({ id: "b1" });
      confirm.mockReturnValue(true);
      await rows(w)[1]!.find(".row-main").trigger("click");
      await settle();
      expect(w.findComponent(ButtonForm).props("button")).toMatchObject({ id: "b2" });
    });

    it("closes without asking when nothing changed, and from the form's Cancel", async () => {
      const confirm = vi.fn();
      vi.stubGlobal("confirm", confirm);
      const { w } = await render();
      await rows(w)[0]!.find(".row-main").trigger("click");
      await settle();
      await w.findAll(".button-form button").filter((b) => b.text() === "Cancel").at(-1)!.trigger("click");
      expect(w.findComponent(ButtonForm).exists()).toBe(false);
      expect(confirm).not.toHaveBeenCalled();
    });

    it("reorders with POST /order and disables moves past the ends", async () => {
      const { w, fn } = await render(undefined, { "POST /api/panels/p1/order": {} });
      const [up, down] = rows(w)[0]!.findAll(".order button");
      expect(up!.attributes("disabled")).toBeDefined();
      expect(rows(w)[1]!.findAll(".order button")[1]!.attributes("disabled")).toBeDefined();
      await down!.trigger("click");
      await settle();
      expect(bodyOf(fn, "POST", "/api/panels/p1/order")).toEqual({ buttonIds: ["b2", "b1"] });
      expect(rows(w).map((r) => r.find("strong").text())).toEqual(["Beta", "Team"]);
    });

    it("puts the order back from the server when reordering fails", async () => {
      const { w, fn } = await render(undefined, { "POST /api/panels/p1/order": json({ error: "Nope" }, 500) });
      await rows(w)[1]!.findAll(".order button")[0]!.trigger("click");
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Nope" });
      expect(calls(fn).at(-1)).toEqual(["GET", "/api/guilds/100"]);
      expect(rows(w).map((r) => r.find("strong").text())).toEqual(["Team", "Beta"]);
    });

    it("hides the order arrows with a single button", async () => {
      const { w } = await render(undefined, {}, detail({ buttons: [buttons[0]!] }));
      expect(w.find(".order").exists()).toBe(false);
    });

    it("stops adding buttons at 20", async () => {
      const many = Array.from({ length: 20 }, (_, i) => button({ id: `b${i + 10}`, position: i, label: `B${i}` }));
      const { w } = await render(undefined, {}, detail({ buttons: many }));
      expect(addButton(w)).toBeUndefined();
      expect(w.text()).toContain("A panel holds at most 20 buttons.");
    });

    it("says when there is no button yet", async () => {
      const { w } = await render(undefined, {}, detail({ buttons: [] }));
      expect(w.text()).toContain("No button yet.");
      expect(w.findComponent(StatsCard).exists()).toBe(false);
    });

    it("closes the form and reloads after a button is saved", async () => {
      const { w, fn } = await render(undefined, { "PATCH /api/buttons/b1": {}, "PATCH /api/codes/k1": {} });
      await rows(w)[0]!.find(".row-main").trigger("click");
      await settle();
      await w.find(".button-form input[required]").setValue("Team 2");
      await w.find(".button-form").trigger("submit");
      await settle();
      expect(calls(fn).slice(-3)).toEqual([
        ["PATCH", "/api/buttons/b1"],
        ["PATCH", "/api/codes/k1"],
        ["GET", "/api/guilds/100"],
      ]);
      expect(w.findComponent(ButtonForm).exists()).toBe(false);
    });

    it("reloads the opened stats after a button is deleted", async () => {
      const stats = { stats: { assigned_7d: 0, assigned_30d: 0, assigned_all: 0, removed_30d: 0, fails_24h: 0, fails_7d: 0, lockouts_7d: 0, last_assigned: null }, daily: [], buttons: [] };
      const { w, fn } = await render(undefined, { "DELETE /api/buttons/b1": {}, "GET /api/panels/p1/stats": stats });
      const card = w.findComponent(StatsCard);
      expect(card.props()).toMatchObject({ path: "/panels/p1/stats", kind: "panel" });
      (card.find("details").element as HTMLDetailsElement).open = true;
      await card.find("details").trigger("toggle");
      await settle();
      await rows(w)[0]!.find(".row-main").trigger("click");
      await settle();
      const del = w.findComponent(ButtonForm).findComponent(ConfirmButton);
      await del.trigger("click");
      await del.trigger("click");
      await settle();
      expect(calls(fn).filter(([, u]) => u === "/api/panels/p1/stats")).toHaveLength(2);
      expect(calls(fn).at(-1)).toEqual(["GET", "/api/guilds/100"]);
    });
  });

  describe("danger zone", () => {
    it("posts the panel again at the bottom", async () => {
      const { w, fn } = await render(undefined, { "POST /api/panels/p1/republish": { panel: panel({ id: "p1", message_id: "m2" }) } });
      await w.findAll("section.danger button").find((b) => b.text().includes("Post again"))!.trigger("click");
      await settle();
      expect(bodyOf(fn, "POST", "/api/panels/p1/republish")).toEqual({ repost: true });
      expect(toasts.map((t) => t.text)).toEqual(["Panel posted again at the bottom of the channel."]);
    });

    it("toasts a repost error", async () => {
      const { w } = await render(undefined, { "POST /api/panels/p1/republish": json({ error: "Missing access" }, 403) });
      await w.findAll("section.danger button").find((b) => b.text().includes("Post again"))!.trigger("click");
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Missing access" });
    });

    it("deletes after confirmation and goes back to the server", async () => {
      const { w, fn, router } = await render(undefined, { "DELETE /api/panels/p1": {} });
      expect(w.find("section.danger").text()).toContain("Also deletes its 2 buttons");
      const del = w.find("section.danger").findComponent(ConfirmButton);
      await del.trigger("click");
      expect(calls(fn)).not.toContainEqual(["DELETE", "/api/panels/p1"]);
      await del.trigger("click");
      await settle();
      expect(calls(fn)).toContainEqual(["DELETE", "/api/panels/p1"]);
      expect(toasts.map((t) => t.text)).toEqual(["Panel deleted."]);
      expect(router.currentRoute.value.path).toBe("/guilds/100");
    });

    it("stays and re-enables delete when it fails", async () => {
      const reply = deferred<Response>();
      const { w, router } = await render(undefined, { "DELETE /api/panels/p1": () => reply.promise });
      const del = w.find("section.danger").findComponent(ConfirmButton);
      await del.trigger("click");
      await del.trigger("click");
      expect(del.attributes("disabled")).toBeDefined();
      reply.resolve(json({ error: "Try later" }, 500));
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Try later" });
      expect(router.currentRoute.value.path).toBe("/guilds/100/panels/p1");
      expect(del.attributes("disabled")).toBeUndefined();
    });
  });
});
