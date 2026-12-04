import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

/** Lenient mode ignores case, accents and repeated spaces. */
export function normalize(input: string, caseSensitive: boolean): string {
  const trimmed = input.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (caseSensitive) return trimmed;
  return trimmed.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}

export function encryptCode(code: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

export function decryptCode(stored: string, key: Buffer): string {
  const [version, iv, tag, data] = stored.split(":");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unknown code format");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

const digest = (s: string) => createHash("sha256").update(s).digest();

export function codesMatch(input: string, expected: string, caseSensitive: boolean): boolean {
  return timingSafeEqual(digest(normalize(input, caseSensitive)), digest(normalize(expected, caseSensitive)));
}

/** Codes created before encryption were scrypt hashes; they still work but can't be shown. */
export async function checkLegacyHash(input: string, stored: string, caseSensitive: boolean): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await new Promise<Buffer>((resolve, reject) =>
    scryptCb(normalize(input, caseSensitive), Buffer.from(salt, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) }, (err, k) =>
      err ? reject(err) : resolve(k),
    ),
  );
  return timingSafeEqual(key, expected);
}
