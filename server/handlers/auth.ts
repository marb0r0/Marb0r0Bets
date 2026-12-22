import { createHmac } from "node:crypto";
import {
  clearSessionCookie,
  createSessionToken,
  getSessionCookieName,
  isAuthConfigured,
  isUserLoginConfigured,
  passwordMatches,
  requireSameOrigin,
  sessionCookieOptions,
  sessionRole,
  type SessionRole,
} from "../auth.ts";
import { ensureLoginAttemptsTable, getSql } from "../db.ts";
import {
  applySecurityHeaders,
  getClientAddress,
  parseJsonBody,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_FALLBACK_KEYS = 500;
let lastCleanupAt = 0;
const fallbackAttempts = new Map<string, { attempts: number; startedAt: number }>();

function consumeFallbackLoginAttempt(addressKey: string): { allowed: boolean; retryAfter: number } {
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
    return { allowed: true, retryAfter: Math.ceil(LOGIN_WINDOW_MS / 1000) };
  }
  const nextAttempts = existing.attempts + 1;
  fallbackAttempts.set(addressKey, { attempts: nextAttempts, startedAt: existing.startedAt });
  return {
    allowed: nextAttempts <= LOGIN_MAX_ATTEMPTS,
    retryAfter: Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - existing.startedAt)) / 1000)),
  };
}

async function consumeLoginAttempt(req: ApiRequest): Promise<{ allowed: boolean; retryAfter: number }> {
  const addressKey = createHmac("sha256", process.env.APP_SESSION_SECRET || "")
    .update(getClientAddress(req))
    .digest("hex");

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
    return {
      allowed: attempts <= LOGIN_MAX_ATTEMPTS,
      retryAfter: Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - startedAt)) / 1000)),
    };
  };

  try {
    return await runDbCheck();
  } catch (firstError) {
    console.warn("login rate limit db retry after error:", firstError instanceof Error ? firstError.message : "unknown");
    try {
      return await runDbCheck();
    } catch (retryError) {
      console.error("login rate limit db fallback active:", retryError instanceof Error ? retryError.message : "unknown");
      return consumeFallbackLoginAttempt(addressKey);
    }
  }
}

function resolveAction(req: ApiRequest): string {
  const qAction = readQueryString(req, "action");
  if (qAction) return qAction;
  try {
    const pathname = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").pathname;
    return pathname.replace(/^\/api\/auth\/?/, "").split("/")[0] || "";
  } catch {
    return "";
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  const action = resolveAction(req);

  if (action === "session") {
    if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
    if (!isAuthConfigured() || !process.env.DATABASE_URL) {
      return res.status(503).json({ authenticated: false, error: "auth_not_configured" });
    }
    const role = sessionRole(req);
    return res.status(200).json({ authenticated: Boolean(role), role });
  }

  if (action === "login") {
    if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
    if (!isAuthConfigured() || !process.env.DATABASE_URL) {
      return res.status(503).json({ error: "auth_not_configured" });
    }
    if (!requireSameOrigin(req, res)) return;

    const body = parseJsonBody(req);
    if (!body) {
      return res.status(400).json({ error: "invalid_payload" });
    }
    const role: SessionRole = body.role === "user" ? "user" : "admin";
    if (role === "user" && !isUserLoginConfigured()) return res.status(503).json({ error: "user_login_not_configured" });

    try {
      const rate = await consumeLoginAttempt(req);
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.retryAfter));
        return res.status(429).json({ error: "too_many_login_attempts", retryAfter: rate.retryAfter });
      }
      const password = typeof body.password === "string" ? body.password : "";
      if (!passwordMatches(password, role)) {
        return res.status(401).json({ error: "invalid_credentials" });
      }
      res.setHeader("Set-Cookie", `${getSessionCookieName()}=${createSessionToken(role)}; ${sessionCookieOptions()}`);
      return res.status(200).json({ authenticated: true, role });
    } catch (error) {
      console.error("login rate limit error", error);
      return res.status(503).json({ error: "login_temporarily_unavailable" });
    }
  }

  if (action === "logout") {
    if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
    if (!requireSameOrigin(req, res)) return;
    res.setHeader("Set-Cookie", `${getSessionCookieName()}=; ${clearSessionCookie()}`);
    return res.status(200).json({ authenticated: false });
  }

  return res.status(404).json({ error: "not_found" });
}
