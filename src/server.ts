import { serveStatic } from "@hono/node-server/serve-static";
import { InteractionType, type APIInteraction } from "discord-api-types/v10";
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { config } from "./config.js";
import { handleInteraction } from "./discord/interactions.js";
import { loadPublicKey, verifySignature } from "./discord/verify.js";
import { api } from "./web/api.js";
import { auth } from "./web/auth.js";

const publicKey = loadPublicKey(config.publicKey);
const webRoot = new URL("../web/dist/", import.meta.url);

export const app = new Hono();

app.get("/health", (c) => c.text("ok"));

app.post("/interactions", async (c) => {
  const signature = c.req.header("x-signature-ed25519") ?? "";
  const timestamp = c.req.header("x-signature-timestamp") ?? "";
  const body = await c.req.text();
  if (!verifySignature(publicKey, body, signature, timestamp)) return c.text("invalid request signature", 401);
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return c.text("stale request", 401);

  const interaction = JSON.parse(body) as APIInteraction;
  const started = Date.now();
  const response = await handleInteraction(interaction);
  if (interaction.type !== InteractionType.Ping) {
    const name = "data" in interaction && interaction.data && ("custom_id" in interaction.data ? interaction.data.custom_id : "name" in interaction.data ? interaction.data.name : "");
    console.log(`interaction type=${interaction.type} ${name} guild=${interaction.guild_id ?? "-"} ${Date.now() - started}ms`);
  }
  return c.json(response);
});

app.route("/auth", auth);
app.route("/api", api);

// Built Vue app; unknown paths fall back to index.html for client-side routing.
app.use("/assets/*", serveStatic({ root: new URL("./", webRoot).pathname }));
app.use("/favicon.svg", serveStatic({ root: new URL("./", webRoot).pathname }));
let indexHtml: string | null = null;
app.get("*", async (c) => {
  indexHtml ??= await readFile(new URL("index.html", webRoot), "utf8").catch(() => null);
  return indexHtml ? c.html(indexHtml) : c.text("Frontend not built: run `npm run build`.", 503);
});
