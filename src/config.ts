
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const config = {
  appId: required("DISCORD_APP_ID"),
  publicKey: required("DISCORD_PUBLIC_KEY"),
  clientSecret: required("DISCORD_CLIENT_SECRET"),
  token: required("DISCORD_TOKEN"),
  publicUrl: required("PUBLIC_URL").replace(/\/+$/, ""),
  databaseUrl: required("DATABASE_URL"),
  port: Number(process.env.PORT ?? 3000),
  ownerIds: new Set((process.env.OWNER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean)),
  devGuildId: process.env.DEV_GUILD_ID || undefined,
  encryptionKey: encryptionKey(),
};

function encryptionKey(): Buffer {
  const key = Buffer.from(required("ENCRYPTION_KEY"), "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)");
  return key;
}

export const secureCookies = config.publicUrl.startsWith("https://");
