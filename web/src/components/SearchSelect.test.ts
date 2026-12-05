import { mount, type VueWrapper } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { setLang } from "../i18n";
import SearchSelect, { type SearchGroup } from "./SearchSelect.vue";

const groups: SearchGroup[] = [
  {
    label: "Équipe",
    options: [
      { value: "a", label: "annonces", icon: "📢" },
      { value: "b", label: "bureau" },
    ],
  },
  {
    label: "Public",
    options: [
      { value: "c", label: "café", hint: "busy" },
      { value: "d", label: "débats", disabled: true },
      { value: "e", label: "entrée", color: "#ff0000" },
    ],
  },
];

type Props = { modelValue?: string; none?: string; placeholder?: string; groups?: SearchGroup[] };

function setup(props: Props = {}) {
  const w = mount(SearchSelect, {
    props: {
      modelValue: "",
      groups,
      "onUpdate:modelValue": (v: string) => w.setProps({ modelValue: v }),
      ...props,
    },
    attachTo: document.body,
  });
  return w;
}

const trigger = (w: VueWrapper) => w.find("button.ss-trigger");
const search = (w: VueWrapper) => w.find("input.ss-search");
const options = (w: VueWrapper) => w.findAll('[role="option"]');
const labels = (w: VueWrapper) => options(w).map((o) => o.find(".ss-text").text());
const activeLabel = (w: VueWrapper) => w.find(".ss-opt.active .ss-text").text();
const key = (w: VueWrapper, k: string) => search(w).trigger("keydown", { key: k });

async function open(w: VueWrapper) {
  await trigger(w).trigger("click");
  await nextTick();
}

describe("SearchSelect", () => {
  it("shows the placeholder, or the translated default, when nothing is chosen", () => {
    expect(setup({ placeholder: "Pick one" }).find(".ss-value").text()).toBe("Pick one");
    expect(setup().find(".ss-value").text()).toBe("Choose…");
    setLang("fr");
    expect(setup().find(".ss-value").text()).toBe("Choisir…");
  });

  it("shows the chosen option with its icon or color", () => {
    const w = setup({ modelValue: "a" });
    expect(w.find(".ss-value").text()).toBe("📢annonces");
    const red = setup({ modelValue: "e" });
    expect(red.find(".ss-value .dot").attributes("style")).toContain("background");
  });

  it("opens on click with grouped options and closes on a second click", async () => {
    const w = setup();
    expect(w.find(".ss-pop").exists()).toBe(false);
    await open(w);
    expect(trigger(w).attributes("aria-expanded")).toBe("true");
    expect(w.findAll(".ss-group").map((g) => g.text())).toEqual(["Équipe", "Public"]);
    expect(labels(w)).toEqual(["annonces", "bureau", "café", "débats", "entrée"]);
    expect(w.find(".ss-hint").text()).toBe("busy");
    expect(document.activeElement).toBe(search(w).element);
    await trigger(w).trigger("click");
    expect(w.find(".ss-pop").exists()).toBe(false);
  });

  it("filters options ignoring case and accents", async () => {
    const w = setup();
    await open(w);
    await search(w).setValue("CAFE");
    expect(labels(w)).toEqual(["café"]);
    await search(w).setValue("e");
    expect(labels(w)).toEqual(["annonces", "bureau", "café", "débats", "entrée"]);
    await search(w).setValue("ur");
    expect(labels(w)).toEqual(["bureau"]);
    expect(w.findAll(".ss-group").map((g) => g.text())).toEqual(["Équipe"]);
  });

  it("keeps a whole group when its name matches", async () => {
    const w = setup();
    await open(w);
    await search(w).setValue("equipe");
    expect(labels(w)).toEqual(["annonces", "bureau"]);
  });

  it("says when nothing matches", async () => {
    const w = setup();
    await open(w);
    await search(w).setValue("zzz");
    expect(options(w)).toHaveLength(0);
    expect(w.find(".ss-empty").text()).toBe("No results.");
  });

  it("chooses an option on click, emits it and closes", async () => {
    const w = setup();
    await open(w);
    await options(w)[2]!.trigger("click");
    expect(w.emitted("update:modelValue")).toEqual([["c"]]);
    expect(w.find(".ss-pop").exists()).toBe(false);
    expect(w.find(".ss-value").text()).toBe("café");
    expect(document.activeElement).toBe(trigger(w).element);
  });

  it("ignores clicks on disabled options", async () => {
    const w = setup();
    await open(w);
    const d = options(w)[3]!;
    expect(d.attributes("aria-disabled")).toBe("true");
    await d.trigger("click");
    expect(w.emitted("update:modelValue")).toBeUndefined();
    expect(w.find(".ss-pop").exists()).toBe(true);
  });

  it("offers a none option first that emits an empty value", async () => {
    const w = setup({ modelValue: "a", none: "No channel" });
    await open(w);
    expect(labels(w)[0]).toBe("No channel");
    await options(w)[0]!.trigger("click");
    expect(w.emitted("update:modelValue")).toEqual([[""]]);
    expect(w.find(".ss-value").text()).toBe("No channel");
  });

  it("marks the chosen option as selected and starts on it", async () => {
    const w = setup({ modelValue: "c" });
    await open(w);
    expect(options(w)[2]!.attributes("aria-selected")).toBe("true");
    expect(options(w)[0]!.attributes("aria-selected")).toBe("false");
    expect(activeLabel(w)).toBe("café");
    expect(search(w).attributes("aria-activedescendant")).toBe(options(w)[2]!.attributes("id"));
  });

  describe("keyboard", () => {
    it("moves with arrows, skipping disabled options and wrapping around", async () => {
      const w = setup();
      await open(w);
      expect(activeLabel(w)).toBe("annonces");
      await key(w, "ArrowDown");
      await key(w, "ArrowDown");
      expect(activeLabel(w)).toBe("café");
      await key(w, "ArrowDown");
      expect(activeLabel(w)).toBe("entrée");
      await key(w, "ArrowDown");
      expect(activeLabel(w)).toBe("annonces");
      await key(w, "ArrowUp");
      expect(activeLabel(w)).toBe("entrée");
      await key(w, "ArrowUp");
      expect(activeLabel(w)).toBe("café");
    });

    it("jumps with Home and End", async () => {
      const w = setup();
      await open(w);
      await key(w, "End");
      expect(activeLabel(w)).toBe("entrée");
      await key(w, "Home");
      expect(activeLabel(w)).toBe("annonces");
    });

    it("chooses the active option with Enter", async () => {
      const w = setup();
      await open(w);
      await key(w, "ArrowDown");
      await key(w, "Enter");
      expect(w.emitted("update:modelValue")).toEqual([["b"]]);
      expect(w.find(".ss-pop").exists()).toBe(false);
    });

    it("chooses the first match after typing", async () => {
      const w = setup();
      await open(w);
      await search(w).setValue("ent");
      await key(w, "Enter");
      expect(w.emitted("update:modelValue")).toEqual([["e"]]);
    });

    it("does nothing on Enter when nothing matches", async () => {
      const w = setup();
      await open(w);
      await search(w).setValue("zzz");
      await key(w, "ArrowDown");
      await key(w, "Enter");
      expect(w.emitted("update:modelValue")).toBeUndefined();
    });

    it("closes with Escape and returns focus to the trigger", async () => {
      const w = setup();
      await open(w);
      await key(w, "Escape");
      expect(w.find(".ss-pop").exists()).toBe(false);
      expect(w.emitted("update:modelValue")).toBeUndefined();
      expect(document.activeElement).toBe(trigger(w).element);
    });

    it("closes with Tab without stealing focus back", async () => {
      const w = setup();
      await open(w);
      await key(w, "Tab");
      expect(w.find(".ss-pop").exists()).toBe(false);
      expect(document.activeElement).not.toBe(trigger(w).element);
    });

    it("opens from the trigger with arrows, Enter or Space", async () => {
      for (const k of ["ArrowDown", "ArrowUp", "Enter", " "]) {
        const w = setup();
        await trigger(w).trigger("keydown", { key: k });
        await nextTick();
        expect(w.find(".ss-pop").exists()).toBe(true);
        w.unmount();
      }
    });

    it("starts a search when typing a letter on the trigger", async () => {
      const w = setup();
      await trigger(w).trigger("keydown", { key: "n" });
      await nextTick();
      expect((search(w).element as HTMLInputElement).value).toBe("n");
      expect(labels(w)).toEqual(["annonces", "entrée"]);
      expect(activeLabel(w)).toBe("annonces");
    });

    it("ignores shortcuts with modifiers on the trigger", async () => {
      const w = setup();
      await trigger(w).trigger("keydown", { key: "c", ctrlKey: true });
      await nextTick();
      expect(w.find(".ss-pop").exists()).toBe(false);
    });
  });

  it("closes when clicking outside, but not inside", async () => {
    const w = setup();
    await open(w);
    search(w).element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await nextTick();
    expect(w.find(".ss-pop").exists()).toBe(true);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await nextTick();
    expect(w.find(".ss-pop").exists()).toBe(false);
  });

  it("links the combobox to the listbox for screen readers", async () => {
    const w = setup();
    await open(w);
    const list = w.find('[role="listbox"]');
    expect(search(w).attributes("aria-controls")).toBe(list.attributes("id"));
    const ids = options(w).map((o) => o.attributes("id"));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
