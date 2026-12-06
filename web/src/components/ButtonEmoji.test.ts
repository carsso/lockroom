import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { loadEmoji } from "../emoji";
import ButtonEmoji from "./ButtonEmoji.vue";

describe("ButtonEmoji", () => {
  it("draws server emoji as images, converts shortcodes, falls back to 🔘", async () => {
    await loadEmoji();
    expect(mount(ButtonEmoji, { props: { value: "<a:blob:42>" } }).find("img").attributes("src")).toBe("https://cdn.discordapp.com/emojis/42.gif?size=48");
    expect(mount(ButtonEmoji, { props: { value: ":circus_tent:" } }).text()).toBe("🎪");
    expect(mount(ButtonEmoji, { props: { value: "🔑" } }).text()).toBe("🔑");
    expect(mount(ButtonEmoji, { props: { value: null } }).text()).toBe("🔘");
  });
});
