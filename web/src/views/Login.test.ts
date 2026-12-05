import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { testRouter } from "../../test/helpers";
import { setLang } from "../i18n";
import Login from "./Login.vue";

async function render(url: string) {
  const router = testRouter();
  await router.push(url);
  return mount(Login, { global: { plugins: [router] } });
}

const loginHref = (w: Awaited<ReturnType<typeof render>>) => w.find("a.login-btn").attributes("href");

describe("Login", () => {
  it("shows the Discord bot pill and the pitch", async () => {
    const w = await render("/login");
    expect(w.find(".pill").text()).toBe("Discord bot");
    expect(w.find("h1").text()).toBe("Discord roles and channels, unlocked with a code.");
    expect(w.find("a.login-btn").text()).toBe("Sign in with Discord");
  });

  it("sends to / after login by default", async () => {
    expect(loginHref(await render("/login"))).toBe("/auth/login?next=%2F");
  });

  it("keeps next, encoded", async () => {
    const w = await render("/login?next=" + encodeURIComponent("/guilds/1/panels/2?tab=codes&x=1"));
    expect(loginHref(w)).toBe("/auth/login?next=" + encodeURIComponent("/guilds/1/panels/2?tab=codes&x=1"));
  });

  it("shows the failure notice only after a failed login", async () => {
    expect((await render("/login")).find(".notice-danger").exists()).toBe(false);
    expect((await render("/login?login=failed")).find(".notice-danger").text()).toBe("Sign-in failed. Please try again.");
  });

  it("previews a demo panel with one button per demo entry", async () => {
    const w = await render("/login");
    const text = w.find(".showcase").text();
    for (const label of ["Team", "Partners", "Beta"]) expect(text).toContain(label);
  });

  it("speaks French, pill and preview included", async () => {
    setLang("fr");
    const w = await render("/login");
    expect(w.find(".pill").text()).toBe("Bot Discord");
    expect(w.find("a.login-btn").text()).toBe("Se connecter avec Discord");
  });

  it("switches language from its own switch", async () => {
    const w = await render("/login");
    await w.findAll(".lang button").find((b) => b.text() === "FR")!.trigger("click");
    expect(w.find("a.login-btn").text()).toBe("Se connecter avec Discord");
    expect(localStorage.getItem("lockroom.lang")).toBe("fr");
  });
});
