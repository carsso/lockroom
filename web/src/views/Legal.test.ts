import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { json, mockFetch, settle, testRouter } from "../../test/helpers";
import { session } from "../api";
import { setLang } from "../i18n";
import Legal from "./Legal.vue";

const full = {
  publisher: null,
  contact: "privacy@example.test",
  hostName: "Example Host SAS",
  hostAddress: "1 rue de l'Exemple, 75000 Paris",
  hostPhone: "+33 1 00 00 00 00",
};

async function render(info: unknown) {
  const fn = mockFetch({ "GET /api/legal": info instanceof Response ? info : json(info) });
  const router = testRouter();
  await router.push("/legal");
  const w = mount(Legal, { global: { plugins: [router] } });
  await settle();
  return { w, fn };
}

const mailtos = (w: Awaited<ReturnType<typeof render>>["w"]) => w.findAll('a[href^="mailto:"]').map((a) => a.attributes("href"));

describe("Legal", () => {
  it("fetches the publisher and host details", async () => {
    const { fn } = await render(full);
    expect(fn).toHaveBeenCalledWith("/api/legal");
  });

  it("describes an anonymous publisher when none is set", async () => {
    const { w } = await render(full);
    expect(w.text()).toContain("published by a private individual");
    expect(w.text()).toContain("chose to stay anonymous");
  });

  it("names the publisher when set", async () => {
    const { w } = await render({ ...full, publisher: "Example Org" });
    expect(w.text()).toContain("This site is published by Example Org, who is also its publication director.");
    expect(w.text()).not.toContain("private individual");
  });

  it("shows the host block with address and phone", async () => {
    const { w } = await render(full);
    const host = w.findAll("h3").find((h) => h.text() === "Host")!.element.nextElementSibling!;
    expect(host.textContent).toContain("Example Host SAS");
    expect(host.textContent).toContain("1 rue de l'Exemple, 75000 Paris");
    expect(host.textContent).toContain("Phone: +33 1 00 00 00 00");
  });

  it("leaves out missing host lines", async () => {
    const { w } = await render({ ...full, hostAddress: null, hostPhone: null });
    const host = w.findAll("h3").find((h) => h.text() === "Host")!.element.nextElementSibling!;
    expect(host.textContent!.trim()).toBe("Example Host SAS");
  });

  it("links the contact address with mailto, in the notice and the rights section", async () => {
    const { w } = await render(full);
    expect(mailtos(w)).toEqual(["mailto:privacy@example.test", "mailto:privacy@example.test"]);
    expect(w.find(".notice").exists()).toBe(false);
  });

  it.each([
    ["contact", { contact: null }],
    ["host", { hostName: null, hostAddress: null, hostPhone: null }],
  ])("flags the page as incomplete without %s", async (_, over) => {
    const { w } = await render({ ...full, ...over });
    expect(w.find(".notice").text()).toBe("The operator of this instance hasn't filled in all of the details below yet.");
  });

  it("drops the contact links and says when the host is missing", async () => {
    const { w } = await render({ publisher: null, contact: null, hostName: null, hostAddress: null, hostPhone: null });
    expect(mailtos(w)).toEqual([]);
    expect(w.text()).toContain("Not provided.");
    expect(w.text()).toContain("GDPR articles 16, 18 and 21). You will get an answer");
  });

  it("switches to French", async () => {
    setLang("fr");
    const { w } = await render(full);
    expect(w.find("h1").text()).toBe("Mentions légales et confidentialité");
    expect(w.text()).toContain("Ce site est édité par un particulier");
    expect(w.text()).toContain("Hébergeur");
    expect(w.text()).toContain("Téléphone : +33 1 00 00 00 00");
    expect(w.text()).not.toContain("Legal notice");
    expect(mailtos(w)).toHaveLength(2);
  });

  it("names the publisher in French", async () => {
    setLang("fr");
    const { w } = await render({ ...full, publisher: "Example Org" });
    expect(w.text()).toContain("Ce site est édité par Example Org, qui en est aussi le directeur de la publication.");
  });

  it("follows a language change without reloading", async () => {
    const { w, fn } = await render(full);
    setLang("fr");
    await settle();
    expect(w.text()).toContain("Mentions légales");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("says when the details could not be loaded", async () => {
    const { w } = await render(new Response("", { status: 500 }));
    expect(w.find(".notice-danger").text()).toBe("Couldn't load the publisher and host details.");
    expect(w.find("section").exists()).toBe(false);
  });

  it("shows the brand and language switch only to signed-out visitors", async () => {
    expect((await render(full)).w.find(".brand-row").exists()).toBe(true);
    session.me = { user: { id: "1", username: "u", avatar: null }, owner: false, csrf: "x" };
    expect((await render(full)).w.find(".brand-row").exists()).toBe(false);
  });

  describe("last updated date", () => {
    const tz = process.env.TZ;
    afterEach(() => {
      process.env.TZ = tz;
    });

    it.each(["UTC", "America/Los_Angeles", "Pacific/Kiritimati"])("is the same day in %s", async (zone) => {
      process.env.TZ = zone;
      const { w } = await render(full);
      expect(w.find("p.faint").text()).toBe("Last updated December 5, 2026");
    });
  });
});
