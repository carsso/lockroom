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
