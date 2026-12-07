import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";
import { mockFetch, settle, testRouter } from "../test/helpers";
import App from "./App.vue";
import { session } from "./api";
import { lang } from "./i18n";
import { toast } from "./toast";

const me = { user: { id: "80351110224678912", username: "tester", avatar: "abc" }, owner: false, csrf: "tok" };
const Page = defineComponent({ render: () => h("p", { class: "page" }, "page content") });

async function render(path = "/") {
  const router = testRouter([{ path: "/", component: Page }]);
  await router.push(path);
  const w = mount(App, { global: { plugins: [router], stubs: { transition: false, "transition-group": false } } });
  await settle();
  return { w, router };
}

const menuButton = (w: Awaited<ReturnType<typeof render>>["w"]) => w.find("button.user-btn");

describe("App", () => {
  it("shows only the page and footer when signed out", async () => {
    const { w } = await render();
    expect(w.find("header.topbar").exists()).toBe(false);
    expect(w.find("main .page").text()).toBe("page content");
    expect(w.find('footer a[href="/legal"]').text()).toBe("Legal notice and privacy");
    expect(w.find('footer a[href="/terms"]').text()).toBe("Terms of use");
    expect(w.find('footer a[href="https://github.com/carsso/lockroom"]').text()).toBe("Source code on GitHub");
  });

  it("shows the user with their avatar when signed in", async () => {
    session.me = me;
    const { w } = await render();
    expect(menuButton(w).text()).toBe("tester");
    expect(menuButton(w).find("img").attributes("src")).toBe("https://cdn.discordapp.com/avatars/80351110224678912/abc.png?size=64");
    expect(w.find('a[aria-label="Home"]').attributes("href")).toBe("/");
    expect(w.find('a[href="/admin"]').exists()).toBe(false);
  });

  it("links to the overview for the bot owner", async () => {
    session.me = { ...me, owner: true };
    const { w } = await render();
    expect(w.find('a[href="/admin"]').text()).toBe("Overview");
  });

  it("opens the user menu, which closes on any click inside", async () => {
    session.me = me;
    const { w, router } = await render();
    expect(w.find(".user-menu").exists()).toBe(false);
    await menuButton(w).trigger("click");
    expect(menuButton(w).attributes("aria-expanded")).toBe("true");
    const link = w.find('.user-menu a[href="/me"]');
    expect(link.text()).toBe("My data");
    await link.trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/me");
    expect(w.find(".user-menu").exists()).toBe(false);
  });

  it("logs out from the menu", async () => {
    session.me = me;
    const loc = { pathname: "/", search: "", hash: "", href: "" };
    vi.stubGlobal("location", loc);
    const fn = mockFetch({ "POST /auth/logout": {} });
    const { w } = await render();
    await menuButton(w).trigger("click");
    await w.findAll(".user-menu button").find((b) => b.text() === "Log out")!.trigger("click");
    await settle();
    expect(fn).toHaveBeenCalledWith("/auth/logout", { method: "POST" });
    expect(session.me).toBeNull();
    expect(loc.href).toBe("/login");
  });

  it("switches the language from the top bar", async () => {
    session.me = me;
    const { w } = await render();
    await w.findAll(".lang button").find((b) => b.text() === "FR")!.trigger("click");
    expect(lang.value).toBe("fr");
    expect(w.find('footer a[href="/legal"]').text()).toBe("Mentions légales et confidentialité");
  });

  it("lists toasts with their kind and fix link", async () => {
    const { w } = await render();
    toast("Saved.");
    toast("Missing permission", "error", { url: "https://discord.example.test/fix", label: "Fix it" });
    await nextTick();
    const items = w.findAll(".toasts .toast");
    expect(items.map((t) => t.classes().includes("error"))).toEqual([false, true]);
    expect(items[0]!.text()).toBe("✓Saved.");
    expect(items[1]!.text()).toContain("!Missing permission");
    const a = items[1]!.find("a");
    expect(a.attributes()).toMatchObject({ href: "https://discord.example.test/fix", target: "_blank", rel: "noopener" });
    expect(a.text()).toBe("Fix it");
  });
});
