import { createHash } from "node:crypto";

export type QueryValue = string | string[] | undefined;

export interface ApiRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, QueryValue>;
  body?: unknown;
  socket?: { remoteAddress?: string };
  [key: string]: unknown;
}

export interface ApiResponse {
  setHeader(name: string, value: string): unknown;
  status(code: number): ApiResponse;
  json(body: unknown): unknown;
  end?(body?: unknown): unknown;
  [key: string]: unknown;
}

export type ApiHandler = (req: ApiRequest, res: ApiResponse) => unknown | Promise<unknown>;

export function parseJsonBody(req: ApiRequest): Record<string, unknown> | null {
  let raw: unknown = req.body;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

export function readQueryString(req: ApiRequest, key: string): string {
  const qVal = req.query?.[key];
  if (Array.isArray(qVal)) {
    const first = qVal[0];
    if (typeof first === "string") return first.trim();
  } else if (typeof qVal === "string") {
    return qVal.trim();
  }
  try {
    const params = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").searchParams;
    return (params.get(key) ?? "").trim();
  } catch {
    return "";
  }
}

export function sendMethodNotAllowed(res: ApiResponse, allowed: string): unknown {
  res.setHeader("Allow", allowed);
  res.setHeader("Cache-Control", "no-store");
  return res.status(405).json({ error: "method_not_allowed" });
}

export function getClientAddress(req: ApiRequest): string {
  const vercelForwarded = req.headers?.["x-vercel-forwarded-for"];
  const rawVercel = Array.isArray(vercelForwarded) ? vercelForwarded[0] : vercelForwarded;
  if (typeof rawVercel === "string" && rawVercel.trim()) {
    const firstIp = rawVercel.split(",")[0]?.trim() ?? "";
    if (/^[a-fA-F0-9:.]{3,64}$/.test(firstIp)) {
      return firstIp;
    }
  }
  const forwarded = req.headers?.["x-forwarded-for"];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof rawForwarded === "string" && rawForwarded.trim()) {
    const firstIp = rawForwarded.split(",")[0]?.trim() ?? "";
    if (/^[a-fA-F0-9:.]{3,64}$/.test(firstIp)) {
      return firstIp;
    }
  }
  const realIp = req.headers?.["x-real-ip"];
  const rawReal = Array.isArray(realIp) ? realIp[0] : realIp;
  if (typeof rawReal === "string" && rawReal.trim()) {
    return rawReal.trim().slice(0, 128);
  }
  const remote = req.socket?.remoteAddress;
  return typeof remote === "string" && remote.trim() ? remote.trim().slice(0, 128) : "unknown";
}

export function applySecurityHeaders(
  res: Pick<ApiResponse, "setHeader">,
  options?: { includeCsp?: boolean }
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  if (options?.includeCsp) {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://site.api.espn.com https://sports.core.api.espn.com; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
  }
}

export function computeEtag(payload: unknown): string {
  const hash = createHash("sha256").update(JSON.stringify(payload ?? {})).digest("base64url").slice(0, 24);
  return `"${hash}"`;
}

export function matchesIfNoneMatch(req: ApiRequest, etag: string): boolean {
  const header = req.headers?.["if-none-match"];
  const raw = Array.isArray(header) ? header.join(",") : typeof header === "string" ? header : "";
  if (!raw) return false;
  return raw
    .split(",")
    .map((part) => part.trim())
    .some((candidate) => candidate === "*" || candidate === etag || candidate === `W/${etag}`);
}

type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();
const MAX_RATE_BUCKETS = 2000;

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): { allowed: boolean; retryAfter: number; remaining: number } {
  if (rateBuckets.size > MAX_RATE_BUCKETS) {
    for (const [bucketKey, bucket] of rateBuckets.entries()) {
      if (bucket.resetAt <= now) rateBuckets.delete(bucketKey);
    }
    if (rateBuckets.size > MAX_RATE_BUCKETS) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest) rateBuckets.delete(oldest);
    }
  }

  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0, remaining: Math.max(0, maxRequests - 1) };
  }

  existing.count += 1;
  const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count <= maxRequests,
    retryAfter,
    remaining: Math.max(0, maxRequests - existing.count),
  };
}

export function resetRateLimits(): void {
  rateBuckets.clear();
}
