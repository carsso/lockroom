/**
 * Turns `:name:` shortcodes into Unicode emoji, as the Discord app does when a person sends a message.
 * Messages posted by a bot keep the text as is, so Lockroom converts it itself. Code spans are left alone.
 * Pure: the backend and the dashboard each pass the map from emoji-shortcodes.json.
 */
export function emojify(text: string, names: Record<string, string>): string {
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/:([a-z0-9_+-]+):/gi, (m, name: string) => names[name.toLowerCase()] ?? m)))
    .join("");
}
