
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const optional = (name: string) => process.env[name]?.trim() || null;

export const config = {
  appId: required("DISCORD_APP_ID"),
  publicKey: required("DISCORD_PUBLIC_KEY"),
  clientSecret: required("DISCORD_CLIENT_SECRET"),
  token: required("DISCORD_TOKEN"),
  publicUrl: required("PUBLIC_URL").replace(/\/+$/, ""),
  databaseUrl: databaseUrlFrom(process.env),
  /** Base of Discord's API; tests point it at a local fake. */
  discordApi: (optional("DISCORD_API_URL") ?? "https://discord.com/api").replace(/\/+$/, ""),
  port: Number(process.env.PORT ?? 3000),
  /** Listen address; 127.0.0.1 when the container shares the host network. */
  host: optional("HOST") ?? "0.0.0.0",
  ownerIds: new Set((process.env.OWNER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean)),
  devGuildId: process.env.DEV_GUILD_ID || undefined,
  encryptionKey: encryptionKey(),
  /** Shown on the public legal page. No publisher: published anonymously, identity given to the host. */
  legal: {
    publisher: optional("LEGAL_PUBLISHER"),
    contact: optional("LEGAL_CONTACT"),
    hostName: optional("LEGAL_HOST_NAME"),
    hostAddress: optional("LEGAL_HOST_ADDRESS"),
    hostPhone: optional("LEGAL_HOST_PHONE"),
  },
};

/** DATABASE_URL overrides; otherwise the compose database, from POSTGRES_PASSWORD alone. */
export function databaseUrlFrom(env: NodeJS.ProcessEnv): string {
  const url = env.DATABASE_URL?.trim();
  if (url) return url;
  const password = env.POSTGRES_PASSWORD?.trim();
  if (!password) throw new Error("Missing environment variable POSTGRES_PASSWORD");
  return `postgres://lockroom:${encodeURIComponent(password)}@${env.POSTGRES_HOST?.trim() || "postgres"}:5432/lockroom`;
}

function encryptionKey(): Buffer {
  const key = Buffer.from(required("ENCRYPTION_KEY"), "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)");
  return key;
}

export const secureCookies = config.publicUrl.startsWith("https://");
