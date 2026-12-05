import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { reloadOnReturn } from "./invite";

function setup() {
  const reload = vi.fn();
  let invited!: () => unknown;
  const w = mount(
    defineComponent({
      setup() {
        invited = reloadOnReturn(reload);
        return () => h("div");
      },
    }),
  );
  return { reload, invited, w };
}

let visibility: DocumentVisibilityState = "visible";

describe("reloadOnReturn", () => {
  beforeEach(() => {
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  });

  it("does nothing on focus until an invite link was opened", () => {
    const { reload } = setup();
    window.dispatchEvent(new Event("focus"));
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads once when the user comes back to the tab", () => {
    const { reload, invited } = setup();
    invited();
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("waits for the tab to be visible again", () => {
    const { reload, invited } = setup();
    invited();
    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(reload).not.toHaveBeenCalled();
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("stops listening once unmounted", () => {
    const { reload, invited, w } = setup();
    invited();
    w.unmount();
    window.dispatchEvent(new Event("focus"));
    expect(reload).not.toHaveBeenCalled();
  });
});
