import { emojify } from "./emoji";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface MentionNames {
  channels?: Record<string, string>;
  roles?: Record<string, { name: string; color: number }>;
}

/** The subset of Discord markdown Lockroom messages use. Input is escaped first. */
export function discordMarkdown(text: string, names: MentionNames = {}, fallback = { channel: "channel", role: "role" }): string {
  const inline = (s: string) => {
    // Code spans are set aside first: Discord formats nothing inside them.
    const spans: string[] = [];
    return escape(emojify(s))
      .replace(/`([^`]+)`/g, (_, code: string) => `\u0000${spans.push(code) - 1}\u0000`)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
      .replace(/__(.+?)__/g, "<u>$1</u>")
      .replace(/&lt;#(\d+)&gt;/g, (_, id) => `<span class="mention">#${escape(names.channels?.[id] ?? fallback.channel)}</span>`)
      .replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => {
        const role = names.roles?.[id];
        const color = Number(role?.color);
        const style = Number.isInteger(color) && color > 0 ? ` style="--role:#${color.toString(16).padStart(6, "0")}"` : "";
        return `<span class="mention role"${style}>@${escape(role?.name ?? fallback.role)}</span>`;
      })
      .replace(/&lt;(a?):(\w+):(\d+)&gt;/g, (_, a: string, name: string, id: string) =>
        `<img class="emoji" src="https://cdn.discordapp.com/emojis/${id}.${a ? "gif" : "webp"}?size=48" alt=":${name}:" title=":${name}:" />`,
      )
      .replace(/\u0000(\d+)\u0000/g, (_, n: string) => `<code>${spans[Number(n)]}</code>`);
  };
  return text
    .split("\n")
    .map((line) => {
      if (line.startsWith("### ")) return `<div class="md-h3">${inline(line.slice(4))}</div>`;
      if (line.startsWith("## ")) return `<div class="md-h2">${inline(line.slice(3))}</div>`;
      if (line.startsWith("# ")) return `<div class="md-h1">${inline(line.slice(2))}</div>`;
      if (line.startsWith("-# ")) return `<div class="md-sub">${inline(line.slice(3))}</div>`;
      if (line.startsWith("> ")) return `<div class="md-quote">${inline(line.slice(2))}</div>`;
      return line ? `<div>${inline(line)}</div>` : `<div class="md-gap"></div>`;
    })
    .join("");
}
