import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** In-memory stand-in for the parts of Discord's REST API Lockroom calls. */

export interface FakeRole {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed?: boolean;
  color?: number;
}

export interface FakeOverwrite {
  id: string;
  type: number;
  allow: string;
  deny: string;
}

export interface FakeChannel {
  id: string;
  type: number;
  name: string;
  position?: number;
  parent_id?: string | null;
  permission_overwrites: FakeOverwrite[];
}

export interface FakeMember {
  user: { id: string; username: string; global_name?: string | null; avatar?: string | null };
  roles: string[];
  nick?: string | null;
  avatar?: string | null;
}

export interface FakeGuild {
  id: string;
  name: string;
  icon: string | null;
  owner_id: string;
  preferred_locale: string;
  roles: FakeRole[];
  channels: FakeChannel[];
  members: Map<string, FakeMember>;
  emojis?: { id: string; name: string; animated?: boolean; available?: boolean }[];
}

export interface FakeCall {
  method: string;
  path: string;
  body: unknown;
  auth: string | undefined;
}

export interface OAuthUser {
  id: string;
  username: string;
  avatar: string | null;
  guilds: { id: string; name: string; icon: string | null; permissions: string; owner: boolean }[];
}

let ids = 500_000_000_000_000_000n;
export const snowflake = () => String(++ids);

export class FakeDiscord {
  readonly guilds = new Map<string, FakeGuild>();
  readonly messages = new Map<string, { id: string; channel_id: string; body: unknown; webhook_id?: string }>();
  readonly webhooks = new Map<string, { id: string; token: string; channel_id: string; application_id: string }>();
  /** OAuth: authorization code and access token both map to a user. */
  readonly oauthCodes = new Map<string, OAuthUser>();
  readonly tokens = new Map<string, OAuthUser>();
  readonly revoked: string[] = [];
  calls: FakeCall[] = [];
  /** Errors to return once for a matching request, to test failure handling. */
  private failures: { method: string; pattern: RegExp; status: number; code: number }[] = [];
  url = "";

  constructor(readonly appId: string) {}

  private server = createServer((req, res) => void this.handle(req, res));

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/api`;
    this.server.unref();
    return this.url;
  }

  reset(): void {
    this.guilds.clear();
    this.messages.clear();
    this.webhooks.clear();
    this.oauthCodes.clear();
    this.tokens.clear();
    this.revoked.length = 0;
    this.calls = [];
    this.failures = [];
  }

  /** The next matching request fails with this Discord error code. */
  failNext(method: string, pattern: RegExp, code: number, status = 403): void {
    this.failures.push({ method, pattern, status, code });
  }

  /** A guild with @everyone, the bot (Manage Roles, high role) and one text channel. */
  addGuild(opts: { ownerId?: string; name?: string; locale?: string } = {}): FakeGuild {
    const id = snowflake();
    const botRole = snowflake();
    const g: FakeGuild = {
      id,
      name: opts.name ?? `Guild ${id.slice(-4)}`,
      icon: null,
      owner_id: opts.ownerId ?? snowflake(),
      preferred_locale: opts.locale ?? "en-US",
      roles: [
        { id, name: "@everyone", permissions: String(1n << 10n | 1n << 11n), position: 0 },
        // ViewChannel, SendMessages, EmbedLinks, ManageRoles, ManageWebhooks, ChangeNickname
        { id: botRole, name: "Lockroom", permissions: String((1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 28n) | (1n << 29n) | (1n << 26n)), position: 50, managed: true },
      ],
      channels: [{ id: snowflake(), type: 0, name: "general", position: 0, parent_id: null, permission_overwrites: [] }],
      members: new Map(),
    };
    g.members.set(this.appId, { user: { id: this.appId, username: "Lockroom" }, roles: [botRole] });
    this.guilds.set(id, g);
    return g;
  }

  addRole(g: FakeGuild, role: Partial<FakeRole> & { position: number }): FakeRole {
    const r: FakeRole = { id: snowflake(), name: role.name ?? "role", permissions: role.permissions ?? "0", position: role.position, managed: role.managed ?? false };
    g.roles.push(r);
    return r;
  }

  addChannel(g: FakeGuild, ch: Partial<FakeChannel> = {}): FakeChannel {
    const c: FakeChannel = { id: snowflake(), type: 0, name: ch.name ?? "channel", position: g.channels.length, parent_id: null, permission_overwrites: [], ...ch };
    g.channels.push(c);
    return c;
  }

  addMember(g: FakeGuild, roles: string[] = [], id = snowflake()): FakeMember {
    const m: FakeMember = { user: { id, username: `user${id.slice(-4)}`, global_name: null, avatar: null }, roles };
    g.members.set(id, m);
    return m;
  }

  channel(id: string): { g: FakeGuild; ch: FakeChannel } | undefined {
    for (const g of this.guilds.values()) {
      const ch = g.channels.find((c) => c.id === id);
      if (ch) return { g, ch };
    }
    return undefined;
  }

  callsTo(method: string, pattern: RegExp): FakeCall[] {
    return this.calls.filter((c) => c.method === method && pattern.test(c.path));
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    const type = req.headers["content-type"] ?? "";
    let body: unknown = raw;
    if (type.includes("json") && raw) body = JSON.parse(raw);
    else if (type.includes("x-www-form-urlencoded")) body = Object.fromEntries(new URLSearchParams(raw));
    const url = new URL(req.url ?? "/", "http://fake");
    const path = decodeURIComponent(url.pathname).replace(/^\/api\/v10/, "");
    const call = { method: req.method ?? "GET", path, body, auth: req.headers.authorization };
    this.calls.push(call);
    const [status, payload] = this.route(call, url);
    if (status === 204) {
      res.writeHead(204).end();
      return;
    }
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(payload));
  }

  private route(call: FakeCall, url: URL): [number, unknown] {
    const { method, path, body, auth } = call;
    const failure = this.failures.findIndex((f) => f.method === method && f.pattern.test(path));
    if (failure >= 0) {
      const [f] = this.failures.splice(failure, 1);
      return [f!.status, { code: f!.code, message: "Injected failure" }];
    }
    const b = (body ?? {}) as Record<string, unknown>;
    const notFound = (code: number, message = "Unknown"): [number, unknown] => [404, { code, message }];
    const bearer = auth?.startsWith("Bearer ") ? this.tokens.get(auth.slice(7)) : undefined;
    let m: RegExpMatchArray | null;

    if (method === "POST" && path === "/oauth2/token") {
      const user = this.oauthCodes.get(String(b.code));
      if (!user) return [400, { error: "invalid_grant" }];
      const token = `token-${snowflake()}`;
      this.tokens.set(token, user);
      return [200, { access_token: token, token_type: "Bearer", expires_in: 604800 }];
    }
    if (method === "POST" && path === "/oauth2/token/revoke") {
      this.revoked.push(String(b.token));
      return [200, {}];
    }

    if (method === "GET" && path === "/users/@me") {
      if (auth?.startsWith("Bearer ")) return bearer ? [200, { id: bearer.id, username: bearer.username, global_name: null, avatar: bearer.avatar }] : [401, { code: 0, message: "401: Unauthorized" }];
      return [200, { id: this.appId, username: "Lockroom", avatar: null }];
    }
    if (method === "GET" && path === "/users/@me/guilds") {
      if (auth?.startsWith("Bearer ")) return bearer ? [200, bearer.guilds] : [401, { code: 0, message: "401: Unauthorized" }];
      const after = url.searchParams.get("after");
      const all = [...this.guilds.values()].map((g) => ({ id: g.id, name: g.name, icon: g.icon }));
      const limit = Number(url.searchParams.get("limit") ?? 200);
      return [200, (after ? all.filter((g) => BigInt(g.id) > BigInt(after)) : all).slice(0, limit)];
    }

    if ((m = path.match(/^\/guilds\/(\d+)(\/.*)?$/))) {
      const g = this.guilds.get(m[1]!);
      if (!g) return notFound(10004, "Unknown Guild");
      const rest = m[2] ?? "";
      if (method === "GET" && rest === "") return [200, { id: g.id, name: g.name, icon: g.icon, owner_id: g.owner_id, preferred_locale: g.preferred_locale, roles: g.roles, emojis: g.emojis ?? [] }];
      if (method === "GET" && rest === "/channels") return [200, g.channels];
      if (method === "GET" && rest === "/roles") return [200, g.roles];
      if (method === "POST" && rest === "/roles") {
        const role = this.addRole(g, { name: String(b.name ?? "new role"), permissions: String(b.permissions ?? "0"), position: 1 });
        return [200, role];
      }
      let r: RegExpMatchArray | null;
      if ((r = rest.match(/^\/roles\/(\d+)$/)) && method === "DELETE") {
        const before = g.roles.length;
        g.roles = g.roles.filter((x) => x.id !== r![1]);
        return before === g.roles.length ? notFound(10011, "Unknown Role") : [204, null];
      }
      if ((r = rest.match(/^\/members\/(@me|\d+)$/))) {
        const id = r[1] === "@me" ? this.appId : r[1]!;
        const member = g.members.get(id);
        if (!member) return notFound(10007, "Unknown Member");
        if (method === "GET") return [200, member];
        if (method === "PATCH") {
          if ("nick" in b) member.nick = (b.nick as string | null) ?? null;
          // Discord answers with a hash of the uploaded image.
          if ("avatar" in b) member.avatar = b.avatar ? `a${snowflake()}` : null;
          return [200, member];
        }
      }
      if ((r = rest.match(/^\/members\/(\d+)\/roles\/(\d+)$/))) {
        const member = g.members.get(r[1]!);
        if (!member) return notFound(10007, "Unknown Member");
        if (!g.roles.some((x) => x.id === r![2])) return notFound(10011, "Unknown Role");
        if (method === "PUT" && !member.roles.includes(r[2]!)) member.roles.push(r[2]!);
        if (method === "DELETE") member.roles = member.roles.filter((x) => x !== r![2]);
        return [204, null];
      }
      return notFound(0, `No fake route for ${method} ${path}`);
    }

    if ((m = path.match(/^\/channels\/(\d+)(\/.*)?$/))) {
      const found = this.channel(m[1]!);
      if (!found) return notFound(10003, "Unknown Channel");
      const { ch } = found;
      const rest = m[2] ?? "";
      if (method === "GET" && rest === "") return [200, ch];
      let r: RegExpMatchArray | null;
      if ((r = rest.match(/^\/permissions\/(\d+)$/))) {
        ch.permission_overwrites = ch.permission_overwrites.filter((o) => o.id !== r![1]);
        if (method === "PUT") ch.permission_overwrites.push({ id: r[1]!, type: Number(b.type), allow: String(b.allow), deny: String(b.deny) });
        return [204, null];
      }
      if (rest === "/messages" && method === "POST") {
        const msg = { id: snowflake(), channel_id: ch.id, body };
        this.messages.set(msg.id, msg);
        return [200, { id: msg.id, channel_id: ch.id }];
      }
      if ((r = rest.match(/^\/messages\/(\d+)$/))) {
        const msg = this.messages.get(r[1]!);
        if (!msg) return notFound(10008, "Unknown Message");
        if (method === "DELETE") {
          this.messages.delete(msg.id);
          return [204, null];
        }
        if (method === "PATCH") {
          msg.body = body;
          return [200, { id: msg.id, channel_id: ch.id }];
        }
      }
      if (rest === "/webhooks" && method === "GET") return [200, [...this.webhooks.values()].filter((w) => w.channel_id === ch.id)];
      if (rest === "/webhooks" && method === "POST") {
        const hook = { id: snowflake(), token: `hook-${snowflake()}`, channel_id: ch.id, application_id: this.appId };
        this.webhooks.set(hook.id, hook);
        return [200, hook];
      }
      return notFound(0, `No fake route for ${method} ${path}`);
    }

    if ((m = path.match(/^\/webhooks\/(\d+)\/([^/]+)(\/messages\/([^/]+))?$/))) {
      const [, hookId, token, , messageId] = m;
      // Interaction follow-ups use the application id with the interaction token.
      if (hookId === this.appId) return [200, { id: snowflake() }];
      const hook = this.webhooks.get(hookId!);
      if (!hook || hook.token !== token) return notFound(10015, "Unknown Webhook");
      if (!messageId && method === "POST") {
        const msg = { id: snowflake(), channel_id: hook.channel_id, body, webhook_id: hook.id };
        this.messages.set(msg.id, msg);
        return [200, { id: msg.id, channel_id: hook.channel_id }];
      }
      const msg = messageId ? this.messages.get(messageId) : undefined;
      if (!msg) return notFound(10008, "Unknown Message");
      if (method === "DELETE") {
        this.messages.delete(msg.id);
        return [204, null];
      }
      if (method === "PATCH") {
        msg.body = body;
        return [200, { id: msg.id }];
      }
      return [200, { embeds: [], ...(msg.body as object), id: msg.id }];
    }

    if (path.startsWith("/applications/")) return [200, []];
    return notFound(0, `No fake route for ${method} ${path}`);
  }
}
