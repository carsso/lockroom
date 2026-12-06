import { mount } from "@vue/test-utils";
import { defineComponent, nextTick, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import { loadEmoji } from "../emoji";
import EmojiPicker from "./EmojiPicker.vue";
import RichInput from "./RichInput.vue";

function field(props: Record<string, unknown> = {}, start = "") {
  const Host = defineComponent({
    components: { RichInput },
    setup: () => ({ text: ref(start), props }),
    template: `<form><RichInput id="f" label="Field" v-model="text" v-bind="props" /></form>`,
  });
  return mount(Host, { attachTo: document.body });
}
const value = (w: ReturnType<typeof field>) => (w.vm as unknown as { text: string }).text;
const editor = (w: ReturnType<typeof field>) => w.find(".rich");

/** Types as a browser would: the DOM changes, then an input event fires. */
async function type(w: ReturnType<typeof field>, text: string) {
  editor(w).element.textContent = text;
  await editor(w).trigger("input");
}

describe("RichInput", () => {
  it("renders the bound value styled, markers kept", async () => {
    const w = field({ markdown: true }, "hi **you**");
    await nextTick();
    expect(editor(w).find("strong").text()).toBe("you");
    expect(editor(w).text()).toBe("hi **you**");
    expect(editor(w).attributes("role")).toBe("textbox");
    expect(editor(w).attributes("aria-label")).toBe("Field");
    w.unmount();
  });

  it("turns a closed shortcode into its emoji while typing", async () => {
    await loadEmoji();
    const w = field({ markdown: true });
    await type(w, "party :circus_tent: time");
    expect(value(w)).toBe("party 🎪 time");
    expect(editor(w).text()).toBe("party 🎪 time");
    w.unmount();
  });

  it("keeps a single line on one line", async () => {
    const w = field();
    await type(w, "a\nb");
    expect(value(w)).toBe("a b");
    w.unmount();
  });

  it("refuses to grow past maxlength", async () => {
    const w = field({ maxlength: 5 }, "abcd");
    await nextTick();
    await type(w, "abcdef");
    expect(value(w)).toBe("abcd");
    w.unmount();
  });

  it("follows the hidden field, which keeps id, required and maxlength", async () => {
    const w = field({ required: true, maxlength: 80 });
    const proxy = w.find("input#f");
    expect(proxy.attributes("maxlength")).toBe("80");
    expect(proxy.attributes("required")).toBeDefined();
    await proxy.setValue("**new**");
    expect(value(w)).toBe("**new**");
    expect(editor(w).text()).toBe("**new**");
    w.unmount();
  });

  it("uses a textarea as hidden field when multiline", () => {
    const w = field({ multiline: true });
    expect(w.find("textarea#f").exists()).toBe(true);
    w.unmount();
  });

  it("inserts the picked emoji, server emoji drawn as images", async () => {
    const w = field({ markdown: true, emojis: [{ id: "42", name: "blob", animated: false }] }, "hi ");
    await nextTick();
    w.findComponent(EmojiPicker).vm.$emit("pick", "<:blob:42>");
    await nextTick();
    expect(value(w)).toBe("hi <:blob:42>");
    expect(editor(w).find("img").attributes("src")).toBe("https://cdn.discordapp.com/emojis/42.webp?size=48");
    w.unmount();
  });

  it("undoes and redoes with the keyboard", async () => {
    vi.useFakeTimers();
    const w = field({}, "");
    await type(w, "one");
    vi.advanceTimersByTime(1000);
    await type(w, "one two");
    await editor(w).trigger("keydown", { key: "z", ctrlKey: true });
    expect(value(w)).toBe("one");
    await editor(w).trigger("keydown", { key: "z", ctrlKey: true, shiftKey: true });
    expect(value(w)).toBe("one two");
    vi.useRealTimers();
    w.unmount();
  });

  it("deletes a selection that starts on a server emoji", async () => {
    const w = field({ markdown: true, emojis: [] }, "<:blob:42>abc");
    await nextTick();
    const el = editor(w).element as HTMLElement;
    el.focus();
    document.getSelection()!.setBaseAndExtent(el, 0, el, el.childNodes.length);
    const e = new InputEvent("beforeinput", { inputType: "deleteContentBackward", cancelable: true });
    el.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(value(w)).toBe("");
    w.unmount();
  });

  it("removes a server emoji whole with one Backspace", async () => {
    const w = field({ markdown: true, emojis: [] }, "ab<:blob:42>");
    await nextTick();
    const el = editor(w).element as HTMLElement;
    el.focus();
    document.getSelection()!.collapse(el, el.childNodes.length);
    el.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteContentBackward", cancelable: true }));
    expect(value(w)).toBe("ab");
    w.unmount();
  });
});
