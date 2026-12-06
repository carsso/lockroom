import { serve } from "@hono/node-server";
import { config } from "./config.js";
import { migrate } from "./db.js";
import { registerCommands } from "./discord/interactions.js";
import { connectGateway } from "./discord/gateway.js";
import { app } from "./server.js";
import { logError } from "./log.js";
import { purgeOldData } from "./panels/store.js";

await migrate();
await registerCommands().catch((err) => logError("Slash command registration failed", err));

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`Lockroom listening on :${info.port} (${config.publicUrl})`);
});

// Only for the online status: a failure here never blocks interactions.
const gateway = connectGateway();
process.once("SIGTERM", () => {
  // Leave the gateway cleanly so Discord shows the bot offline right away.
  void gateway.then((g) => g.destroy()).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});

const purge = () => purgeOldData().catch((err) => logError("Data purge failed", err));
void purge();
setInterval(purge, 15 * 60_000).unref();

process.on("unhandledRejection", (err) => logError("Unhandled rejection", err));
