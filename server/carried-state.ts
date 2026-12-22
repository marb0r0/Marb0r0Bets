/**
 * Memória do bot quando a base de dados está parada.
 *
 * O agendador gratuito guarda este bloco cifrado na cache do GitHub Actions e devolve-o na chamada seguinte.
 * A chave sai do CRON_SECRET: sem ele o conteúdo não se lê nem se altera.
 */
import crypto from "node:crypto";
import zlib from "node:zlib";

const key = (secret: string) => Buffer.from(crypto.hkdfSync("sha256", secret, "marb0r0bets", "telegram-state-v1", 32));
const MAX_BYTES = 6_000_000;

export function sealState(state: unknown, secret: string, now = Date.now()): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(secret), iv);
  const plain = zlib.gzipSync(JSON.stringify({ savedAt: now, state }));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function openState<T>(sealed: unknown, secret: string): { savedAt: number; state: T } | null {
  if (typeof sealed !== "string" || sealed.length < 40 || sealed.length > MAX_BYTES || !secret) return null;
  try {
    const raw = Buffer.from(sealed, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(secret), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    const value = JSON.parse(zlib.gunzipSync(plain, { maxOutputLength: 40_000_000 }).toString("utf8")) as { savedAt?: unknown; state?: T };
    return typeof value.savedAt === "number" && value.state ? { savedAt: value.savedAt, state: value.state } : null;
  } catch {
    return null;
  }
}
