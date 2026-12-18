import { requireSameOrigin, requireSession } from "../auth.ts";
import { AiServiceError, runAiAnalysis } from "../ai.ts";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientAddress,
  parseJsonBody,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

const AI_RATE_LIMIT_MAX = 12;
const AI_RATE_LIMIT_WINDOW_MS = 60_000;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!requireSameOrigin(req, res)) return;
  // Fail closed: AI requests must never bypass authentication when secrets are missing.
  if (!requireSession(req, res)) return;

  const rate = checkRateLimit(`ai:${getClientAddress(req)}`, AI_RATE_LIMIT_MAX, AI_RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter));
    return res.status(429).json({
      error: "ai_rate_limited",
      message: "Demasiados pedidos seguidos à IA. Aguarda alguns segundos.",
      retryAfter: rate.retryAfter,
    });
  }

  const body = parseJsonBody(req);
  if (!body) {
    return res.status(400).json({ error: "invalid_payload", message: "Corpo do pedido inválido." });
  }

  try {
    const result = await runAiAnalysis(body);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AiServiceError) {
      return res.status(err.status).json({ error: err.code, message: err.message });
    }
    console.error("ai analyze error", err);
    return res.status(502).json({
      error: "gemini_upstream_error",
      message: "Erro inesperado ao consultar o serviço de IA.",
    });
  }
}
