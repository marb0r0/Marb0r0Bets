import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isRevoked, sessionId } from "./acessos.ts";
import { secondStepKey } from "./codigo.ts";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";

export const SESSION_COOKIE = "mb_session";
const PROD_HOST_SESSION_COOKIE = "__Host-mb_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
/** Para quem não pede para ficar com a sessão: acaba ao fechar o navegador ou ao fim deste tempo. */
export const SHORT_TTL_SECONDS = 60 * 60 * 12;

export function getSessionCookieName(): string {
  return process.env.VERCEL_ENV === "production"
    ? PROD_HOST_SESSION_COOKIE
    : SESSION_COOKIE;
}

function secret(): string {
  return process.env.APP_SESSION_SECRET || "";
}

export type SessionRole = "admin" | "user";

/** A palavra-passe e a chave do segundo passo entram na assinatura: ao mudá-las na Vercel, as sessões abertas com as antigas deixam de valer. */
function signature(value: string, role: SessionRole, conta?: string): string {
  const second = role === "admin" && secondStepKey() ? `|${secondStepKey()}` : "";
  // Uma conta pessoal não depende da palavra-passe comum: mudá-la não tira ninguém que tenha conta.
  return createHmac("sha256", conta ? `${secret()}|conta|${conta}` : `${secret()}|${role}|${configuredPassword(role)}${second}`).update(value).digest("base64url");
}

function configuredPassword(role: SessionRole): string {
  const prefix = role === "admin" ? "APP_ACCESS" : "APP_USER";
  return (process.env[`${prefix}_PASSWORD_HASH`] || "").trim() || process.env[`${prefix}_PASSWORD`] || "";
}

/** O email do dono, só nas variáveis da Vercel. */
export const adminEmail = (): string => { const v = (process.env.APP_ADMIN_EMAIL || "").trim().toLowerCase(); return v.includes("@") ? v : ""; };
/** Só este email entra como administrador. Enquanto a variável faltar serve a palavra "admin", para o dono não ficar fora da própria app. */
export const isAdminName = (nome: unknown): boolean => typeof nome === "string" && nome.trim().toLowerCase() === (adminEmail() || "admin");

function digestValue(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Sem `seconds`, o cookie desaparece ao fechar o navegador. */
export function sessionCookieOptions(seconds: number | null = SESSION_TTL_SECONDS): string {
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    ...(seconds === null ? [] : ["Max-Age=" + seconds]),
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

export function createSessionToken(role: SessionRole = "admin", seconds = SESSION_TTL_SECONDS, now = Date.now(), conta?: string): string {
  const expires = Math.floor(now / 1000) + seconds;
  const version = activeSessionVersion();
  const payload = `${expires}.${randomBytes(18).toString("base64url")}.${version}.${role}.${now}${conta ? `.${conta}` : ""}`;
  return `${payload}.${signature(payload, role, conta)}`;
}

/** Só o admin. O que os utilizadores normais também podem usar pede-o com `sessionRole`. */
export const hasValidSession = (req: Pick<ApiRequest, "headers">): boolean => sessionRole(req) === "admin";

export const sessionRole = (req: Pick<ApiRequest, "headers">): SessionRole | null => readSession(req)?.papel ?? null;

/** A sessão do pedido, se estiver bem assinada, dentro do prazo e não tiver sido terminada pelo administrador. */
export function readSession(req: Pick<ApiRequest, "headers">): { id: string; papel: SessionRole; criada: number; expira: number; conta?: string } | null {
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
  // expires.nonce.version.role.issued[.conta].sig. Sem o `issued`, a sessão é de antes de 2/1/2027 e durava sempre 7 dias.
  const parts = token.split(".");
  if (parts.length < 5 || parts.length > 7) return null;
  const [expiresRaw, nonce, version, role] = parts, sig = parts[parts.length - 1], conta = parts.length === 7 ? parts[5] : undefined;
  if (role !== "admin" && role !== "user") return null;
  if (conta === "" || (conta && role !== "user")) return null;
  if (role === "user" && !conta && !isUserLoginConfigured()) return null;
  const expected = Buffer.from(signature(parts.slice(0, -1).join("."), role, conta));
  const supplied = Buffer.from(sig);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  if (version !== activeSessionVersion()) return null;
  const expires = Number(expiresRaw);
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return null;
  const session = { id: sessionId(nonce), papel: role as SessionRole, criada: parts.length >= 6 ? Number(parts[4]) : (expires - SESSION_TTL_SECONDS) * 1000, expira: expires * 1000, ...(conta ? { conta } : {}) };
  return isRevoked(session) ? null : session;
}

const SCRYPT_KEY_LENGTH = 64;

export function hashPasswordScrypt(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEY_LENGTH).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyScryptHash(stored: string, candidate: string): boolean {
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

export const passwordIsHashed = (role: SessionRole): boolean => configuredPassword(role).startsWith("scrypt:");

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
