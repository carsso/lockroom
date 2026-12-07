import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch } from "../test/helpers";
import { api, ApiError, avatarUrl, generateCode, guildIcon, hex, initials, loadMe, logout, relative, session } from "./api";
import { setLang } from "./i18n";

const me = { user: { id: "1", username: "u", avatar: null }, owner: false, csrf: "tok" };

describe("guildIcon and avatarUrl", () => {
  it("builds a PNG icon URL, GIF when animated, null without icon", () => {
    expect(guildIcon({ id: "5", icon: "abc" })).toBe("https://cdn.discordapp.com/icons/5/abc.png?size=96");
    expect(guildIcon({ id: "5", icon: "a_abc" }, 64)).toBe("https://cdn.discordapp.com/icons/5/a_abc.gif?size=64");
    expect(guildIcon({ id: "5", icon: null })).toBeNull();
  });

  it("uses the custom avatar when set", () => {
    expect(avatarUrl({ id: "42", avatar: "hash" })).toBe("https://cdn.discordapp.com/avatars/42/hash.png?size=64");
  });

  it("derives the default avatar from the snowflake", () => {
    const id = "80351110224678912";
    const n = Number((BigInt(id) >> 22n) % 6n);
    expect(avatarUrl({ id, avatar: null })).toBe(`https://cdn.discordapp.com/embed/avatars/${n}.png`);
    for (const x of ["0", "1", "4194304", "999999999999999999"]) {
      expect(avatarUrl({ id: x, avatar: null })).toMatch(/\/embed\/avatars\/[0-5]\.png$/);
    }
  });
});

describe("hex and initials", () => {
  it("formats colors as six-digit hex", () => {
    expect(hex(0)).toBe("#000000");
    expect(hex(0xff)).toBe("#0000ff");
    expect(hex(0x5865f2)).toBe("#5865f2");
  });

  it("takes up to three uppercase initials", () => {
    expect(initials("my cool server")).toBe("MCS");
    expect(initials("a b c d e")).toBe("ABC");
    expect(initials("solo")).toBe("S");
    expect(initials("  spaced   out ")).toBe("SO");
    expect(initials("élan vital")).toBe("ÉV");
  });
});

describe("relative", () => {
  const now = new Date("2026-06-15T12:00:00Z");
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const ago = (secs: number) => new Date(now.getTime() - secs * 1000);

  it("says never for empty dates", () => {
    expect(relative(null)).toBe("never");
    expect(relative(undefined)).toBe("never");
    expect(relative("")).toBe("never");
  });

  it("says just now under a minute, either way", () => {
    expect(relative(ago(30))).toBe("just now");
    expect(relative(ago(-30))).toBe("just now");
  });

  it("picks the largest fitting unit", () => {
    expect(relative(ago(60))).toBe("1 minute ago");
    expect(relative(ago(5 * 60))).toBe("5 minutes ago");
    expect(relative(ago(3 * 3600))).toBe("3 hours ago");
    expect(relative(ago(86400))).toBe("yesterday");
    expect(relative(ago(3 * 86400))).toBe("3 days ago");
    expect(relative(ago(60 * 86400))).toBe("2 months ago");
    expect(relative(ago(2 * 365 * 86400))).toBe("2 years ago");
    expect(relative(ago(-2 * 3600))).toBe("in 2 hours");
  });

  it("accepts ISO strings and follows the language", () => {
    expect(relative(ago(3 * 86400).toISOString())).toBe("3 days ago");
    setLang("fr");
    expect(relative(ago(3 * 86400))).toBe("il y a 3 jours");
    expect(relative(ago(5))).toBe("à l'instant");
    expect(relative(null)).toBe("jamais");
  });
});

describe("generateCode", () => {
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  it("has the XXXX-XXXX-XXXX shape with no look-alike characters", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(code).not.toMatch(/[01IO]/);
    }
  });

  it("uses crypto randomness and maps bytes onto the alphabet", () => {
    const spy = vi.spyOn(crypto, "getRandomValues").mockImplementation((arr) => {
      (arr as Uint8Array).set([0, 1, 2, 3, 31, 32, 33, 255, 8, 9, 10, 11]);
      return arr;
    });
    const expected = [0, 1, 2, 3, 31, 0, 1, 31, 8, 9, 10, 11].map((i) => ALPHABET[i]).join("");
    expect(generateCode()).toBe(`${expected.slice(0, 4)}-${expected.slice(4, 8)}-${expected.slice(8)}`);
    expect(spy).toHaveBeenCalledOnce();
  });

  it("spreads over the whole alphabet", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) for (const c of generateCode().replace(/-/g, "")) seen.add(c);
    expect(seen.size).toBe(ALPHABET.length);
  });
});

describe("api()", () => {
  let loc: { pathname: string; search: string; hash: string; href: string };
  beforeEach(() => {
    loc = { pathname: "/guilds/1", search: "", hash: "", href: "" };
    vi.stubGlobal("location", loc);
  });

  const headersOf = (fn: ReturnType<typeof mockFetch>, call = 0) => fn.mock.calls[call]![1]!.headers as Record<string, string>;

  it("prefixes /api, sends the language, time zone and same-origin credentials, returns JSON", async () => {
    const fn = mockFetch({ "GET /api/things": { ok: 1 } });
    setLang("fr");
    await expect(api("/things")).resolves.toEqual({ ok: 1 });
    const init = fn.mock.calls[0]![1]!;
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBeUndefined();
    expect(headersOf(fn)).toEqual({ "X-Lang": "fr", "X-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone });
  });

  it("serializes a body as JSON", async () => {
    const fn = mockFetch({ "POST /api/things": {} });
    await api("/things", { method: "POST", body: { a: 1 } });
    const init = fn.mock.calls[0]![1]!;
    expect(init.body).toBe('{"a":1}');
    expect(headersOf(fn)["Content-Type"]).toBe("application/json");
  });

  it("sends the CSRF token only on non-GET requests with a session", async () => {
    const fn = mockFetch({ "GET /api/x": {}, "DELETE /api/x": {}, "PATCH /api/x": {} });
    await api("/x", { method: "DELETE" });
    expect(headersOf(fn, 0)["X-CSRF-Token"]).toBeUndefined();
    session.me = me;
    await api("/x");
    expect(headersOf(fn, 1)["X-CSRF-Token"]).toBeUndefined();
    await api("/x", { method: "PATCH", body: {} });
    expect(headersOf(fn, 2)["X-CSRF-Token"]).toBe("tok");
  });

  it("throws ApiError with the server message and fix link", async () => {
    const fix = { url: "https://x.test/invite", label: "Fix it" };
    mockFetch({ "GET /api/x": json({ error: "Nope", fix }, 403) });
    const err = await api("/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, message: "Nope", fix });
  });

  it("falls back to a translated status message for empty or non-JSON errors", async () => {
    mockFetch({ "GET /api/x": new Response("<html>bad gateway</html>", { status: 502 }) });
    await expect(api("/x")).rejects.toMatchObject({ status: 502, message: "Error 502" });
    setLang("fr");
    mockFetch({ "GET /api/x": json({}, 500) });
    await expect(api("/x")).rejects.toMatchObject({ message: "Erreur 500" });
  });

  it("returns {} for a successful empty body", async () => {
    mockFetch({ "DELETE /api/x": new Response(null, { status: 204 }) });
    await expect(api("/x", { method: "DELETE" })).resolves.toEqual({});
  });

  it("on 401 clears the session and sends the user to login with next", async () => {
    session.me = me;
    mockFetch({ "GET /api/x": json({ error: "Signed out" }, 401) });
    await expect(api("/x")).rejects.toMatchObject({ status: 401, message: "Signed out" });
    expect(session.me).toBeNull();
    expect(loc.href).toBe("/login?next=%2Fguilds%2F1");
  });

  it("on 401 keeps the query and hash in next", async () => {
    Object.assign(loc, { search: "?tab=codes", hash: "#b2" });
    mockFetch({ "GET /api/x": json({}, 401) });
    await expect(api("/x")).rejects.toMatchObject({ status: 401 });
    expect(loc.href).toBe(`/login?next=${encodeURIComponent("/guilds/1?tab=codes#b2")}`);
  });

  it("on 401 does not redirect when already on the login page", async () => {
    loc.pathname = "/login";
    mockFetch({ "GET /api/x": json({}, 401) });
    await expect(api("/x")).rejects.toBeInstanceOf(ApiError);
    expect(loc.href).toBe("");
  });
});

describe("loadMe and logout", () => {
  it("loadMe stores the user and marks the session loaded", async () => {
    mockFetch({ "GET /api/me": me });
    await expect(loadMe()).resolves.toEqual(me);
    expect(session).toMatchObject({ me, loaded: true });
  });

  it("loadMe swallows errors and leaves no user", async () => {
    vi.stubGlobal("location", { pathname: "/login", search: "", hash: "", href: "" });
    session.me = me;
    mockFetch({ "GET /api/me": json({}, 401) });
    await expect(loadMe()).resolves.toBeNull();
    expect(session).toMatchObject({ me: null, loaded: true });
  });

  it("logout posts, clears the session and goes to login", async () => {
    const loc = { pathname: "/", search: "", hash: "", href: "" };
    vi.stubGlobal("location", loc);
    session.me = me;
    const fn = mockFetch({ "POST /auth/logout": {} });
    await logout();
    expect(fn).toHaveBeenCalledWith("/auth/logout", { method: "POST" });
    expect(session.me).toBeNull();
    expect(loc.href).toBe("/login");
  });
});
