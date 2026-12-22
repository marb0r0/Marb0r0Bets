import { ODDS_LEAGUES, readSharpOdds, type SharpLeague } from "../../src/lib/sharp-odds.ts";
import { requireSession } from "../auth.ts";
import { applySecurityHeaders, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

/** Plano gratuito: 500 pedidos por mês, um por liga. Guardados 6 horas, chegam para cerca de 4 ligas por dia. */
const KEEP_MS = 6 * 60 * 60_000;
const RESERVE = 10;
const BOOKS = "pinnacle,betfair_ex_eu,matchbook,betclic_fr";
const cache = new Map<string, { at: number; value: SharpLeague }>();
let left: { value: number; month: string } | null = null;

export function resetOddsForTests(): void { cache.clear(); left = null; }

/** Odds da Betclic e das casas de referência para uma liga (The Odds API). */
export default async function oddsHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  if (!requireSession(req, res, "user")) return;
  const league = readQueryString(req, "liga");
  const sport = Object.hasOwn(ODDS_LEAGUES, league) ? ODDS_LEAGUES[league] : null;
  if (!sport) return res.status(400).json({ error: "invalid_league" });
  const key = process.env.THE_ODDS_API_KEY?.trim();
  if (!key) return res.status(503).json({ error: "missing_free_key", provider: "The Odds API" });

  // As odds são públicas: a cópia partilhada poupa pedidos quando o servidor é reiniciado.
  const send = (value: SharpLeague) => {
    const age = Math.max(0, Math.round((Date.now() - Date.parse(value.em)) / 1000));
    res.setHeader("Cache-Control", `public, max-age=0, s-maxage=${Math.max(60, KEEP_MS / 1000 - age)}`);
    return res.status(200).json(value);
  };
  const entry = cache.get(league);
  if (entry && Date.now() - entry.at < KEEP_MS) return send(entry.value);
  const month = new Date().toISOString().slice(0, 7);
  if (left?.month === month && left.value <= RESERVE) {
    return entry ? send(entry.value) : res.status(429).json({ error: "monthly_quota", provider: "The Odds API" });
  }
  try {
    const url = `https://api.the-odds-api.com/v4/sports/${sport}/odds?apiKey=${encodeURIComponent(key)}&bookmakers=${BOOKS}&markets=h2h&oddsFormat=decimal`;
    const upstream = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    const remaining = Number(upstream.headers.get("x-requests-remaining") ?? NaN);
    if (Number.isFinite(remaining)) left = { value: remaining, month };
    if (!upstream.ok) {
      const error = upstream.status === 401 ? (remaining === 0 ? "monthly_quota" : "invalid_key") : upstream.status === 429 ? "monthly_quota" : "odds_upstream_error";
      return res.status(error === "monthly_quota" ? 429 : 502).json({ error, provider: "The Odds API" });
    }
    const value: SharpLeague = { em: new Date().toISOString(), restantes: Number.isFinite(remaining) ? remaining : null, jogos: readSharpOdds(await upstream.json()) };
    cache.set(league, { at: Date.now(), value });
    return send(value);
  } catch {
    // A mensagem original pode conter o endereço com a chave, por isso não é devolvida nem registada.
    return res.status(502).json({ error: "odds_unavailable", provider: "The Odds API" });
  }
}
