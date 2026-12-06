import { mount } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import EmojiPicker from "./EmojiPicker.vue";

const server = [{ id: "42", name: "partyblob", animated: true }];

/** A text field bound with v-model, as the forms use it, next to its picker. */
function field(props: { start?: string } = {}) {
  const Host = defineComponent({
    components: { EmojiPicker },
    setup: () => ({ text: ref(props.start ?? ""), emojis: server }),
    template: `<div><input id="f" v-model="text" /><EmojiPicker for="f" :emojis="emojis" /></div>`,
  });
  return mount(Host, { attachTo: document.body });
}

async function openPicker(w: ReturnType<typeof field>) {
  await w.find(".emoji-trigger").trigger("click");
  // The emoji list is a lazy chunk: wait until the standard groups render.
  await vi.waitFor(() => expect(w.findAll("dialog h2").length).toBeGreaterThan(1));
}

const cells = (w: ReturnType<typeof field>) => w.findAll("dialog .cell");

describe("EmojiPicker", () => {
  it("lists the server's emoji first, then the standard groups", async () => {
    const w = field();
    await openPicker(w);
    expect((w.find("dialog").element as HTMLDialogElement).open).toBe(true);
    const headings = w.findAll("dialog h2").map((h) => h.text());
    expect(headings.slice(0, 3)).toEqual(["This server", "Smileys", "People"]);
    expect(cells(w)[0]!.find("img").attributes("src")).toBe("https://cdn.discordapp.com/emojis/42.gif?size=48");
    w.unmount();
  });

  it("searches by name and keyword, colons allowed", async () => {
    const w = field();
    await openPicker(w);
    await w.find("dialog input").setValue(":circus_tent:");
    expect(cells(w).map((c) => c.text())).toEqual(["🎪"]);
    await w.find("dialog input").setValue("party");
    expect(cells(w)[0]!.attributes("title")).toBe(":partyblob:");
    expect(cells(w).map((c) => c.text())).toContain("🎉");
    await w.find("dialog input").setValue("zzzz");
    expect(w.find("dialog .none").text()).toBe("No emoji found.");
    w.unmount();
  });

  it("inserts at the cursor, updates the bound value and closes", async () => {
    const w = field({ start: "Hello world" });
    const input = w.find("#f").element as HTMLInputElement;
    input.setSelectionRange(5, 5);
    await openPicker(w);
    await w.find("dialog input").setValue("wave");
    await cells(w)[0]!.trigger("click");
    expect((w.vm as unknown as { text: string }).text).toBe("Hello👋 world");
    expect((w.find("dialog").element as HTMLDialogElement).open).toBe(false);
    w.unmount();
  });

  it("emits the pick, custom emoji written <a:name:id>", async () => {
    const w = field();
    await openPicker(w);
    await cells(w)[0]!.trigger("click");
    expect(w.findComponent(EmojiPicker).emitted("pick")).toEqual([["<a:partyblob:42>"]]);
    w.unmount();
  });
});
