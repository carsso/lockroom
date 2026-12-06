import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodiesOf, bodyOf, button, calls, channel, code, deferred, guildDetail, json, mockFetch, role, settle } from "../../test/helpers";
import type { Code } from "../api";
import ButtonForm from "./ButtonForm.vue";
import EmojiPicker from "./EmojiPicker.vue";
import ConfirmButton from "./ConfirmButton.vue";
import ListRefresh from "./ListRefresh.vue";
import StatsBlock from "./StatsBlock.vue";
import { toasts } from "../toast";

const NOW = new Date("2026-06-15T12:00:00Z");
const CODE_RE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

const d = guildDetail({
  guild: { id: "100", name: "Test server", icon: null, lang: "en" },
  channels: [channel({ id: "c1", name: "general" }), channel({ id: "c2", name: "secret", canPost: false }), channel({ id: "cat", name: "Staff", type: 4 })],
  roles: [role({ id: "r1", name: "Member", color: 0xff0000 }), role({ id: "r2", name: "Admin", assignable: false }), role({ id: "r3", name: "Owner" })],
});

type LoadedCode = Code & { code: string | null };
const loaded = (over: Partial<LoadedCode> = {}): LoadedCode => ({ ...code(), code: "OPEN-SESA-ME42", ...over });

const existing = button({ id: "b1", label: "Team", emoji: "🔑", style: 3, description: "Staff only.", case_sensitive: true, max_attempts: 3, cooldown_seconds: 600 });
const buttonData = (codes: LoadedCode[] = [loaded()], events: unknown[] = []) => ({ button: existing, codes, events });

type W = ReturnType<typeof mount<typeof ButtonForm>>;

async function mountNew(routes: Record<string, unknown> = {}) {
  const fn = mockFetch(routes);
  const w = mount(ButtonForm, { props: { d, panelId: "p1", button: null }, attachTo: document.body });
  await settle();
  return { w, fn };
}

async function mountExisting(data: unknown = buttonData(), routes: Record<string, unknown> = {}) {
  const fn = mockFetch({ "GET /api/buttons/b1": data, ...routes });
  const w = mount(ButtonForm, { props: { d, panelId: "p1", button: existing }, attachTo: document.body });
  await settle();
  return { w, fn };
}

const cards = (w: W) => w.findAll(".code-card");
const submit = (w: W) => w.find('button[type="submit"]');
const btnText = (w: W, text: string) => w.findAll("button").find((b) => b.text() === text)!;
const codeInput = (w: W, i = 0) => cards(w)[i]!.find("input.mono");
async function save(w: W) {
  await w.find("form").trigger("submit");
  await settle();
}
async function pick(w: W, selectIndex: number, label: string, card = 0) {
  await cards(w)[card]!.findAll(".ss-trigger")[selectIndex]!.trigger("click");
  await cards(w)[card]!.findAll(".ss-opt").find((o) => o.find(".ss-text").text() === label)!.trigger("click");
}

describe("ButtonForm", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  describe("new button", () => {
    it("starts with one generated code, no role yet and the defaults", async () => {
      const { w, fn } = await mountNew();
      expect(fn).not.toHaveBeenCalled();
      expect(cards(w)).toHaveLength(1);
      expect((codeInput(w).element as HTMLInputElement).value).toMatch(CODE_RE);
      expect(cards(w)[0]!.findAll(".ss-trigger")[0]!.text()).toContain("Choose a role…");
      expect(cards(w)[0]!.findAll(".ss-trigger")).toHaveLength(1);
      expect(submit(w).text()).toBe("Add the button");
      expect(submit(w).attributes("disabled")).toBeUndefined();
      expect(w.find(".danger").exists()).toBe(false);
    });

    it("emits the draft for the live preview on every change", async () => {
      const { w } = await mountNew();
      expect(w.emitted("preview")![0]).toEqual([{ label: "", emoji: null, description: "", style: 1, enabled: true, caseSensitive: false }]);
      await w.find('input[maxlength="80"][required]').setValue("Team");
      await btnText(w, "Red").trigger("click");
      expect(w.emitted("preview")!.at(-1)![0]).toMatchObject({ label: "Team", style: 4 });
    });

    it("suggests the code name, then the label, for a new role", async () => {
      const { w } = await mountNew();
      const nameField = () => cards(w)[0]!.find("dialog input").element as HTMLInputElement;
      await w.find('input[maxlength="80"][required]').setValue("Team");
      await btnText(w, "New role").trigger("click");
      expect(nameField().value).toBe("Team");
      await cards(w)[0]!.find('input[maxlength="80"]:not([required])').setValue("Group A");
      await btnText(w, "New role").trigger("click");
      expect(nameField().value).toBe("Group A");
    });

    it("creates a role from the popup and picks it for the code", async () => {
      const roles = [...d.roles];
      const { w, fn } = await mountNew({
        "POST /api/guilds/100/roles": { role: { id: "r9", name: "Club", color: 0, position: 1, assignable: true } },
        "POST /api/panels/p1/buttons": { button: { id: "b9" } },
      });
      await w.find('input[maxlength="80"][required]').setValue("Club");
      await btnText(w, "New role").trigger("click");
      await btnText(w, "Create").trigger("click");
      await settle();
      expect(bodyOf(fn, "POST", "/api/guilds/100/roles")).toEqual({ name: "Club" });
      expect(cards(w)[0]!.findAll(".ss-trigger")[0]!.text()).toContain("Club");
      expect(toasts.map((t) => t.text)).toContain("Role “Club” created.");
      await save(w);
      expect((bodyOf(fn, "POST", "/api/panels/p1/buttons") as { code: object }).code).toMatchObject({ roleId: "r9" });
      d.roles = roles;
    });

    it("creates the button with its first code, then the other codes", async () => {
      const { w, fn } = await mountNew({ "POST /api/panels/p1/buttons": { button: { id: "b9" } }, "POST /api/buttons/b9/codes": {} });
      await w.find('input[maxlength="80"][required]').setValue("Team");
      await codeInput(w).setValue("FIRST-CODE");
      await pick(w, 0, "Owner");
      await btnText(w, "＋ Add a code").trigger("click");
      await codeInput(w, 1).setValue("SECOND-CODE");
      await pick(w, 0, "Member", 1);
      await save(w);
      expect(calls(fn)).toEqual([
        ["POST", "/api/panels/p1/buttons"],
        ["POST", "/api/buttons/b9/codes"],
      ]);
      expect(bodyOf(fn, "POST", "/api/panels/p1/buttons")).toEqual({
        button: { label: "Team", emoji: null, style: 1, description: "", enabled: true, caseSensitive: false, maxAttempts: 5, cooldownSeconds: 300 },
        code: { name: null, password: "FIRST-CODE", roleId: "r3", announceChannelId: null, welcomeMessage: null },
      });
      expect(bodyOf(fn, "POST", "/api/buttons/b9/codes")).toMatchObject({ password: "SECOND-CODE", roleId: "r1" });
      expect(toasts.map((t) => t.text)).toEqual(["Button added. The panel is updated on Discord."]);
      expect(w.emitted("saved")).toHaveLength(1);
    });

    it("refuses to save a code without a role", async () => {
      const { w, fn } = await mountNew();
      await w.find('input[maxlength="80"][required]').setValue("Team");
      await save(w);
      expect(fn).not.toHaveBeenCalled();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Choose a role for each code." });
    });

    it("greys out roles above Lockroom", async () => {
      const { w } = await mountNew();
      await cards(w)[0]!.findAll(".ss-trigger")[0]!.trigger("click");
      const admin = w.findAll(".ss-opt").find((o) => o.find(".ss-text").text() === "Admin")!;
      expect(admin.attributes("aria-disabled")).toBe("true");
      expect(admin.find(".ss-hint").text()).toBe("above Lockroom");
    });

    it("sends the welcome message and the announcement channel", async () => {
      const { w, fn } = await mountNew({ "POST /api/panels/p1/buttons": { button: { id: "b9" } } });
      await w.find('input[maxlength="80"][required]').setValue("Team");
      const card = () => cards(w)[0]!;
      await pick(w, 0, "Member");
      await card().find("details.after textarea").setValue("Read the rules.");
      expect(card().findAll(".ss-trigger")).toHaveLength(1);
      await card().find('details.after input[type="checkbox"]').setValue(true);
      expect(card().text()).toContain("Announcement channel");
      await pick(w, 1, "general");
      await save(w);
      expect((bodyOf(fn, "POST", "/api/panels/p1/buttons") as { code: object }).code).toMatchObject({
        roleId: "r1",
        welcomeMessage: "Read the rules.",
        announceChannelId: "c1",
      });
    });

    it("asks for the announcement channel once announcements are on", async () => {
      const { w, fn } = await mountNew();
      await w.find('input[maxlength="80"][required]').setValue("Team");
      await pick(w, 0, "Member");
      await cards(w)[0]!.find('details.after input[type="checkbox"]').setValue(true);
      await save(w);
      expect(fn).not.toHaveBeenCalled();
      expect(toasts.at(-1)).toMatchObject({ kind: "error", text: "Choose the announcement channel, or turn announcements off." });
    });

    it("lists announcement channels by category, without categories themselves", async () => {
      const { w } = await mountNew();
      await cards(w)[0]!.find('details.after input[type="checkbox"]').setValue(true);
      await cards(w)[0]!.findAll(".ss-trigger")[1]!.trigger("click");
      expect(w.findAll(".ss-opt .ss-text").map((o) => o.text())).toEqual(["general", "secret"]);
    });

    it("warns when Lockroom can't post in the announcement channel", async () => {
      const { w } = await mountNew();
      await cards(w)[0]!.find('details.after input[type="checkbox"]').setValue(true);
      await pick(w, 1, "secret");
      expect(cards(w)[0]!.find(".notice-danger").text()).toContain("can't post in this channel");
      await pick(w, 1, "general");
      expect(cards(w)[0]!.find(".notice-danger").exists()).toBe(false);
    });

    it("sends options from the toggles and number fields", async () => {
      const { w, fn } = await mountNew({ "POST /api/panels/p1/buttons": { button: { id: "b9" } } });
      await w.find('input[maxlength="80"][required]').setValue("Team");
      w.findComponent(EmojiPicker).vm.$emit("pick", "🔑");
      await w.find('textarea[maxlength="1000"]').setValue("For staff.");
      const toggles = w.findAll("fieldset")[2]!.findAll('input[type="checkbox"]');
      await toggles[0]!.setValue(false);
      await toggles[1]!.setValue(true);
      await w.find('input[max="50"]').setValue(3);
      await w.find('input[max="1440"]').setValue(15);
      await pick(w, 0, "Member");
      await save(w);
      expect((bodyOf(fn, "POST", "/api/panels/p1/buttons") as { button: object }).button).toEqual({
        label: "Team",
        emoji: "🔑",
        style: 1,
        description: "For staff.",
        enabled: false,
        caseSensitive: true,
        maxAttempts: 3,
        cooldownSeconds: 900,
      });
    });

    it("removes an unsaved code without a request", async () => {
      const { w, fn } = await mountNew();
      expect(cards(w)[0]!.find(".code-head button").exists()).toBe(false);
      await btnText(w, "＋ Add a code").trigger("click");
      expect(cards(w)).toHaveLength(2);
      await cards(w)[1]!.find(".code-head button").trigger("click");
      expect(cards(w)).toHaveLength(1);
      expect(fn).not.toHaveBeenCalled();
    });

    it("shows the saving state and re-enables after an error", async () => {
      const reply = deferred<Response>();
      const { w } = await mountNew({ "POST /api/panels/p1/buttons": () => reply.promise });
      await w.find('input[maxlength="80"][required]').setValue("Team");
      await pick(w, 0, "Member");
      await w.find("form").trigger("submit");
      expect(submit(w).text()).toBe("Saving…");
      expect(submit(w).attributes("disabled")).toBeDefined();
      reply.resolve(json({ error: "Too many buttons" }, 400));
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Too many buttons" });
      expect(submit(w).text()).toBe("Add the button");
      expect(w.emitted("saved")).toBeUndefined();
    });

    it("emits cancel", async () => {
      const { w } = await mountNew();
      // The last one: the role popup has its own Cancel.
      await w.findAll("button").filter((b) => b.text() === "Cancel").at(-1)!.trigger("click");
      expect(w.emitted("cancel")).toHaveLength(1);
    });
  });

  describe("code field", () => {
    it("hides and shows the code", async () => {
      const { w } = await mountNew();
      const toggle = cards(w)[0]!.find(".pw button");
      expect(codeInput(w).attributes("type")).toBe("text");
      expect(toggle.attributes("title")).toBe("Hide");
      await toggle.trigger("click");
      expect(codeInput(w).attributes("type")).toBe("password");
      expect(toggle.attributes("title")).toBe("Show");
    });

    it("generates a new code", async () => {
      const { w } = await mountNew();
      await codeInput(w).setValue("mine");
      await btnText(w, "Generate").trigger("click");
      expect((codeInput(w).element as HTMLInputElement).value).toMatch(CODE_RE);
    });

    it("copies the code to the clipboard", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
      const { w } = await mountNew();
      await codeInput(w).setValue("COPY-ME");
      await btnText(w, "Copy").trigger("click");
      await settle();
      expect(writeText).toHaveBeenCalledWith("COPY-ME");
      expect(toasts[0]).toMatchObject({ kind: "success", text: "Code copied." });
    });

    it("says when copying isn't available", async () => {
      vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
      const { w } = await mountNew();
      await btnText(w, "Copy").trigger("click");
      await settle();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Copying isn't available in this browser." });
    });

    it("hides Copy when the code is empty", async () => {
      const { w } = await mountNew();
      await codeInput(w).setValue("");
      expect(cards(w)[0]!.findAll("button").some((b) => b.text() === "Copy")).toBe(false);
    });

    it("has refresh buttons next to the role and announcement channel selects", async () => {
      const { w } = await mountNew();
      await cards(w)[0]!.find('details.after input[type="checkbox"]').setValue(true);
      const refreshes = cards(w)[0]!.findAll(".with-refresh");
      expect(refreshes).toHaveLength(2);
      expect(refreshes.every((r) => r.findComponent(ListRefresh).exists())).toBe(true);
    });
  });

  describe("existing button", () => {
    it("shows the emoji as Discord will and removes it whole with ×", async () => {
      const { w } = await mountExisting({ ...buttonData(), button: { ...existing, emoji: "<:partyblob:42>" } });
      expect(w.find(".emoji-value img").attributes("src")).toBe("https://cdn.discordapp.com/emojis/42.webp?size=48");
      await w.find(".emoji-clear").trigger("click");
      expect(w.find(".emoji-value").text()).toBe("—");
      expect(w.find(".emoji-clear").exists()).toBe(false);
      expect(w.emitted("preview")!.at(-1)![0]).toMatchObject({ emoji: null });
    });

    it("shows a skeleton, then fills the form from GET /api/buttons/:id", async () => {
      const fn = mockFetch({ "GET /api/buttons/b1": buttonData() });
      const w = mount(ButtonForm, { props: { d, panelId: "p1", button: existing } });
      expect(w.find(".skeleton").exists()).toBe(true);
      await settle();
      expect(calls(fn)).toEqual([["GET", "/api/buttons/b1"]]);
      expect((w.find('input[maxlength="80"][required]').element as HTMLInputElement).value).toBe("Team");
      expect(w.find(".emoji-value").text()).toBe("🔑");
      expect(w.find(".style-btn.on").text()).toBe("Green");
      expect((w.find('input[max="50"]').element as HTMLInputElement).value).toBe("3");
      expect((w.find('input[max="1440"]').element as HTMLInputElement).value).toBe("10");
      expect((codeInput(w).element as HTMLInputElement).value).toBe("OPEN-SESA-ME42");
      expect(cards(w)[0]!.findAll(".ss-trigger")[0]!.text()).toContain("Member");
      expect(w.emitted("preview")!.at(-1)![0]).toMatchObject({ label: "Team", style: 3, caseSensitive: true });
    });

    it("shows an existing announcement channel with announcements on", async () => {
      const { w } = await mountExisting(buttonData([loaded({ announce_channel_id: "c1" })]));
      expect((cards(w)[0]!.find('details.after input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true);
      expect(cards(w)[0]!.findAll(".ss-trigger")[1]!.text()).toContain("general");
    });

    it("keeps save disabled until something changes", async () => {
      const { w } = await mountExisting();
      expect(submit(w).text()).toBe("Save the button");
      expect(submit(w).attributes("disabled")).toBeDefined();
      expect((w.vm as unknown as { dirty: boolean }).dirty).toBe(false);
      await w.find('input[maxlength="80"][required]').setValue("Team 2");
      expect(submit(w).attributes("disabled")).toBeUndefined();
      expect((w.vm as unknown as { dirty: boolean }).dirty).toBe(true);
    });

    it("patches the button and its codes, sending the code only when changed", async () => {
      const codes = [loaded({ id: "k1" }), loaded({ id: "k2", role_id: "r3", code: "SAME-SAME-SAME" })];
      const { w, fn } = await mountExisting(buttonData(codes), { "PATCH /api/buttons/b1": {}, "PATCH /api/codes/k1": {}, "PATCH /api/codes/k2": {} });
      await codeInput(w, 0).setValue("NEW-CODE");
      await save(w);
      expect(calls(fn).slice(1)).toEqual([
        ["PATCH", "/api/buttons/b1"],
        ["PATCH", "/api/codes/k1"],
        ["PATCH", "/api/codes/k2"],
      ]);
      expect(bodyOf(fn, "PATCH", "/api/buttons/b1")).toMatchObject({ label: "Team", style: 3, caseSensitive: true, maxAttempts: 3, cooldownSeconds: 600 });
      expect(bodyOf(fn, "PATCH", "/api/codes/k1")).toMatchObject({ password: "NEW-CODE", roleId: "r1" });
      expect(bodyOf(fn, "PATCH", "/api/codes/k2")).not.toHaveProperty("password");
      expect(bodyOf(fn, "PATCH", "/api/codes/k2")).toMatchObject({ roleId: "r3" });
      expect(toasts.map((t) => t.text)).toEqual(["Button saved."]);
      expect(w.emitted("saved")).toHaveLength(1);
      expect(submit(w).attributes("disabled")).toBeDefined();
    });

    it("creates new codes before deleting removed ones", async () => {
      const codes = [loaded({ id: "k1" }), loaded({ id: "k2" })];
      const { w, fn } = await mountExisting(buttonData(codes), {
        "PATCH /api/buttons/b1": {},
        "PATCH /api/codes/k1": {},
        "POST /api/buttons/b1/codes": {},
        "DELETE /api/codes/k2": {},
      });
      await cards(w)[1]!.find(".code-head button").trigger("click");
      expect(cards(w)).toHaveLength(1);
      await btnText(w, "＋ Add a code").trigger("click");
      await codeInput(w, 1).setValue("FRESH");
      await pick(w, 0, "Member", 1);
      await save(w);
      expect(calls(fn).slice(1)).toEqual([
        ["PATCH", "/api/buttons/b1"],
        ["PATCH", "/api/codes/k1"],
        ["POST", "/api/buttons/b1/codes"],
        ["DELETE", "/api/codes/k2"],
      ]);
      expect(bodiesOf(fn, "POST", "/api/buttons/b1/codes")).toEqual([
        { name: null, password: "FRESH", roleId: "r1", announceChannelId: null, welcomeMessage: null },
      ]);
    });

    it("asks to retype an unreadable old code and doesn't send it back blank", async () => {
      const { w, fn } = await mountExisting(buttonData([loaded({ code: null, code_readable: false })]), { "PATCH /api/buttons/b1": {}, "PATCH /api/codes/k1": {} });
      expect(cards(w)[0]!.find(".notice-danger").text()).toContain("old format");
      expect(codeInput(w).attributes("required")).toBeUndefined();
      await w.find('input[max="50"]').setValue(4);
      await save(w);
      expect(bodyOf(fn, "PATCH", "/api/codes/k1")).not.toHaveProperty("password");
    });

    it("shows the managed role it created", async () => {
      const { w } = await mountExisting(buttonData([loaded({ role_managed: true })]));
      expect(cards(w)[0]!.text()).toContain("Current: Member (created by Lockroom)");
    });

    it("shows a locked code read-only and never sends it back", async () => {
      const codes = [loaded({ id: "k1" }), loaded({ id: "k2", role_id: "r2", code: null, locked: true })];
      const { w, fn } = await mountExisting(buttonData(codes), { "PATCH /api/buttons/b1": {}, "PATCH /api/codes/k1": {} });
      const locked = cards(w)[1]!;
      expect(locked.find(".notice").text()).toContain("above your permissions");
      expect(locked.find(".chip").text()).toBe("Admin");
      expect(locked.find("input").exists()).toBe(false);
      expect(locked.find(".code-head button").exists()).toBe(false);
      expect(locked.text()).not.toContain("old format");
      // The other code can still be removed.
      expect(cards(w)[0]!.find(".code-head button").exists()).toBe(true);
      await w.find('input[maxlength="80"][required]').setValue("Team 2");
      await save(w);
      expect(calls(fn).slice(1)).toEqual([
        ["PATCH", "/api/buttons/b1"],
        ["PATCH", "/api/codes/k1"],
      ]);
    });

    it("lists recent activity with the code each event used", async () => {
      const codes = [loaded({ id: "k1", name: "Spring" }), loaded({ id: "k2" })];
      const events = [
        { kind: "unlock", code_id: "k1", created_at: new Date(NOW.getTime() - 120_000).toISOString() },
        { kind: "fail", code_id: null, created_at: new Date(NOW.getTime() - 3600_000).toISOString() },
        { kind: "revoke", code_id: "k2", created_at: new Date(NOW.getTime() - 86400_000).toISOString() },
      ];
      const { w } = await mountExisting(buttonData(codes, events));
      const activity = w.findAll("details.activity")[1]!;
      expect(activity.find("summary .pill").text()).toBe("3");
      expect(activity.findAll("li").map((li) => li.text())).toEqual([
        "✓role assigned · Spring2 minutes ago",
        "✕incorrect code1 hour ago",
        "⛔role removed by an admin · Code 2yesterday",
      ]);
    });

    it("says when there is no activity yet", async () => {
      const { w } = await mountExisting();
      expect(w.findAll("details.activity")[1]!.text()).toContain("No activity yet.");
    });

    it("loads the button stats only once opened", async () => {
      const { w, fn } = await mountExisting(buttonData(), { "GET /api/buttons/b1/stats": { stats: {}, daily: [], codes: [], buttons: [] } });
      expect(w.findComponent(StatsBlock).exists()).toBe(false);
      const details = w.findAll("details.activity")[0]!;
      (details.element as HTMLDetailsElement).open = true;
      await details.trigger("toggle");
      await settle();
      expect(w.findComponent(StatsBlock).props()).toMatchObject({ path: "/buttons/b1/stats", kind: "button" });
      expect(calls(fn)).toContainEqual(["GET", "/api/buttons/b1/stats"]);
    });

    it("deletes after confirmation", async () => {
      const { w, fn } = await mountExisting(buttonData(), { "DELETE /api/buttons/b1": {} });
      const del = w.findComponent(ConfirmButton);
      await del.trigger("click");
      expect(calls(fn)).toHaveLength(1);
      await del.trigger("click");
      await settle();
      expect(calls(fn).at(-1)).toEqual(["DELETE", "/api/buttons/b1"]);
      expect(toasts.map((t) => t.text)).toEqual(["Button deleted."]);
      expect(w.emitted("deleted")).toHaveLength(1);
    });

    it("stays and re-enables delete when it fails", async () => {
      const { w } = await mountExisting(buttonData(), { "DELETE /api/buttons/b1": json({ error: "Gone" }, 404) });
      const del = w.findComponent(ConfirmButton);
      await del.trigger("click");
      await del.trigger("click");
      await settle();
      expect(w.emitted("deleted")).toBeUndefined();
      expect(toasts[0]).toMatchObject({ kind: "error", text: "Gone" });
      expect(del.attributes("disabled")).toBeUndefined();
    });

    it("toasts a load error", async () => {
      const { w } = await mountExisting(json({ error: "No such button" }, 404));
      expect(toasts[0]).toMatchObject({ kind: "error", text: "No such button" });
      expect(w.find(".skeleton").exists()).toBe(false);
    });
  });
});
