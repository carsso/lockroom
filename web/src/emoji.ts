import { shallowRef } from "vue";
import { emojify as convert } from "../../src/emoji";

// Loaded on first use so the 190 KB map stays out of the main bundle; previews re-render once it arrives.
const names = shallowRef<Record<string, string> | null>(null);
let loading: Promise<void> | null = null;

export function loadEmoji(): Promise<void> {
  loading ??= import("../../src/emoji-shortcodes.json").then(
    (m) => void (names.value = m.default),
    () => void (loading = null),
  );
  return loading;
}

/** Same conversion as the server applies on save, so the preview matches what Discord shows. */
export function emojify(text: string): string {
  if (!names.value) {
    void loadEmoji();
    return text;
  }
  return convert(text, names.value);
}

/** CDN image of a custom emoji written `<:name:id>` or `<a:name:id>`. */
export function customEmoji(value: string): { name: string; url: string } | null {
  const m = /^<(a?):(\w+):(\d+)>$/.exec(value);
  return m ? { name: m[2]!, url: `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? "gif" : "webp"}?size=48` } : null;
}

/** How a button emoji field value renders: custom image, converted shortcode, or null when nothing shows. */
export function emojiDisplay(value: string | null | undefined): { url?: string; char?: string } | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const custom = customEmoji(v);
  if (custom) return { url: custom.url };
  const char = emojify(v);
  return /^:[\w+-]+:$/.test(char) ? null : { char };
}
