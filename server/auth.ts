import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";

export const SESSION_COOKIE = "mb_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function secret(): string {
  return process.env.APP_SESSION_SECRET || "";
}

function signature(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function digestValue(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function sessionCookieOptions(): string {
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + SESSION_TTL_SECONDS,
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : []),
  ].join("; ");
}

export function clearSessionCookie(): string {
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : []),
  ].join("; ");
}

export function createSessionToken(): string {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `${expires}.${randomBytes(18).toString("base64url")}`;
  return `${payload}.${signature(payload)}`;
}

export function hasValidSession(req: Pick<ApiRequest, "headers">): boolean {
  if (!isAuthConfigured()) return false;
  const cookieHeader = req.headers?.cookie;
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : String(cookieHeader || "");
  const token = raw
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = Buffer.from(signature(payload));
  const supplied = Buffer.from(parts[2] ?? "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false;
  const expires = Number(parts[0]);
  return Number.isSafeInteger(expires) && expires > Math.floor(Date.now() / 1000);
}

export function passwordMatches(candidate: unknown): boolean {
  const configured = process.env.APP_ACCESS_PASSWORD || "";
  if (configured.length < 16 || typeof candidate !== "string" || !candidate) return false;
  // Hash both sides with SHA-256 so timingSafeEqual always compares fixed 32-byte buffers.
  return timingSafeEqual(digestValue(configured), digestValue(candidate));
}

export function isAuthConfigured(): boolean {
  return Boolean(
    (process.env.APP_ACCESS_PASSWORD || "").length >= 16 &&
      (process.env.APP_SESSION_SECRET || "").length >= 32
  );
}

export function requireSameOrigin(
  req: Pick<ApiRequest, "headers">,
  res: Pick<ApiResponse, "status">
): boolean {
  const originHeader = req.headers?.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  const rawForwardedHost = req.headers?.["x-forwarded-host"];
  const rawHost = req.headers?.host;
  const hostCandidates = [
    Array.isArray(rawForwardedHost) ? rawForwardedHost[0] : rawForwardedHost,
    Array.isArray(rawHost) ? rawHost[0] : rawHost,
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.split(",")[0]?.trim() ?? "")
    .filter((value) => value.length > 0);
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

export function requireSession(
  req: Pick<ApiRequest, "headers">,
  res: Pick<ApiResponse, "status">
): boolean {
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
