// @ts-nocheck
import { BETCLIC_PT_SLOTS, type BetclicProbeStatus } from "../../src/lib/betclic-slots.ts";

let cachedBetclicProbe: { status: BetclicProbeStatus; expiresAt: number } | null = null;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const params = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").searchParams;
  const refreshParam = req.query?.refresh ?? params.get("refresh");
  const forceRefresh = refreshParam === "1" || refreshParam === "true";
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
    cachedBetclicProbe = { status: probe, expiresAt: now + 60_000 };
  }

  return res.status(200).json({
    serverNow: new Date().toISOString(),
    probe: cachedBetclicProbe.status,
    slots: BETCLIC_PT_SLOTS,
  });
}
