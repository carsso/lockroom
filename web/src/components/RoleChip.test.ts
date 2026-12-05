import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { role } from "../../test/helpers";
import { setLang } from "../i18n";
import RoleChip from "./RoleChip.vue";

const colorOf = (w: ReturnType<typeof mount>) => (w.element as HTMLElement).style.getPropertyValue("--c");

describe("RoleChip", () => {
  it("shows the role name in its color", () => {
    const w = mount(RoleChip, { props: { role: role({ name: "Staff", color: 0x00ff }) } });
    expect(w.text()).toBe("Staff");
    expect(colorOf(w)).toBe("#0000ff");
  });

  it("uses the muted color for a role without color", () => {
    expect(colorOf(mount(RoleChip, { props: { role: role({ color: 0 }) } }))).toBe("var(--muted)");
  });

  it("says the role was deleted when it is missing, or shows the fallback", () => {
    expect(mount(RoleChip).text()).toBe("deleted role");
    expect(mount(RoleChip, { props: { fallback: "@everyone" } }).text()).toBe("@everyone");
    setLang("fr");
    expect(mount(RoleChip).text()).toBe("rôle supprimé");
  });
});
