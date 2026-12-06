import { describe, expect, it } from "vitest";
import { loadEmoji } from "./emoji";
import { discordMarkdown } from "./md";

const md = (s: string, names = {}) => discordMarkdown(s, names);

/** Parses rendered HTML so assertions check the real DOM, not string shapes. */
function dom(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("discordMarkdown formatting", () => {
  it("wraps each line in a div and keeps empty lines as gaps", () => {
    expect(md("a\n\nb")).toBe('<div>a</div><div class="md-gap"></div><div>b</div>');
  });

  it("renders inline styles", () => {
    expect(md("**bold**")).toBe("<div><strong>bold</strong></div>");
    expect(md("*it*")).toBe("<div><em>it</em></div>");
    expect(md("__under__")).toBe("<div><u>under</u></div>");
    expect(md("`code`")).toBe("<div><code>code</code></div>");
    expect(md("`**a** __b__ *c*`")).toBe("<div><code>**a** __b__ *c*</code></div>");
    expect(md("**x** `*y*`")).toBe("<div><strong>x</strong> <code>*y*</code></div>");
    expect(md("**a** and *b*")).toBe("<div><strong>a</strong> and <em>b</em></div>");
  });

  it("does not treat a lone or spaced asterisk as italic", () => {
    expect(md("2 * 3 = 6")).toBe("<div>2 * 3 = 6</div>");
    expect(md("* not a list")).toBe("<div>* not a list</div>");
  });

  it("renders headings, subtext and quotes", () => {
    expect(md("# Big")).toBe('<div class="md-h1">Big</div>');
    expect(md("## Mid")).toBe('<div class="md-h2">Mid</div>');
    expect(md("### Small")).toBe('<div class="md-h3">Small</div>');
    expect(md("-# fine print")).toBe('<div class="md-sub">fine print</div>');
    expect(md("> quoted **bold**")).toBe('<div class="md-quote">quoted <strong>bold</strong></div>');
    expect(md("#no space")).toBe("<div>#no space</div>");
  });

  it("shows custom emoji from Discord's CDN", () => {
    const imgs = [...dom(md("<:wave:123456> <a:party:987>")).querySelectorAll("img.emoji")];
    expect(imgs.map((i) => [i.getAttribute("src"), i.getAttribute("alt")])).toEqual([
      ["https://cdn.discordapp.com/emojis/123456.webp?size=48", ":wave:"],
      ["https://cdn.discordapp.com/emojis/987.gif?size=48", ":party:"],
    ]);
  });
});

describe("mentions", () => {
  const names = {
    channels: { "1": "general" },
    roles: { "2": { name: "Staff", color: 0xff0000 }, "3": { name: "Plain", color: 0 } },
  };

  it("names known channels and roles", () => {
    const root = dom(md("<#1> <@&2>", names));
    const [channel, role] = root.querySelectorAll(".mention");
    expect(channel!.textContent).toBe("#general");
    expect(role!.textContent).toBe("@Staff");
    expect(role!.getAttribute("style")).toBe("--role:#ff0000");
  });

  it("pads role colors to six hex digits", () => {
    const html = md("<@&9>", { roles: { "9": { name: "Blue", color: 0x0000ff } } });
    expect(html).toContain('style="--role:#0000ff"');
  });

  it("leaves out the color of a colorless role", () => {
    const role = dom(md("<@&3>", names)).querySelector(".mention.role")!;
    expect(role.hasAttribute("style")).toBe(false);
  });

  it("falls back for unknown ids", () => {
    expect(dom(md("<#404>", names)).textContent).toBe("#channel");
    expect(dom(md("<@&404>", names)).textContent).toBe("@role");
    const fr = discordMarkdown("<#404> <@&404>", {}, { channel: "salon", role: "rôle" });
    expect(dom(fr).textContent).toBe("#salon @rôle");
  });

  it("only treats numeric ids as mentions", () => {
    const html = md('<#abc> <@&1"x> <#1 >', names);
    expect(html).not.toContain("mention");
    expect(dom(html).textContent).toBe('<#abc> <@&1"x> <#1 >');
  });

  it("does not let names bring markdown or HTML in", () => {
    const evil = {
      channels: { "1": '<img src=x onerror="alert(1)">' },
      roles: { "2": { name: "**<b>x</b>**", color: 1 } },
    };
    const root = dom(md("<#1> <@&2>", evil));
    expect(root.querySelector("img, b, strong")).toBeNull();
    expect(root.textContent).toBe('#<img src=x onerror="alert(1)"> @**<b>x</b>**');
  });
});

describe("role colors", () => {
  it("ignore anything that is not a positive integer", () => {
    for (const color of ['1" onmouseover="alert(1)', "red", 1.5, -1, null]) {
      const html = md("<@&5>", { roles: { "5": { name: "R", color: color as unknown as number } } });
      expect(dom(html).querySelector(".mention.role")!.hasAttribute("style")).toBe(false);
      expect(html).not.toContain("onmouseover");
    }
  });
});

describe("HTML escaping", () => {
  const cases = [
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    "<a href=\"javascript:alert(1)\">link</a>",
    "[click](javascript:alert(1))",
    "**<svg onload=alert(1)>**",
    "`<iframe src=x>`",
    '"><script>x</script>',
    "' onmouseover='alert(1)",
    "> <style>body{display:none}</style>",
    "# <form action=x><input></form>",
  ];

  it.each(cases)("renders %s as text only", (input) => {
    const root = dom(md(input));
    expect(root.querySelector("script, img, a, svg, iframe, style, form, input")).toBeNull();
    for (const el of root.querySelectorAll("*")) {
      for (const attr of el.getAttributeNames()) expect(["class", "style"]).toContain(attr);
    }
    expect(root.textContent).toContain(input.replace(/^(> |# )/, "").replace(/\*\*/g, "").replace(/`/g, ""));
  });

  it("escapes all five special characters", () => {
    expect(md(`& < > " '`)).toBe("<div>&amp; &lt; &gt; &quot; &#39;</div>");
  });

  it("never produces a link", () => {
    expect(dom(md("https://example.com javascript:alert(1)")).querySelector("a")).toBeNull();
  });
});

describe("discordMarkdown emoji shortcodes", () => {
  it("turns :name: into emoji once the map is loaded, outside code spans", async () => {
    await loadEmoji();
    expect(md(":circus_tent:  EVENTS information  :circus_tent:")).toBe("<div>🎪  EVENTS information  🎪</div>");
    expect(md("`:smile:` :nope: 10:30:45")).toBe("<div><code>:smile:</code> :nope: 10:30:45</div>");
  });
});
