// @ts-nocheck
import { createHmac } from "node:crypto";
import { createSessionToken, isAuthConfigured, passwordMatches, requireSameOrigin, SESSION_COOKIE, sessionCookieOptions } from "../../server/auth.ts";
import { getSql } from "../../server/db.ts";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function clientAddress(req) {
  // x-real-ip is set by the hosting proxy; do not trust arbitrary
  // x-forwarded-for values supplied by the client.
  const value = req.headers?.["x-real-ip"] || req.socket?.remoteAddress || "unknown";
  return String(value).trim().slice(0, 128) || "unknown";
}

async function consumeLoginAttempt(req) {
  const addressKey = createHmac("sha256", process.env.APP_SESSION_SECRET)
    .update(clientAddress(req))
    .digest("hex");

  const sql = getSql();
  await sql`CREATE TABLE IF NOT EXISTS marborobets_login_attempts (
    address_key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  // Bound table growth: inactive client keys are no longer useful after a day.
  await sql`DELETE FROM marborobets_login_attempts
    WHERE window_started_at < NOW() - INTERVAL '24 hours'`;
  const rows = await sql`INSERT INTO marborobets_login_attempts (address_key, attempts, window_started_at)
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
    RETURNING attempts, window_started_at`;
  const attempts = Number(rows[0]?.attempts || 0);
  const startedAt = new Date(rows[0]?.window_started_at || Date.now()).getTime();
  return {
    allowed: attempts <= LOGIN_MAX_ATTEMPTS,
    retryAfter: Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (Date.now() - startedAt)) / 1000)),
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!isAuthConfigured() || !process.env.DATABASE_URL) return res.status(503).json({ error: "auth_not_configured" });
  if (!requireSameOrigin(req, res)) return;

  try {
    const rate = await consumeLoginAttempt(req);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter));
      return res.status(429).json({ error: "too_many_login_attempts", retryAfter: rate.retryAfter });
    }
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!passwordMatches(password)) return res.status(401).json({ error: "invalid_credentials" });
    res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + createSessionToken() + "; " + sessionCookieOptions());
    return res.status(200).json({ authenticated: true });
  } catch (error) {
    console.error("login rate limit error", error);
    return res.status(503).json({ error: "login_temporarily_unavailable" });
  }
}
