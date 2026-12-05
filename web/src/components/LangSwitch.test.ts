import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { lang } from "../i18n";
import LangSwitch from "./LangSwitch.vue";

describe("LangSwitch", () => {
  it("offers every language and marks the current one", () => {
    const w = mount(LangSwitch);
    const buttons = w.findAll("button");
    expect(buttons.map((b) => b.text())).toEqual(["EN", "FR"]);
    expect(buttons.map((b) => b.attributes("aria-pressed"))).toEqual(["true", "false"]);
    expect(w.attributes("aria-label")).toBe("Language");
  });

  it("switches the language, remembers it and relabels itself", async () => {
    const w = mount(LangSwitch);
    await w.findAll("button")[1]!.trigger("click");
    expect(lang.value).toBe("fr");
    expect(localStorage.getItem("lockroom.lang")).toBe("fr");
    expect(document.documentElement.lang).toBe("fr");
    expect(w.findAll("button")[1]!.classes()).toContain("on");
    expect(w.attributes("aria-label")).toBe("Langue");
  });
});
