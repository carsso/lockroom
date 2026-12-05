import { nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { discordText, lang, LANGS, setLang, t, type Messages } from "./i18n";

const tree = (l: "en" | "fr"): Messages => {
  setLang(l);
  return t.value;
};

type Node = string | ((...args: never[]) => string) | Node[] | { [k: string]: Node };

/** Calls a message function with numbers, or strings if numbers make it throw. */
function sample(fn: (...args: unknown[]) => unknown): unknown[] {
  const out: unknown[] = [];
  for (const n of [0, 1, 2, 5]) {
    let args: unknown[] = Array.from({ length: fn.length }, () => n);
    try {
      out.push(fn(...args));
    } catch {
      args = Array.from({ length: fn.length }, () => `x${n}`);
      out.push(fn(...args));
    }
  }
  return out;
}

/** Walks two message trees side by side and reports every mismatch. */
function compare(a: Node, b: Node, path: string, problems: string[]) {
  const kind = (x: unknown) => (Array.isArray(x) ? "array" : typeof x);
  if (kind(a) !== kind(b)) return problems.push(`${path}: ${kind(a)} vs ${kind(b)}`);
  if (typeof a === "string") {
    if (!a.trim()) problems.push(`${path}: empty en`);
    if (!(b as string).trim()) problems.push(`${path}: empty fr`);
  } else if (typeof a === "function") {
    const fb = b as typeof a;
    if (a.length !== fb.length) problems.push(`${path}: arity ${a.length} vs ${fb.length}`);
    for (const [l, f] of [["en", a], ["fr", fb]] as const) {
      for (const r of sample(f as never)) {
        if (typeof r !== "string" || !r.trim()) problems.push(`${path} (${l}): returned ${JSON.stringify(r)}`);
        else if (/undefined|NaN|\[object/.test(r)) problems.push(`${path} (${l}): ${r}`);
      }
    }
  } else if (Array.isArray(a)) {
    const bb = b as Node[];
    if (a.length !== bb.length) return problems.push(`${path}: length ${a.length} vs ${bb.length}`);
    a.forEach((x, i) => compare(x, bb[i]!, `${path}[${i}]`, problems));
  } else {
    const bo = b as Record<string, Node>;
    const ka = Object.keys(a).sort();
    const kb = Object.keys(bo).sort();
    for (const k of ka) if (!(k in bo)) problems.push(`${path}.${k}: missing in fr`);
    for (const k of kb) if (!(k in a)) problems.push(`${path}.${k}: missing in en`);
    for (const k of ka) if (k in bo) compare(a[k]!, bo[k]!, `${path}.${k}`, problems);
  }
}

describe("message trees", () => {
  it("en and fr have the same keys, kinds, array lengths and arities", () => {
    const problems: string[] = [];
    compare(tree("en") as unknown as Node, tree("fr") as unknown as Node, "t", problems);
    expect(problems).toEqual([]);
  });

  it("Discord strings have the same shape in both languages", () => {
    const problems: string[] = [];
    compare(discordText("en") as unknown as Node, discordText("fr") as unknown as Node, "discord", problems);
    expect(problems).toEqual([]);
  });

  it("the trees actually differ between languages", () => {
    expect(tree("en").common.save).toBe("Save");
    expect(tree("fr").common.save).toBe("Enregistrer");
    expect(discordText("fr").submit).not.toBe(discordText("en").submit);
  });

  it("names every event kind in both languages", () => {
    for (const l of LANGS) {
      const events = tree(l).button.events;
      for (const k of ["unlock", "fail", "cooldown", "release", "revoke"] as const) expect(events[k]).toBeTruthy();
    }
  });

  it("pluralizes", () => {
    const en = tree("en");
    expect(en.home.buttonCount(0)).toBe("No button");
    expect(en.home.buttonCount(1)).toBe("1 button");
    expect(en.home.buttonCount(3)).toBe("3 buttons");
    const fr = tree("fr");
    expect(fr.admin.panels(1)).toBe("1 panneau");
    expect(fr.admin.panels(2)).toBe("2 panneaux");
  });

  it("t follows the current language", () => {
    setLang("fr");
    expect(t.value.nav.logout).toBe(tree("fr").nav.logout);
    setLang("en");
    expect(t.value.nav.logout).toBe("Log out");
  });
});

describe("language detection and persistence", () => {
  afterEach(() => {
    vi.resetModules();
  });

  async function fresh() {
    vi.resetModules();
    return import("./i18n");
  }

  function stubLanguage(value: string | undefined) {
    vi.spyOn(navigator, "language", "get").mockReturnValue(value as string);
  }

  it("uses a saved language first", async () => {
    stubLanguage("en-US");
    localStorage.setItem("lockroom.lang", "fr");
    expect((await fresh()).lang.value).toBe("fr");
  });

  it("ignores an invalid saved value and falls back to the browser language", async () => {
    stubLanguage("fr-CA");
    localStorage.setItem("lockroom.lang", "de");
    expect((await fresh()).lang.value).toBe("fr");
  });

  it.each([
    ["fr", "fr"],
    ["FR-be", "fr"],
    ["en-GB", "en"],
    ["de-DE", "en"],
    [undefined, "en"],
  ])("browser language %s gives %s", async (nav, expected) => {
    stubLanguage(nav);
    expect((await fresh()).lang.value).toBe(expected);
  });

  it("does not throw when storage is blocked", async () => {
    stubLanguage("fr-FR");
    const blocked = {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    };
    vi.stubGlobal("localStorage", blocked);
    const mod = await fresh();
    expect(mod.lang.value).toBe("fr");
    expect(() => mod.setLang("en")).not.toThrow();
    expect(mod.lang.value).toBe("en");
  });

  it("setLang persists the choice", () => {
    setLang("fr");
    expect(localStorage.getItem("lockroom.lang")).toBe("fr");
    expect(lang.value).toBe("fr");
  });

  it("keeps <html lang> in sync", async () => {
    setLang("fr");
    await nextTick();
    expect(document.documentElement.lang).toBe("fr");
    setLang("en");
    await nextTick();
    expect(document.documentElement.lang).toBe("en");
  });
});
