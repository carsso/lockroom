import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, deferred, json, mockFetch, settle } from "../../test/helpers";
import { downloadJson } from "../download";
import { toasts } from "../toast";
import GuildData from "./GuildData.vue";
import ConfirmButton from "./ConfirmButton.vue";

vi.mock("../download", () => ({ downloadJson: vi.fn() }));

const props = { guildId: "100", botPresent: true };
const downloadBtn = (w: ReturnType<typeof mount>) => w.findAll("button").find((b) => b.text() === "Download")!;

describe("GuildData", () => {
  beforeEach(() => vi.mocked(downloadJson).mockClear());

  it("downloads the export as JSON", async () => {
    const data = { guild: { id: "100" }, panels: [] };
    const fn = mockFetch({ "GET /api/guilds/100/export": data });
    const w = mount(GuildData, { props });
    await downloadBtn(w).trigger("click");
    await settle();
    expect(calls(fn)).toEqual([["GET", "/api/guilds/100/export"]]);
    expect(downloadJson).toHaveBeenCalledWith("lockroom-server-100.json", data);
  });

  it("disables the download button while exporting", async () => {
    const reply = deferred<Response>();
    mockFetch({ "GET /api/guilds/100/export": () => reply.promise });
    const w = mount(GuildData, { props });
    const btn = w.findAll("button")[0]!;
    await btn.trigger("click");
    expect(btn.text()).toBe("…");
    expect(btn.attributes("disabled")).toBeDefined();
    reply.resolve(json({}));
    await settle();
    expect(btn.text()).toBe("Download");
    expect(btn.attributes("disabled")).toBeUndefined();
  });

  it("toasts an export error and downloads nothing", async () => {
    mockFetch({ "GET /api/guilds/100/export": json({ error: "Forbidden" }, 403) });
    const w = mount(GuildData, { props });
    await downloadBtn(w).trigger("click");
    await settle();
    expect(downloadJson).not.toHaveBeenCalled();
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Forbidden" });
  });

  it("erases after confirmation with DELETE and emits erased", async () => {
    const fn = mockFetch({ "DELETE /api/guilds/100/data": {} });
    const w = mount(GuildData, { props });
    const erase = w.findComponent(ConfirmButton);
    await erase.trigger("click");
    expect(fn).not.toHaveBeenCalled();
    await erase.trigger("click");
    await settle();
    expect(calls(fn)).toEqual([["DELETE", "/api/guilds/100/data"]]);
    expect(w.emitted("erased")).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ kind: "success", text: "The server's data was deleted." });
  });

  it("does not emit erased when the erase fails", async () => {
    mockFetch({ "DELETE /api/guilds/100/data": json({ error: "Owner only" }, 403) });
    const w = mount(GuildData, { props });
    const erase = w.findComponent(ConfirmButton);
    await erase.trigger("click");
    await erase.trigger("click");
    await settle();
    expect(w.emitted("erased")).toBeUndefined();
    expect(toasts[0]).toMatchObject({ kind: "error", text: "Owner only" });
    expect(erase.attributes("disabled")).toBeUndefined();
  });

  it("hides the erase button and explains why when canErase is false", () => {
    const w = mount(GuildData, { props: { ...props, canErase: false } });
    expect(w.findComponent(ConfirmButton).exists()).toBe(false);
    expect(w.text()).toContain("Only the server owner or an administrator can delete it.");
  });

  it("shows the erase button when canErase is true or left out", () => {
    expect(mount(GuildData, { props }).findComponent(ConfirmButton).exists()).toBe(true);
    expect(mount(GuildData, { props: { ...props, canErase: true } }).findComponent(ConfirmButton).exists()).toBe(true);
  });

  it("adapts the erase help to whether the bot is still there", () => {
    expect(mount(GuildData, { props }).text()).toContain("Deletes the panels from Discord");
    const left = mount(GuildData, { props: { ...props, botPresent: false } }).text();
    expect(left).toContain("Erases everything Lockroom still keeps for this server.");
    expect(left).not.toContain("Deletes the panels from Discord");
  });
});
