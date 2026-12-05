import { botUser } from "./discord/rest.js";

let dev: boolean | undefined;
let failedAt = 0;

/** DEV instance: its Discord bot is named like "Lockroom DEV". Settled once; retried a minute after a failure. */
export async function isDev(): Promise<boolean> {
  if (dev !== undefined) return dev;
  if (Date.now() - failedAt < 60_000) return false;
  try {
    return (dev = isDevName((await botUser()).username));
  } catch {
    failedAt = Date.now();
    return false;
  }
}

export const isDevName = (name: string) => /\bdev\b/i.test(name);

/** Tags the page so the dashboard swaps its logo, and marks the tab title. */
export function devIndexHtml(html: string): string {
  return html.replace("<html ", '<html data-env="dev" ').replace("<title>Lockroom", "<title>Lockroom DEV");
}
