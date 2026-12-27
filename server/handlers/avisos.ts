import { requireSameOrigin, requireSession } from "../auth.ts";
import { dayOf } from "../../src/lib/day-picks.ts";
import { loadPublicPicks } from "../dados.ts";
import { lastPass, pushDayBet, pushKeys, readDevice, register, runAlerts, sendTest, unregister } from "../avisos.ts";
import { conversaTurn } from "../conversa.ts";
import { apiFootballKey } from "../env.ts";
import { sharedMemory } from "../memoria.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, parseJsonBody, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

/** A aposta de hoje, quando a recolha já a escolheu. */
async function dayBet(): Promise<number> {
  if (process.env.RECOMMENDATIONS_PAUSED === "1") return 0;
  const today = dayOf(new Date().toISOString()), file = await loadPublicPicks();
  return pushDayBet(file?.destaques?.find((p) => p.day === today) ?? null);
}
/** O relógio também lê as odds das escolhas, para haver preço de casa e odd de fecho sem ninguém ter a app aberta. */
const bookPrices = async () => (await import("./casas.ts")).bestPrices({ key: apiFootballKey() }, undefined, 2);
/** Registo dos aparelhos (`registar`, `sair`), estado (`estado`) e a passagem do relógio (`passagem`). */
export default async function avisosHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  const action = readQueryString(req, "action");
  if (action === "passagem") {
    // Aberta de propósito: quem a chama não recebe dados nem decide nada, e corre no máximo uma vez a cada 40 segundos.
    if (req.method !== "GET" && req.method !== "POST") return sendMethodNotAllowed(res, "GET, POST");
    const [{ ok, motivo }] = await Promise.all([runAlerts(), conversaTurn().catch(() => null), dayBet().catch(() => 0), bookPrices().catch(() => null)]);
    return res.status(200).json({ ok, memoria: sharedMemory(), ...(motivo === "cedo" ? { motivo } : {}) });
  }
  if (action === "estado") {
    if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
    if (!requireSession(req, res, "user")) return;
    return res.status(200).json({ chave: pushKeys()?.publicKey ?? null, ...(await lastPass().then((passou) => ({ passou, relogio: Date.now() - passou < 6 * 60_000 })).catch(() => ({ passou: 0, relogio: false }))) });
  }
  if (action !== "registar" && action !== "sair") return res.status(404).json({ error: "not_found" });
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!requireSameOrigin(req, res) || !requireSession(req, res, "user")) return;
  if (!checkRateLimit(`avisos:${getClientAddress(req)}`, 40, 10 * 60_000).allowed) return res.status(429).json({ error: "too_many_requests" });
  const body = parseJsonBody(req);
  if (action === "sair") {
    if (typeof body?.endpoint !== "string") return res.status(400).json({ error: "invalid_parameters" });
    await unregister(body.endpoint);
    return res.status(200).json({ ok: true });
  }
  const device = readDevice(body, Date.now());
  if (!device || !pushKeys()) return res.status(device ? 503 : 400).json({ error: device ? "push_not_configured" : "invalid_subscription" });
  await register(device);
  const teste = body?.teste === true ? await sendTest(device) : null;
  return res.status(200).json({ ok: true, ...(teste === null ? {} : { teste: teste >= 200 && teste < 300 }) });
}
