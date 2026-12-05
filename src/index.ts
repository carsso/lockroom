import { serve } from "@hono/node-server";
import { config } from "./config.js";
import { migrate } from "./db.js";
import { registerCommands } from "./discord/interactions.js";
import { app } from "./server.js";
import { logError } from "./log.js";

await migrate();
await registerCommands().catch((err) => logError("Slash command registration failed", err));

serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  console.log(`Lockroom listening on :${info.port} (${config.publicUrl})`);
});

process.on("unhandledRejection", (err) => logError("Unhandled rejection", err));
