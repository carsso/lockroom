/**
 * Interactions arrive over HTTP, so the gateway isn't needed to work. This connection only
 * makes Discord show the bot online. No intent: Discord sends it next to nothing.
 */
import { WebSocketManager, WebSocketShardEvents, type WebSocketManagerOptions } from "@discordjs/ws";
import { ActivityType, PresenceUpdateStatus, type GatewayPresenceUpdateData } from "discord-api-types/v10";
import { config } from "../config.js";
import { logError } from "../log.js";
import { rest } from "./rest.js";

export const presence: GatewayPresenceUpdateData = {
  status: PresenceUpdateStatus.Online,
  since: null,
  afk: false,
  activities: [{ name: "Custom Status", type: ActivityType.Custom, state: "🔐 /lockroom" }],
};

type Manager = Pick<WebSocketManager, "on" | "connect" | "destroy">;
type Factory = (options: Partial<WebSocketManagerOptions> & Pick<WebSocketManagerOptions, "token" | "intents" | "rest">) => Manager;

const defaultFactory: Factory = (options) => new WebSocketManager(options);

/** Connects, retrying until the first connection works; the manager reconnects by itself after that. */
export async function connectGateway(make: Factory = defaultFactory, retryMs = 30_000): Promise<Manager> {
  const manager = make({ token: config.token, intents: 0, rest, initialPresence: presence });
  manager.on(WebSocketShardEvents.Error, (err) => logError("Gateway error", err));
  manager.on(WebSocketShardEvents.Ready, () => console.log("Gateway connected: shown online"));
  for (;;) {
    try {
      await manager.connect();
      return manager;
    } catch (err) {
      logError("Gateway connection failed, retrying", err);
      await new Promise((r) => setTimeout(r, retryMs));
    }
  }
}
