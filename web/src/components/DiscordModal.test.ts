import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { setLang } from "../i18n";
import DiscordModal from "./DiscordModal.vue";

describe("DiscordModal", () => {
  it("mimics the code window with the button label as title", () => {
    const w = mount(DiscordModal, { props: { title: "Team", caseSensitive: false } });
    expect(w.find(".modal-head").text()).toContain("Team");
    expect(w.find(".desc").text()).toBe("Case and accents are ignored.");
    expect(w.find(".submit").text()).toBe("Submit");
    expect(w.find(".cancel").text()).toBe("Cancel");
  });

  it("says when case matters", () => {
    const w = mount(DiscordModal, { props: { title: "Team", caseSensitive: true } });
    expect(w.find(".desc").text()).toBe("Case and accents matter.");
  });

  it("follows the server language over the UI language", () => {
    const w = mount(DiscordModal, { props: { title: "Team", caseSensitive: true, lang: "fr" } });
    expect(w.find(".desc").text()).toBe("Majuscules et accents comptent.");
    expect(w.find(".submit").text()).toBe("Envoyer");
  });

  it("falls back to the UI language", () => {
    setLang("fr");
    const w = mount(DiscordModal, { props: { title: "Team", caseSensitive: false } });
    expect(w.find(".cancel").text()).toBe("Annuler");
  });
});
