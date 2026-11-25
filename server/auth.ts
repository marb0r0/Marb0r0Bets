// @ts-nocheck
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "mb_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function secret() {
  return process.env.APP_SESSION_SECRET || "";
}

function signature(value) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function sessionCookieOptions() {
  return ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=" + SESSION_TTL_SECONDS,
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : [])].join("; ");
}

export function clearSessionCookie() {
  return ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0",
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : [])].join("; ");
}

export function createSessionToken() {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = expires + "." + randomBytes(18).toString("base64url");
  return payload + "." + signature(payload);
}

export function hasValidSession(req) {
  if (!isAuthConfigured()) return false;
  const raw = String(req.headers?.cookie || "");
  const token = raw.split(";").map((part) => part.trim()).find((part) => part.startsWith(SESSION_COOKIE + "="))?.slice(SESSION_COOKIE.length + 1);
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const payload = parts.slice(0, 2).join(".");
  const expected = Buffer.from(signature(payload));
  const supplied = Buffer.from(parts[2]);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false;
  const expires = Number(parts[0]);
  return Number.isSafeInteger(expires) && expires > Math.floor(Date.now() / 1000);
}

export function passwordMatches(candidate) {
  const configured = process.env.APP_ACCESS_PASSWORD || "";
  if (configured.length < 16 || !candidate) return false;
  const a = Buffer.from(configured);
  const b = Buffer.from(String(candidate));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isAuthConfigured() {
  return Boolean((process.env.APP_ACCESS_PASSWORD || "").length >= 16 && (process.env.APP_SESSION_SECRET || "").length >= 32);
}

export function requireSameOrigin(req, res) {
  const origin = req.headers?.origin;
  const hostCandidates = [req.headers?.["x-forwarded-host"], req.headers?.host]
    .filter((value) => typeof value === "string" && value.trim().length > 0)
    .map((value) => String(value).split(",")[0].trim());
  if (!origin || !hostCandidates.length) {
    res.status(403).json({ error: "origin_required" });
    return false;
  }
  try {
    const parsed = new URL(origin);
    if (!hostCandidates.includes(parsed.host)) {
      res.status(403).json({ error: "origin_mismatch" });
      return false;
    }
  } catch {
    res.status(403).json({ error: "invalid_origin" });
    return false;
  }
  return true;
}

export function requireSession(req, res) {
  if (!isAuthConfigured()) {
    res.status(503).json({ error: "auth_not_configured" });
    return false;
  }
  if (!hasValidSession(req)) {
    res.status(401).json({ error: "unauthorized" });
    return false;
  }
  return true;
}
