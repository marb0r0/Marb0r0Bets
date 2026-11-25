// @ts-nocheck
import { requireSameOrigin, requireSession } from "../../server/auth.ts";
import { AiServiceError, runAiAnalysis } from "../../server/ai.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!requireSameOrigin(req, res)) return;
  // Fail closed: AI requests must never bypass authentication when secrets are missing.
  if (!requireSession(req, res)) return;

  try {
    const result = await runAiAnalysis(req.body);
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
