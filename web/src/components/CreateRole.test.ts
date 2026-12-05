import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { bodyOf, guildDetail, json, mockFetch, role, settle } from "../../test/helpers";
import { toasts } from "../toast";
import CreateRole from "./CreateRole.vue";

describe("CreateRole", () => {
  it("adds the role to the server's list, sorted by position, and closes", async () => {
    const d = guildDetail({ roles: [role({ id: "r1", name: "Top", position: 5 }), role({ id: "r0", name: "Low", position: 0 })] });
    const fn = mockFetch({ [`POST /api/guilds/${d.guild.id}/roles`]: { role: { id: "r9", name: "Club", color: 0, position: 1, assignable: true } } });
    const w = mount(CreateRole, { props: { d, suggest: "Club" }, attachTo: document.body });
    await w.find(".new-role").trigger("click");
    const dialog = w.find("dialog").element as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    await w.findAll("dialog button").at(-1)!.trigger("click");
    await settle();
    expect(bodyOf(fn, "POST", `/api/guilds/${d.guild.id}/roles`)).toEqual({ name: "Club" });
    expect(d.roles.map((r) => r.id)).toEqual(["r1", "r9", "r0"]);
    expect(w.emitted("created")![0]).toEqual([expect.objectContaining({ id: "r9" })]);
    expect(dialog.open).toBe(false);
    w.unmount();
  });

  it("can't create a nameless role, and stays open on an error", async () => {
    const d = guildDetail();
    mockFetch({ [`POST /api/guilds/${d.guild.id}/roles`]: () => Promise.resolve(json({ error: "Missing Manage Roles" }, 400)) });
    const w = mount(CreateRole, { props: { d, suggest: "" }, attachTo: document.body });
    await w.find(".new-role").trigger("click");
    const create = w.findAll("dialog button").at(-1)!;
    expect(create.attributes("disabled")).toBeDefined();
    await w.find("dialog input").setValue("Club");
    await w.find("dialog input").trigger("keydown", { key: "Enter" });
    await settle();
    expect(toasts.at(-1)).toMatchObject({ kind: "error", text: "Missing Manage Roles" });
    expect((w.find("dialog").element as HTMLDialogElement).open).toBe(true);
    expect(w.emitted("created")).toBeUndefined();
    w.unmount();
  });
});
