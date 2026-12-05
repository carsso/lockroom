import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import Brand from "./Brand.vue";

describe("Brand", () => {
  it("shows the name next to a decorative logo", () => {
    const w = mount(Brand);
    expect(w.text()).toBe("Lockroom");
    expect(w.find("svg").attributes("aria-hidden")).toBe("true");
  });
});

describe("Brand on a DEV instance", () => {
  it("swaps the keyhole for DEV and says so next to the name", () => {
    document.documentElement.dataset.env = "dev";
    try {
      const w = mount(Brand);
      expect(w.find("svg text").text()).toBe("DEV");
      expect(w.find("svg circle").exists()).toBe(false);
      expect(w.find(".brand").classes()).toContain("dev");
      expect(w.find(".brand > span").text()).toBe("Lockroom DEV");
    } finally {
      delete document.documentElement.dataset.env;
    }
  });
});
