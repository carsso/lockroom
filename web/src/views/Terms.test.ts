import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { json, mockFetch, settle, testRouter } from "../../test/helpers";
import { session } from "../api";
import { setLang } from "../i18n";
import Terms from "./Terms.vue";

async function render(reply: Response) {
  const fn = mockFetch({ "GET /api/legal": reply });
  const router = testRouter();
  await router.push("/terms");
  const w = mount(Terms, { global: { plugins: [router] } });
  await settle();
  return { w, fn };
}

const info = { publisher: null, contact: "privacy@example.test", hostName: null, hostAddress: null, hostPhone: null };
const mailtos = (w: Awaited<ReturnType<typeof render>>["w"]) => w.findAll('a[href^="mailto:"]').map((a) => a.attributes("href"));

describe("Terms", () => {
  it("shows the terms with the contact from the legal details", async () => {
    const { w, fn } = await render(json(info));
    expect(fn).toHaveBeenCalledWith("/api/legal");
    expect(w.find("h1").text()).toBe("Terms of use");
    expect(w.findAll("h2")).toHaveLength(12);
    expect(mailtos(w)).toEqual(["mailto:privacy@example.test", "mailto:privacy@example.test"]);
    expect(w.find('a[href="/legal"]').exists()).toBe(true);
  });

  it("still shows the terms when the details can't be loaded", async () => {
    const { w } = await render(new Response("", { status: 500 }));
    expect(w.findAll("h2")).toHaveLength(12);
    expect(mailtos(w)).toEqual([]);
    expect(w.text()).toContain("to the contact given in the legal notice");
  });

  it("switches to French", async () => {
    setLang("fr");
    const { w } = await render(json(info));
    expect(w.find("h1").text()).toBe("Conditions d'utilisation");
    expect(w.text()).toContain("soumises au droit français");
    expect(w.text()).not.toContain("Governing law");
    expect(mailtos(w)).toHaveLength(2);
  });

  it("shows the brand and language switch only to signed-out visitors", async () => {
    expect((await render(json(info))).w.find(".brand-row").exists()).toBe(true);
    session.me = { user: { id: "1", username: "u", avatar: null }, owner: false, csrf: "x" };
    expect((await render(json(info))).w.find(".brand-row").exists()).toBe(false);
  });
});
