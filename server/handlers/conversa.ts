import { dayTally, tipKey } from "../../src/lib/conversa.ts";
import { cardPng, multiPng, resultPng } from "../cartao-imagem.ts";
import { cardStatus } from "../telegram-cartoes.ts";
import { conversaTurn, lastPrices, readTest } from "../conversa.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

/** A conversa das apostas ao vivo, igual para todos. Ler também a faz avançar, no máximo uma vez a cada 45 segundos. */
export default async function conversaHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  if (readQueryString(req, "odds") === "1") { res.setHeader("Cache-Control", "no-store"); return res.status(200).json({ odds: await lastPrices().catch(() => null), telegram: await cardStatus().catch(() => null) }); }
  // Para a recolha guardar o teste dos tipos em pausa, caso a memória do servidor se perca.
  if (readQueryString(req, "teste") === "1") { res.setHeader("Cache-Control", "public, s-maxage=60"); return res.status(200).json({ apostas: (await readTest().catch(() => null))?.apostas ?? [] }); }
  const wanted = readQueryString(req, "cartao");
  if (wanted) {
    // O mesmo cartão que segue para o Telegram; só de apostas que estão na conversa.
    if (!checkRateLimit(`cartao:${getClientAddress(req)}`, 20, 60_000).allowed) return res.status(429).json({ error: "rate_limited" });
    const feed = await conversaTurn().catch(() => null), multi = feed?.multiplas?.find((m) => m.id === wanted), tip = (feed?.apostas ?? []).filter((t) => wanted === "ultima" || tipKey(t) === wanted).at(-1);
    const decided = tip && (tip.won !== undefined || tip.nula), png = multi ? await multiPng(multi) : tip ? await (decided ? resultPng(tip, dayTally(feed!.apostas, tip)) : cardPng(tip)) : null;
    if (!png) return res.status(404).json({ error: "not_found" });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, s-maxage=30");
    return res.status(200).end?.(png);
  }
  try {
    const feed = await conversaTurn();
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
    return res.status(200).json({ conversa: feed });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "unavailable" });
  }
}
