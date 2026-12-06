import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEmoji } from "../emoji";
import { setLang } from "../i18n";
import DiscordMessage, { type PreviewButton } from "./DiscordMessage.vue";

const btn = (over: Partial<PreviewButton> = {}): PreviewButton => ({ label: "Team", enabled: true, ...over });
const base = { title: "Private areas", color: 0x5865f2, buttons: [btn()] };
const labels = (w: ReturnType<typeof mount>) => w.findAll(".dc-btn").map((b) => b.text());

describe("DiscordMessage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 15, 9, 5));
  });
  afterEach(() => vi.useRealTimers());

  it("renders the title, text and accent color like Discord", () => {
    const w = mount(DiscordMessage, { props: { ...base, description: "Type the **code**." } });
    expect(w.find(".md-h2").text()).toBe("Private areas");
    expect(w.find(".dc-text").html()).toContain("<strong>code</strong>");
    expect((w.find(".dc-container").element as HTMLElement).style.getPropertyValue("--accent-bar")).toBe("#5865f2");
    expect(w.find(".dc-time").text()).toMatch(/^Today at 0?9:05/);
  });

  it("names the author and shows the avatar, or Lockroom and its logo", () => {
    const custom = mount(DiscordMessage, { props: { ...base, author: "Gatekeeper", avatarUrl: "https://cdn.example.test/a.png" } });
    expect(custom.find(".dc-name").text()).toBe("Gatekeeper");
    expect(custom.find(".dc-avatar img").attributes("src")).toBe("https://cdn.example.test/a.png");
    const plain = mount(DiscordMessage, { props: base });
    expect(plain.find(".dc-name").text()).toBe("Lockroom");
    expect(plain.find(".dc-avatar svg").exists()).toBe(true);
  });

  it("says untitled and no button when empty", () => {
    const w = mount(DiscordMessage, { props: { ...base, title: "", buttons: [] } });
    expect(w.find(".md-h2").text()).toBe("Untitled");
    expect(w.find(".md-sub").text()).toBe("No button yet.");
  });

  it("shows the image and hides it if it fails to load", async () => {
    const w = mount(DiscordMessage, { props: { ...base, imageUrl: "https://img.example.test/banner.png" } });
    const img = w.find(".dc-image");
    expect(img.attributes("src")).toBe("https://img.example.test/banner.png");
    await img.trigger("error");
    expect((img.element as HTMLElement).style.display).toBe("none");
  });

  it("shows buttons in a row with their style, emoji and a default label", () => {
    const buttons = [btn({ style: 3, emoji: "🔑" }), btn({ label: "", style: 4 }), btn({ label: "Off", enabled: false, style: 3 }), btn({ emoji: "<:lock:123>" })];
    const w = mount(DiscordMessage, { props: { ...base, buttons, highlight: 1 } });
    expect(w.find(".dc-buttons").exists()).toBe(true);
    expect(labels(w)).toEqual(["🔑 Team", "Button", "Off", "Team"]);
    expect(w.findAll(".dc-btn")[3]!.find("img.emoji").attributes("src")).toBe("https://cdn.discordapp.com/emojis/123.webp?size=48");
    const classes = w.findAll(".dc-btn").map((b) => b.classes());
    expect(classes[0]).toContain("success");
    expect(classes[1]).toEqual(expect.arrayContaining(["danger", "editing"]));
    expect(classes[2]).toEqual(expect.arrayContaining(["secondary", "off"]));
    expect(classes[3]).toContain("primary");
  });

  it("turns shortcodes into emoji in labels and button emoji", async () => {
    await loadEmoji();
    const w = mount(DiscordMessage, { props: { ...base, buttons: [btn({ label: ":tent: Events", emoji: ":key:" })] } });
    expect(labels(w)).toEqual(["🔑 ⛺ Events"]);
  });

  it("switches to a list when a button has a text", () => {
    const buttons = [btn({ description: "Staff only." }), btn({ label: "Beta", enabled: false })];
    const w = mount(DiscordMessage, { props: { ...base, buttons, highlight: 0 } });
    const sections = w.findAll(".dc-section");
    expect(sections).toHaveLength(2);
    expect(sections[0]!.text()).toContain("Staff only.");
    expect(sections[0]!.classes()).toContain("editing");
    expect(sections[1]!.text()).toContain("Beta · disabled");
  });

  it("counts components like renderPanel(): a list up to Discord's 40, a row above", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => btn({ label: `B${i}`, description: "x" }));
    const image = "https://img.example.test/banner.png";
    // container + title + image + separator + 3 per section = 40 with 12 buttons.
    expect(mount(DiscordMessage, { props: { ...base, imageUrl: image, buttons: many(12) } }).findAll(".dc-section")).toHaveLength(12);
    const over = mount(DiscordMessage, { props: { ...base, buttons: many(13) } });
    expect(over.find(".dc-section").exists()).toBe(false);
    expect(over.findAll(".dc-buttons .dc-btn")).toHaveLength(13);
  });

  it("resolves mentions with the given names and escapes HTML", () => {
    const names = { channels: { "1": "rules" }, roles: { "2": { name: "Staff", color: 0xff0000 } } };
    const w = mount(DiscordMessage, { props: { ...base, description: "See <#1>, ask <@&2> <b>now</b>", names } });
    const html = w.findAll(".dc-text")[0]!.html();
    expect(html).toContain("#rules");
    expect(html).toContain("@Staff");
    expect(html).not.toContain("<b>");
  });

  it("writes in the server language, defaulting to the UI one", () => {
    const fr = mount(DiscordMessage, { props: { ...base, title: "", buttons: [], lang: "fr" } });
    expect(fr.find(".md-h2").text()).toBe("Sans titre");
    expect(fr.find(".dc-time").text()).toBe("Aujourd'hui à 09:05");
    expect(fr.find(".md-sub").text()).toBe("Aucun bouton pour l'instant.");
    setLang("fr");
    expect(mount(DiscordMessage, { props: { ...base, description: "<#9>" } }).html()).toContain("#salon");
  });
});
