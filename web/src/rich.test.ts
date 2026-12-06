import { describe, expect, it } from "vitest";
import { highlight, offsetOf, positionOf, textOf } from "./rich";

function dom(html: string) {
  const el = document.createElement("div");
  el.innerHTML = html;
  return el;
}

describe("highlight", () => {
  it("keeps every character, markers dimmed", () => {
    const el = dom(highlight("a **b** *c* __d__ ~~e~~ ||f|| `g*`", { markdown: true }));
    expect(textOf(el)).toBe("a **b** *c* __d__ ~~e~~ ||f|| `g*`");
    expect(el.querySelector("strong")!.textContent).toBe("b");
    expect(el.querySelector("em")!.textContent).toBe("c");
    expect(el.querySelector("u")!.textContent).toBe("d");
    expect(el.querySelector("s")!.textContent).toBe("e");
    expect(el.querySelector(".rt-spoiler")!.textContent).toBe("f");
    expect(el.querySelector(".rt-code em")).toBeNull();
    expect(el.querySelectorAll(".rt-mk")[0]!.textContent).toBe("**");
  });

  it("styles line prefixes only in multiline markdown", () => {
    const el = dom(highlight("# Big\n-# small\n> quote", { markdown: true, multiline: true }));
    expect(el.querySelector(".rt-h1")!.textContent).toBe("# Big");
    expect(el.querySelector(".rt-sub")).not.toBeNull();
    expect(el.querySelector(".rt-quote")).not.toBeNull();
    expect(dom(highlight("# Big", { markdown: true })).querySelector(".rt-h1")).toBeNull();
  });

  it("draws custom emoji and mentions as atoms that keep their source", () => {
    const names = { channels: { "1": "general" }, roles: { "2": { name: "Staff", color: 0xff0000 } } };
    const el = dom(highlight("hi <a:party:42> <#1> <@&2>", { markdown: true, custom: true, names }));
    expect(el.querySelector("img")!.getAttribute("src")).toBe("https://cdn.discordapp.com/emojis/42.gif?size=48");
    expect(el.querySelector(".mention")!.textContent).toBe("#general");
    expect(el.querySelector(".mention.role")!.textContent).toBe("@Staff");
    expect(textOf(el)).toBe("hi <a:party:42> <#1> <@&2>");
  });

  it("leaves custom emoji raw where Discord shows them raw", () => {
    const el = dom(highlight("hi <:x:1> **b**", {}));
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector("strong")).toBeNull();
    expect(el.textContent).toBe("hi <:x:1> **b**");
  });

  it("adds a filler after a trailing newline that textOf ignores", () => {
    const el = dom(highlight("a\n", { multiline: true }));
    expect(el.querySelector("br[data-end]")).not.toBeNull();
    expect(textOf(el)).toBe("a\n");
  });
});

describe("caret mapping", () => {
  const el = dom(highlight("ab <:x:1> **cd**", { markdown: true, custom: true }));

  it("maps offsets both ways, atoms counted whole", () => {
    for (const n of [0, 2, 3, 9, 10, 12, 13, 16]) {
      const [node, off] = positionOf(el, n);
      expect(offsetOf(el, node, off)).toBe(n);
    }
  });

  it("never lands inside an atom", () => {
    const [node, off] = positionOf(el, 5);
    expect(node).toBe(el);
    expect(offsetOf(el, node, off)).toBe(9);
  });
});
