import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { toast, toastError, toasts } from "./toast";

describe("toast", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("adds toasts with unique ids", () => {
    toast("a");
    toast("b", "error");
    expect(toasts.map((x) => [x.text, x.kind])).toEqual([
      ["a", "success"],
      ["b", "error"],
    ]);
    expect(toasts[0]!.id).not.toBe(toasts[1]!.id);
  });

  it("dismisses success after 3.5 s, errors after 6 s, toasts with a link after 12 s", () => {
    toast("ok");
    toast("bad", "error");
    toast("fix", "error", { url: "https://x.test", label: "Fix" });
    vi.advanceTimersByTime(3500);
    expect(toasts.map((x) => x.text)).toEqual(["bad", "fix"]);
    vi.advanceTimersByTime(2500);
    expect(toasts.map((x) => x.text)).toEqual(["fix"]);
    vi.advanceTimersByTime(6000);
    expect(toasts).toHaveLength(0);
  });

  it("toastError shows the message and the fix link of an ApiError", () => {
    const fix = { url: "https://x.test", label: "Re-invite" };
    toastError(new ApiError(403, "Missing permission", fix));
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Missing permission", link: fix });
  });

  it("toastError accepts non-errors", () => {
    toastError("plain");
    expect(toasts[0]).toMatchObject({ kind: "error", text: "plain", link: undefined });
  });
});
