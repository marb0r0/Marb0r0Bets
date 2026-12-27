import { conversaTurn } from "../conversa.ts";
import { applySecurityHeaders, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

/** A conversa das apostas ao vivo, igual para todos. Ler também a faz avançar, no máximo uma vez a cada 45 segundos. */
export default async function conversaHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  try {
    const feed = await conversaTurn();
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
    return res.status(200).json({ conversa: feed });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "unavailable" });
  }
}
