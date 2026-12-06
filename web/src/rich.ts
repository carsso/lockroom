import type { MentionNames } from "./md";

/**
 * Editing view of Discord text, for RichInput. Every character of the source stays in the DOM
 * (markdown markers are only dimmed), except custom emoji and mentions: those become atoms that
 * carry their source in `data-raw`. So text and caret offsets can always be read back from the DOM.
 */
export interface RichOptions {
  markdown?: boolean;
  multiline?: boolean;
  custom?: boolean;
  names?: MentionNames;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const mk = (s: string) => `<span class="rt-mk">${esc(s)}</span>`;

const MARKDOWN =
  /(?<code>(`+)[^`]+?\2)|(?<emoji><a?:\w+:\d+>)|(?<mention><(?:#|@&)\d+>)|\*\*(?<b>.+?)\*\*|__(?<u>.+?)__|~~(?<s>.+?)~~|\|\|(?<sp>.+?)\|\||\*(?<i>[^*\s][^*]*?)\*|_(?<i2>[^_\s][^_]*?)_/g;
const EMOJI_ONLY = /(?<emoji><a?:\w+:\d+>)/g;

function atom(raw: string, html: string, cls: string, extra = ""): string {
  return `<span class="rt-atom ${cls}" contenteditable="false" data-raw="${esc(raw)}"${extra}>${html}</span>`;
}

function token(g: Record<string, string | undefined>, raw: string, o: RichOptions): string {
  const wrap = (m: string, tag: string, inner: string) => `${mk(m)}<${tag}>${inline(inner, o)}</${tag.split(" ")[0]}>${mk(m)}`;
  if (g.code) {
    const ticks = g.code.match(/^`+/)![0];
    return `<code class="rt-code">${mk(ticks)}${esc(g.code.slice(ticks.length, -ticks.length))}${mk(ticks)}</code>`;
  }
  if (g.emoji) {
    if (!o.custom) return esc(raw);
    const [, a, name, id] = /^<(a?):(\w+):(\d+)>$/.exec(raw)!;
    const src = `https://cdn.discordapp.com/emojis/${id}.${a ? "gif" : "webp"}?size=48`;
    return atom(raw, `<img class="emoji" src="${src}" alt=":${esc(name!)}:" draggable="false" />`, "rt-emoji", ` title=":${esc(name!)}:"`);
  }
  if (g.mention) {
    const id = raw.replace(/\D/g, "");
    if (raw.startsWith("<#")) return atom(raw, `#${esc(o.names?.channels?.[id] ?? id)}`, "mention");
    const role = o.names?.roles?.[id];
    const color = Number(role?.color);
    const style = Number.isInteger(color) && color > 0 ? ` style="--role:#${color.toString(16).padStart(6, "0")}"` : "";
    return atom(raw, `@${esc(role?.name ?? id)}`, "mention role", style);
  }
  if (g.b != null) return wrap("**", "strong", g.b);
  if (g.u != null) return wrap("__", "u", g.u);
  if (g.s != null) return wrap("~~", "s", g.s);
  if (g.sp != null) return wrap("||", 'span class="rt-spoiler"', g.sp);
  if (g.i != null) return wrap("*", "em", g.i);
  if (g.i2 != null) return wrap("_", "em", g.i2);
  return esc(raw);
}

function inline(s: string, o: RichOptions): string {
  const re = o.markdown ? MARKDOWN : o.custom ? EMOJI_ONLY : null;
  if (!re) return esc(s);
  let out = "";
  let last = 0;
  for (const m of s.matchAll(re)) {
    out += esc(s.slice(last, m.index)) + token(m.groups ?? {}, m[0], o);
    last = m.index + m[0].length;
  }
  return out + esc(s.slice(last));
}

const BLOCKS: [prefix: string, cls: string][] = [
  ["### ", "rt-h3"],
  ["## ", "rt-h2"],
  ["# ", "rt-h1"],
  ["-# ", "rt-sub"],
  ["> ", "rt-quote"],
];

export function highlight(text: string, o: RichOptions = {}): string {
  const html = text
    .split("\n")
    .map((line) => {
      const block = o.markdown && o.multiline ? BLOCKS.find(([p]) => line.startsWith(p)) : undefined;
      return block ? `<span class="${block[1]}">${mk(block[0])}${inline(line.slice(block[0].length), o)}</span>` : inline(line, o);
    })
    .join("\n");
  // A trailing newline only shows (and takes the caret) with something after it.
  return text.endsWith("\n") ? `${html}<br data-end="">` : html;
}

const isAtom = (n: Node): boolean => n instanceof HTMLElement && n.dataset.raw != null;
const raw = (n: Node) => (n as HTMLElement).dataset.raw!;

/** Source text of an edited DOM. Browser-made line breaks (<br>, <div>) are dropped or mapped to "\n". */
export function textOf(n: Node): string {
  if (n.nodeType === Node.TEXT_NODE) return n.nodeValue ?? "";
  if (!(n instanceof HTMLElement)) return "";
  if (isAtom(n)) return raw(n);
  if (n.tagName === "BR") return "";
  let s = "";
  n.childNodes.forEach((c, i) => {
    if (i > 0 && c instanceof HTMLElement && (c.tagName === "DIV" || c.tagName === "P")) s += "\n";
    s += textOf(c);
  });
  return s;
}

/** Offset in the source text of a DOM position inside `root`. */
export function offsetOf(root: Node, container: Node, offset: number): number {
  let n = 0;
  const walk = (node: Node): boolean => {
    if (node === container) {
      if (node.nodeType === Node.TEXT_NODE) n += offset;
      else node.childNodes.forEach((c, i) => void (i < offset && (n += textOf(c).length)));
      return true;
    }
    if (node.nodeType === Node.TEXT_NODE || isAtom(node) || (node instanceof HTMLElement && node.tagName === "BR")) {
      n += textOf(node).length;
      return isAtom(node) && node.contains(container);
    }
    for (const c of node.childNodes) if (walk(c)) return true;
    return false;
  };
  if (!walk(root)) return textOf(root).length;
  return n;
}

/** DOM position for a source offset; atoms are never entered. */
export function positionOf(root: Node, target: number): [Node, number] {
  let rest = target;
  const find = (node: Node): [Node, number] | null => {
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i]!;
      if (c.nodeType === Node.TEXT_NODE) {
        const len = c.nodeValue?.length ?? 0;
        if (rest <= len) return [c, rest];
        rest -= len;
      } else if (isAtom(c)) {
        const len = raw(c).length;
        if (rest === 0) return [node, i];
        if (rest <= len) return [node, i + 1];
        rest -= len;
      } else if (c instanceof HTMLElement && c.tagName !== "BR") {
        const found = find(c);
        if (found) return found;
      }
    }
    return null;
  };
  return find(root) ?? [root, root.childNodes.length];
}

/** Source ranges of the atoms in `root`. */
export function atomsOf(root: Node): [number, number][] {
  const out: [number, number][] = [];
  let n = 0;
  const walk = (node: Node) => {
    if (isAtom(node)) {
      out.push([n, n + raw(node).length]);
      n += raw(node).length;
    } else if (node.nodeType === Node.TEXT_NODE) n += node.nodeValue?.length ?? 0;
    else node.childNodes.forEach(walk);
  };
  walk(root);
  return out;
}
