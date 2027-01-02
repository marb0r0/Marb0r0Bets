/** Quantas vezes se pode tentar em cada 15 minutos. O endereço de internet nunca se guarda: só um resumo cifrado. */
import { createHmac } from "node:crypto";
import { ensureLoginAttemptsTable, getSql } from "./db.ts";
import { getClientAddress, type ApiRequest } from "./http-utils.ts";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_FALLBACK_KEYS = 500;
let lastCleanupAt = 0;
const fallbackAttempts = new Map<string, { attempts: number; startedAt: number }>();

type Rate = { allowed: boolean; /** Primeira tentativa acima do limite: só essa fica no registo. */ first: boolean; retryAfter: number };
const rateOf = (attempts: number, max: number, retryAfter: number): Rate => ({ allowed: attempts <= max, first: attempts === max + 1, retryAfter });

function consumeFallbackLoginAttempt(addressKey: string, max: number): Rate {
  const now = Date.now();
  if (fallbackAttempts.size > MAX_FALLBACK_KEYS) {
    for (const [k, v] of fallbackAttempts.entries()) {
      if (now - v.startedAt > LOGIN_WINDOW_MS) fallbackAttempts.delete(k);
    }
    if (fallbackAttempts.size > MAX_FALLBACK_KEYS) {
      const oldest = fallbackAttempts.keys().next().value;
      if (oldest) fallbackAttempts.delete(oldest);
    }
  }
  const existing = fallbackAttempts.get(addressKey);
  if (!existing || now - existing.startedAt >= LOGIN_WINDOW_MS) {
    fallbackAttempts.set(addressKey, { attempts: 1, startedAt: now });
    return rateOf(1, max, Math.ceil(LOGIN_WINDOW_MS / 1000));
  }
  const nextAttempts = existing.attempts + 1;
  fallbackAttempts.set(addressKey, { attempts: nextAttempts, startedAt: existing.startedAt });
  return rateOf(nextAttempts, max, Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - existing.startedAt)) / 1000)));
}

const keyOf = (text: string): string => createHmac("sha256", process.env.APP_SESSION_SECRET || "").update(text).digest("hex");
/** Cada tipo de entrada tem a sua conta, para errar numa não gastar a outra. */
export const attemptKey = (req: ApiRequest, kind: string): string => keyOf(`${kind}|${getClientAddress(req)}`);
/** O mesmo limite, para um email ou para a app toda. */
export const sharedKey = (kind: string, value = ""): string => keyOf(`${kind}|#${value}`);

/** Quem acertou começa do zero. */
export async function clearAttempts(addressKey: string): Promise<void> {
  fallbackAttempts.delete(addressKey);
  if (process.env.DATABASE_URL) try { await getSql()`DELETE FROM marborobets_login_attempts WHERE address_key = ${addressKey}`; } catch { /* passa sozinho ao fim de 15 minutos */ }
}

export async function consumeAttempt(addressKey: string, max: number): Promise<Rate> {
  if (!process.env.DATABASE_URL) return consumeFallbackLoginAttempt(addressKey, max);

  const runDbCheck = async () => {
    const sql = getSql();
    await ensureLoginAttemptsTable(sql);

    const now = Date.now();
    if (now - lastCleanupAt > CLEANUP_INTERVAL_MS) {
      lastCleanupAt = now;
      await sql`DELETE FROM marborobets_login_attempts
        WHERE window_started_at < NOW() - INTERVAL '24 hours'`;
    }

    const rows = (await sql`INSERT INTO marborobets_login_attempts (address_key, attempts, window_started_at)
      VALUES (${addressKey}, 1, NOW())
      ON CONFLICT (address_key) DO UPDATE SET
        attempts = CASE
          WHEN marborobets_login_attempts.window_started_at <= NOW() - INTERVAL '15 minutes' THEN 1
          ELSE marborobets_login_attempts.attempts + 1
        END,
        window_started_at = CASE
          WHEN marborobets_login_attempts.window_started_at <= NOW() - INTERVAL '15 minutes' THEN NOW()
          ELSE marborobets_login_attempts.window_started_at
        END
      RETURNING attempts, window_started_at`) as Array<{ attempts?: number; window_started_at?: string }>;

    const attempts = Number(rows[0]?.attempts || 0);
    const startedAt = new Date(rows[0]?.window_started_at || now).getTime();
    return rateOf(attempts, max, Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - startedAt)) / 1000)));
  };

  try {
    return await runDbCheck();
  } catch (firstError) {
    console.warn("login rate limit db retry after error:", firstError instanceof Error ? firstError.message : "unknown");
    try {
      return await runDbCheck();
    } catch (retryError) {
      console.error("login rate limit db fallback active:", retryError instanceof Error ? retryError.message : "unknown");
      return consumeFallbackLoginAttempt(addressKey, max);
    }
  }
}
