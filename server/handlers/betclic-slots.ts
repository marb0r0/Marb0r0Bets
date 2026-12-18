import { BETCLIC_PT_SLOTS, type BetclicProbeStatus } from "../../src/lib/betclic-slots.ts";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientAddress,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

let cachedBetclicProbe: { status: BetclicProbeStatus; expiresAt: number } | null = null;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const refreshParam = readQueryString(req, "refresh");
  const forceRefresh = refreshParam === "1" || refreshParam === "true";

  if (forceRefresh) {
    const rate = checkRateLimit(`betclic-refresh:${getClientAddress(req)}`, 6, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter));
      res.setHeader("Cache-Control", "no-store");
      return res.status(429).json({ error: "rate_limited", retryAfter: rate.retryAfter });
    }
  }

  const now = Date.now();
  if (forceRefresh || !cachedBetclicProbe || cachedBetclicProbe.expiresAt <= now) {
    let probe: BetclicProbeStatus;
    try {
      const resp = await fetch("https://www.betclic.pt/casino", {
        method: "HEAD",
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        probe = {
          checkedAt: new Date().toISOString(),
          betclicLiveFeed: "available",
          httpStatus: resp.status,
          note: "Ligação pública betclic.pt/casino alcançada, sem feed de RNG em tempo real (SRIJ).",
        };
      } else {
        probe = {
          checkedAt: new Date().toISOString(),
          betclicLiveFeed: resp.status === 403 ? "blocked_403" : "unreachable",
          httpStatus: resp.status,
          note: `betclic.pt/casino devolveu HTTP ${resp.status} (CloudFront/SRIJ) — catálogo e probabilidades calculados com matemática certificada dos fornecedores.`,
        };
      }
    } catch {
      probe = {
        checkedAt: new Date().toISOString(),
        betclicLiveFeed: "unreachable",
        httpStatus: null,
        note: "betclic.pt/casino indisponível para consulta automática — probabilidades baseadas em frequência matemática certificada.",
      };
    }
    cachedBetclicProbe = { status: probe, expiresAt: now + 5 * 60_000 };
  }

  res.setHeader(
    "Cache-Control",
    forceRefresh ? "no-store" : "public, s-maxage=300, stale-while-revalidate=600"
  );
  return res.status(200).json({
    serverNow: new Date().toISOString(),
    probe: cachedBetclicProbe.status,
    slots: BETCLIC_PT_SLOTS,
  });
}
