import { apiFootballKey } from "../env.ts";
import { applySecurityHeaders, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

/** Temporário: lista fechada de pedidos para ver o que o plano gratuito da API-Sports dá. */
const PATHS = [
  "https://v1.handball.api-sports.io/odds?game=195818", "https://v1.handball.api-sports.io/games?team=1046&season=2026", "https://v1.handball.api-sports.io/games?team=1046&season=2024",
  "https://v1.handball.api-sports.io/leagues", "https://v1.volleyball.api-sports.io/odds?game=208376", "https://v1.volleyball.api-sports.io/games?team=901&season=2026", "https://v1.volleyball.api-sports.io/games?team=901&season=2024",
  "https://v3.football.api-sports.io/fixtures?date=2026-12-26", "https://v3.football.api-sports.io/odds?date=2026-12-26&page=1", "https://v3.football.api-sports.io/injuries?date=2026-12-26", "https://v3.football.api-sports.io/odds/bookmakers",
  "https://v3.football.api-sports.io/injuries?date=2026-12-27", "https://v1.handball.api-sports.io/odds/bookmakers", "https://v1.volleyball.api-sports.io/odds/bookmakers",
];
export default async function sondaHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  const n = Number(readQueryString(req, "n")), path = Number.isInteger(n) ? PATHS[n] : undefined;
  if (!path) return res.status(400).json({ error: "invalid_parameters" });
  const response = await fetch(path, { headers: { "x-apisports-key": apiFootballKey() }, signal: AbortSignal.timeout(12_000) });
  const body = (await response.json()) as { errors?: unknown; results?: number; paging?: unknown; response?: unknown };
  res.setHeader("Cache-Control", "public, s-maxage=86400");
  return res.status(200).json({ n, erros: body.errors, resultados: body.results, paginas: body.paging, restam: response.headers.get("x-ratelimit-requests-remaining"), texto: JSON.stringify(body.response ?? null).slice(0, 5000) });
}
