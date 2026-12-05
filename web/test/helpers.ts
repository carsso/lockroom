import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, createRouter, type RouteRecordRaw } from "vue-router";
import type { Button, Channel, Code, GuildDetail, Panel, Role } from "../src/api";

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

type Reply = unknown | Response | ((init: RequestInit | undefined) => unknown);

/** Stubs fetch with "METHOD /path" routes; unknown routes answer 404. */
export function mockFetch(routes: Record<string, Reply>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`;
    if (!(key in routes)) return json({ error: `no route ${key}` }, 404);
    let reply = routes[key];
    if (typeof reply === "function") reply = await reply(init);
    return reply instanceof Response ? reply : json(reply);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** Calls made to fetch as [method, url] pairs. */
export const calls = (fn: ReturnType<typeof mockFetch>) => fn.mock.calls.map(([url, init]) => [init?.method ?? "GET", String(url)]);

/** A promise you resolve by hand, to observe busy states. */
export function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const Stub = defineComponent({ render: () => h("div") });

export function testRouter(extra: RouteRecordRaw[] = []) {
  return createRouter({
    history: createMemoryHistory(),
    routes: [...extra, { path: "/:any(.*)*", component: Stub }],
  });
}

export async function settle() {
  await flushPromises();
  await flushPromises();
}

export function guildDetail(over: Partial<GuildDetail> = {}): GuildDetail {
  return {
    guild: { id: "100", name: "Test server", icon: null, lang: "en" },
    bot: { manageRoles: true, topRolePosition: 10, nick: null, username: "Lockroom", avatarUrl: "", customAvatar: false, missing: [], inviteUrl: "" },
    channels: [],
    roles: [],
    settings: { log_channel_id: null, language: null },
    panels: [],
    buttons: [],
    ...over,
  };
}

/** Parsed JSON body of the first call matching "METHOD /url". */
export function bodyOf(fn: ReturnType<typeof mockFetch>, method: string, url: string): unknown {
  const call = fn.mock.calls.find(([u, init]) => (init?.method ?? "GET") === method && String(u) === url);
  if (!call) throw new Error(`no call ${method} ${url}`);
  return JSON.parse(String(call[1]!.body));
}

/** Parsed JSON bodies of every call matching "METHOD /url". */
export const bodiesOf = (fn: ReturnType<typeof mockFetch>, method: string, url: string) =>
  fn.mock.calls.filter(([u, init]) => (init?.method ?? "GET") === method && String(u) === url).map(([, init]) => JSON.parse(String(init!.body)));

export function channel(over: Partial<Channel> = {}): Channel {
  return { id: "c1", name: "general", type: 0, parentId: null, position: 0, canLock: true, canPost: true, canWebhook: true, ...over };
}

export function role(over: Partial<Role> = {}): Role {
  return { id: "r1", name: "Member", color: 0, position: 1, assignable: true, ...over };
}

export function panel(over: Partial<Panel> = {}): Panel {
  return {
    id: "p1",
    guild_id: "100",
    channel_id: "c1",
    message_id: "m1",
    title: "Private areas",
    description: "",
    color: 0xf5a524,
    image_url: null,
    bot_name: null,
    posted_as: null,
    ...over,
  };
}

export function code(over: Partial<Code> = {}): Code {
  return {
    id: "k1",
    button_id: "b1",
    name: null,
    role_id: "r1",
    role_managed: false,
    channel_id: null,
    manage_permissions: true,
    welcome_message: null,
    announce_unlocks: false,
    code_readable: true,
    imported_from: null,
    last_unlock: null,
    ...over,
  };
}

export function button(over: Partial<Button> = {}): Button {
  return {
    id: "b1",
    guild_id: "100",
    panel_id: "p1",
    position: 0,
    label: "Team",
    emoji: null,
    style: 1,
    description: "",
    enabled: true,
    case_sensitive: false,
    max_attempts: 5,
    cooldown_seconds: 300,
    imported_from: null,
    fails_24h: 0,
    codes: [code()],
    ...over,
  };
}
