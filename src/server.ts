import { serveStatic } from "@hono/node-server/serve-static";
import { InteractionType, type APIInteraction } from "discord-api-types/v10";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { panelImage } from "./panels/service.js";
import { readFile } from "node:fs/promises";
import { config, secureCookies } from "./config.js";
import { handleInteraction } from "./discord/interactions.js";
import { loadPublicKey, verifySignature } from "./discord/verify.js";
import { api } from "./web/api.js";
import { auth } from "./web/auth.js";
import { devIndexHtml, isDev } from "./instance.js";
import { deepHealth } from "./health.js";

const publicKey = loadPublicKey(config.publicKey);
const webRoot = new URL("../web/dist/", import.meta.url);

export const app = new Hono();

app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      // Vue and the Discord preview set inline styles.
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
    xFrameOptions: "DENY",
    strictTransportSecurity: secureCookies ? "max-age=15552000" : false,
  }),
);

app.get("/health", (c) => c.text("ok"));
// For uptime monitors: 503 when the database or Discord can't be reached.
app.get("/health/deep", async (c) => {
  const { ok, database, discord } = await deepHealth();
  return c.json({ status: ok ? "ok" : "down", database, discord }, ok ? 200 : 503);
});

// Signed requests stay valid 5 minutes: remember ids for that long so one can't be replayed.
const recent = new Map<string, number>();
function seen(id: string): boolean {
  const now = Date.now();
  if (recent.size > 10_000) for (const [k, at] of recent) if (now - at > 300_000) recent.delete(k);
  if (recent.has(id)) return true;
  recent.set(id, now);
  return false;
}

// Discord interactions are a few KiB; anything malformed is refused before the body is read.
const MAX_INTERACTION_BYTES = 256 * 1024;

app.post(
  "/interactions",
  async (c, next) => {
    if (!/^[0-9a-f]{128}$/i.test(c.req.header("x-signature-ed25519") ?? "") || !/^\d{1,12}$/.test(c.req.header("x-signature-timestamp") ?? "")) {
      return c.text("invalid request signature", 401);
    }
    await next();
  },
  bodyLimit({ maxSize: MAX_INTERACTION_BYTES, onError: (c) => c.text("payload too large", 413) }),
  async (c) => {
    const signature = c.req.header("x-signature-ed25519") ?? "";
    const timestamp = c.req.header("x-signature-timestamp") ?? "";
    if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300)) return c.text("stale request", 401);
    const body = await c.req.text();
    if (!verifySignature(publicKey, body, signature, timestamp)) return c.text("invalid request signature", 401);

    const interaction = JSON.parse(body) as APIInteraction;
    if (seen(interaction.id)) return c.text("duplicate interaction", 409);
    const started = Date.now();
    const response = await handleInteraction(interaction);
    if (interaction.type !== InteractionType.Ping) {
      const name = "data" in interaction && interaction.data && ("custom_id" in interaction.data ? interaction.data.custom_id : "name" in interaction.data ? interaction.data.name : "");
      console.log(`interaction type=${interaction.type} ${name} guild=${interaction.guild_id ?? "-"} ${Date.now() - started}ms`);
    }
    return c.json(response);
  },
);

app.route("/auth", auth);
app.get("/api/legal", (c) => c.json(config.legal));
app.route("/api", api);

// Public: Discord fetches panel images from here. The hash in the path changes with the image.
app.get("/images/panels/:id/:file", async (c) => {
  const m = /^([0-9a-f]{16})\.(png|jpg|gif|webp)$/.exec(c.req.param("file"));
  const image = m ? await panelImage(c.req.param("id"), m[1]!) : null;
  if (!image) return c.text("Not found", 404);
  return c.body(new Uint8Array(image.data), 200, {
    "content-type": `image/${image.type}`,
    "cache-control": "public, max-age=31536000, immutable",
  });
});

// Built Vue app; unknown paths fall back to index.html for client-side routing.
app.use("/assets/*", serveStatic({ root: new URL("./", webRoot).pathname }));
app.get("/favicon.svg", async (c) => {
  const svg = await readFile(new URL((await isDev()) ? "favicon-dev.svg" : "favicon.svg", webRoot)).catch(() => null);
  return svg ? c.body(new Uint8Array(svg), 200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" }) : c.notFound();
});
let indexHtml: string | null = null;
app.get("*", async (c) => {
  indexHtml ??= await readFile(new URL("index.html", webRoot), "utf8").catch(() => null);
  if (!indexHtml) return c.text("Frontend not built: run `npm run build`.", 503);
  return c.html((await isDev()) ? devIndexHtml(indexHtml) : indexHtml);
});
