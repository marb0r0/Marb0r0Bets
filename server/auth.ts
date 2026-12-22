import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";

export const SESSION_COOKIE = "mb_session";
const PROD_HOST_SESSION_COOKIE = "__Host-mb_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export function getSessionCookieName(): string {
  return process.env.VERCEL_ENV === "production"
    ? PROD_HOST_SESSION_COOKIE
    : SESSION_COOKIE;
}

function secret(): string {
  return process.env.APP_SESSION_SECRET || "";
}

export type SessionRole = "admin" | "user";

/** A palavra-passe entra na assinatura: ao mudá-la na Vercel, as sessões abertas com a antiga deixam de valer. */
function signature(value: string, role: SessionRole): string {
  return createHmac("sha256", `${secret()}|${role}|${configuredPassword(role)}`).update(value).digest("base64url");
}

function configuredPassword(role: SessionRole): string {
  const prefix = role === "admin" ? "APP_ACCESS" : "APP_USER";
  return (process.env[`${prefix}_PASSWORD_HASH`] || "").trim() || process.env[`${prefix}_PASSWORD`] || "";
}

function digestValue(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function sessionCookieOptions(): string {
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + SESSION_TTL_SECONDS,
    ...(isProd ? ["Secure"] : []),
  ].join("; ");
}

export function clearSessionCookie(): string {
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    ...(isProd ? ["Secure"] : []),
  ].join("; ");
}

function activeSessionVersion(): string {
  const raw = (process.env.APP_SESSION_VERSION || "1").trim();
  return /^[a-z0-9_-]{1,16}$/i.test(raw) ? raw : "1";
}

export function createSessionToken(role: SessionRole = "admin"): string {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const version = activeSessionVersion();
  const payload = `${expires}.${randomBytes(18).toString("base64url")}.${version}.${role}`;
  return `${payload}.${signature(payload, role)}`;
}

/** Só o admin. O que os utilizadores normais também podem usar pede-o com `sessionRole`. */
export const hasValidSession = (req: Pick<ApiRequest, "headers">): boolean => sessionRole(req) === "admin";

export function sessionRole(req: Pick<ApiRequest, "headers">): SessionRole | null {
  if (!isAuthConfigured()) return null;
  const cookieHeader = req.headers?.cookie;
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : String(cookieHeader || "");
  const activeName = getSessionCookieName();
  const cookies = raw.split(";").map((part) => part.trim());
  const token =
    cookies.find((part) => part.startsWith(`${activeName}=`))?.slice(activeName.length + 1) ??
    (process.env.VERCEL_ENV === "production"
      ? undefined
      : cookies.find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1));
  if (!token) return null;
  // expires.nonce.version.role.sig: as sessões antigas não diziam quem era e têm de entrar outra vez.
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [expiresRaw, , version, role, sig] = parts;
  if (role !== "admin" && role !== "user") return null;
  if (role === "user" && !isUserLoginConfigured()) return null;
  const expected = Buffer.from(signature(parts.slice(0, -1).join("."), role));
  const supplied = Buffer.from(sig);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  if (version !== activeSessionVersion()) return null;
  const expires = Number(expiresRaw);
  return Number.isSafeInteger(expires) && expires > Math.floor(Date.now() / 1000) ? role : null;
}

const SCRYPT_KEY_LENGTH = 64;

export function hashPasswordScrypt(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEY_LENGTH).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyScryptHash(stored: string, candidate: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex || !/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) {
    return false;
  }
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length < 32) return false;
  try {
    const derived = scryptSync(candidate, saltHex, expected.length);
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** Os utilizadores só veem jogos e prognósticos, por isso a palavra-passe deles pode ser mais curta. */
const MIN_LENGTH: Record<SessionRole, number> = { admin: 16, user: 8 };

export function passwordMatches(candidate: unknown, role: SessionRole = "admin"): boolean {
  if (typeof candidate !== "string" || !candidate) return false;
  const configured = configuredPassword(role);
  if (configured.startsWith("scrypt:")) return verifyScryptHash(configured, candidate);
  if (configured.length < MIN_LENGTH[role]) return false;
  // Legacy fallback: hash both sides with SHA-256 so timingSafeEqual always compares fixed 32-byte buffers.
  return timingSafeEqual(digestValue(configured), digestValue(candidate));
}

const hasPassword = (role: SessionRole) => {
  const configured = configuredPassword(role);
  return configured.startsWith("scrypt:") || configured.length >= MIN_LENGTH[role];
};

export function isAuthConfigured(): boolean {
  return hasPassword("admin") && (process.env.APP_SESSION_SECRET || "").length >= 32;
}

/** Uma palavra-passe igual à do admin não conta: qualquer utilizador podia entrar como admin. */
export function isUserLoginConfigured(): boolean {
  const user = configuredPassword("user");
  return isAuthConfigured() && hasPassword("user") && user !== configuredPassword("admin") && (user.startsWith("scrypt:") || !passwordMatches(user));
}

type JsonStatusResponse = { status(code: number): { json(body: unknown): unknown } };

export function requireSameOrigin(
  req: Pick<ApiRequest, "headers">,
  res: JsonStatusResponse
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
  res: JsonStatusResponse,
  minimum: SessionRole = "admin"
): boolean {
  if (!isAuthConfigured()) {
    res.status(503).json({ error: "auth_not_configured" });
    return false;
  }
  const role = sessionRole(req);
  if (!role) {
    res.status(401).json({ error: "unauthorized" });
    return false;
  }
  if (minimum === "admin" && role !== "admin") {
    res.status(403).json({ error: "admin_only" });
    return false;
  }
  return true;
}
