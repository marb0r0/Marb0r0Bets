import { requireSameOrigin, requireSession } from "../auth.ts";
import { loadManual } from "../dados.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, parseJsonBody, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { saveManual } from "../resultados.ts";

/** Resultados que faltavam. Ler é de todos (a recolha guarda-os para sempre); pôr é só do administrador. */
export default async function resultadosHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST") {
    if (!requireSameOrigin(req, res) || !requireSession(req, res)) return;
    if (!checkRateLimit(`resultado:${getClientAddress(req)}`, 40, 60_000).allowed) return res.status(429).json({ error: "rate_limited" });
    try {
      const saved = await saveManual(parseJsonBody(req) ?? {}, "dono");
      return saved ? res.status(200).json({ resultado: saved }) : res.status(400).json({ error: "invalid_result" });
    } catch { return res.status(503).json({ error: "unavailable" }); }
  }
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  if (!checkRateLimit(`resultados:${getClientAddress(req)}`, 60, 60_000).allowed) return res.status(429).json({ error: "rate_limited" });
  return res.status(200).json({ resultados: await loadManual().catch(() => []) });
}
