import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadJson } from "./download";

describe("downloadJson", () => {
  let blobs: Blob[];
  let clicked: HTMLAnchorElement[];

  beforeEach(() => {
    vi.useFakeTimers();
    blobs = [];
    clicked = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
      blobs.push(b as Blob);
      return "blob:test/1";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("clicks a link to a pretty-printed JSON blob with the filename", async () => {
    const data = { a: 1, list: ["x", "<y>"] };
    downloadJson("export.json", data);
    expect(clicked).toHaveLength(1);
    expect(clicked[0]!.download).toBe("export.json");
    expect(clicked[0]!.href).toBe("blob:test/1");
    expect(blobs[0]!.type).toBe("application/json");
    const text = await blobs[0]!.text();
    expect(text).toBe(JSON.stringify(data, null, 2));
    expect(JSON.parse(text)).toEqual(data);
  });

  it("does not leave the link in the page", () => {
    downloadJson("x.json", {});
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });

  it("revokes the object URL after a delay, not before", () => {
    downloadJson("x.json", {});
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });
});
