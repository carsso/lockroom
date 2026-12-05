import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n";
import ConfirmButton from "./ConfirmButton.vue";

describe("ConfirmButton", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks for a second click before confirming", async () => {
    const w = mount(ConfirmButton, { props: { label: "Delete" } });
    expect(w.text()).toBe("Delete");
    await w.trigger("click");
    expect(w.text()).toBe("Sure? Click again");
    expect(w.emitted("confirm")).toBeUndefined();
    await w.trigger("click");
    expect(w.emitted("confirm")).toHaveLength(1);
    expect(w.text()).toBe("Delete");
  });

  it("uses a custom confirm label, and the translated default", async () => {
    const w = mount(ConfirmButton, { props: { label: "Erase", confirm: "Really?" } });
    await w.trigger("click");
    expect(w.text()).toBe("Really?");
    setLang("fr");
    const fr = mount(ConfirmButton, { props: { label: "Effacer" } });
    await fr.trigger("click");
    expect(fr.text()).toBe("Sûr ? Clique encore");
  });

  it("disarms by itself after 3.5 s", async () => {
    const w = mount(ConfirmButton, { props: { label: "Delete" } });
    await w.trigger("click");
    vi.advanceTimersByTime(3499);
    await w.vm.$nextTick();
    expect(w.text()).toBe("Sure? Click again");
    vi.advanceTimersByTime(1);
    await w.vm.$nextTick();
    expect(w.text()).toBe("Delete");
    await w.trigger("click");
    expect(w.emitted("confirm")).toBeUndefined();
  });

  it("does not let the first timer disarm a later arming", async () => {
    const w = mount(ConfirmButton, { props: { label: "Delete" } });
    await w.trigger("click");
    await w.trigger("click");
    vi.advanceTimersByTime(3000);
    await w.trigger("click");
    vi.advanceTimersByTime(1000);
    await w.vm.$nextTick();
    expect(w.text()).toBe("Sure? Click again");
  });

  it("is disabled and shows an ellipsis while busy", async () => {
    const w = mount(ConfirmButton, { props: { label: "Delete", busy: true } });
    expect(w.text()).toBe("…");
    expect(w.attributes("disabled")).toBeDefined();
    (w.element as HTMLButtonElement).click();
    await w.setProps({ busy: false });
    expect(w.text()).toBe("Delete");
  });

  it("ignores clicks while busy even if the button is clicked programmatically", async () => {
    const w = mount(ConfirmButton, { props: { label: "Delete", busy: true } });
    await w.trigger("click");
    await w.trigger("click");
    expect(w.emitted("confirm")).toBeUndefined();
  });

  it("is a non-submitting button styled as danger on demand", () => {
    const w = mount(ConfirmButton, { props: { label: "x", danger: true } });
    expect(w.attributes("type")).toBe("button");
    expect(w.classes()).toContain("btn-danger");
    expect(mount(ConfirmButton, { props: { label: "x" } }).classes()).not.toContain("btn-danger");
  });

  it("clears its timer on unmount", async () => {
    const w = mount(ConfirmButton, { props: { label: "x" } });
    await w.trigger("click");
    w.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
