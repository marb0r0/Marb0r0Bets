import type { LiveState } from "../../src/lib/ao-vivo.ts";
import { footballDateKey } from "../../src/lib/football.ts";
import { learnedLeagues, liveDetail, liveStates } from "../ao-vivo.ts";
import { applySecurityHeaders, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { openEvent, openDay } from "../open-games.ts";

/** Estado dos jogos sem direto na ESPN (`dia`) e detalhe de um jogo (`jogo`, ou campeonato, hora e equipas). */
export default async function aoVivoHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  const send = (body: unknown, seconds: number) => {
    res.setHeader("Cache-Control", `public, s-maxage=${seconds}, stale-while-revalidate=${seconds}`);
    return res.status(200).json(body);
  };
  const invalid = () => { res.setHeader("Cache-Control", "no-store"); return res.status(400).json({ error: "invalid_parameters" }); };

  const dia = readQueryString(req, "dia");
  if (dia) {
    const today = footballDateKey(0);
    if (dia !== today) return invalid();
    const now = Date.now(), jogos: Record<string, LiveState> = {};
    for (const { games, live } of await Promise.all([openDay(today, now), openDay(footballDateKey(-1), now)])) {
      for (const g of games) {
        const state = live.get(g.id);
        if (state && state.fase !== "pre") jogos[g.id] = state;
        else if (Date.parse(state?.inicio ?? g.inicio) <= now) {
          const type = openEvent(g, now, state).event.status?.type;
          jogos[g.id] = { fonte: state?.fonte ?? "", fase: type?.state === "pre" ? "pre" : "post", detalhe: type?.detail ?? "", golos: g.resultado ?? null, inicio: g.inicio };
        }
      }
    }
    return send({ jogos, ligas: learnedLeagues() }, 20);
  }

  const jogo = readQueryString(req, "jogo");
  if (jogo) {
    if (!/^[a-z0-9]{8,24}$/.test(jogo)) return invalid();
    return send({ detalhe: await liveDetail(jogo) }, 30);
  }
  const liga = readQueryString(req, "liga"), inicio = readQueryString(req, "inicio"), casa = readQueryString(req, "casa"), fora = readQueryString(req, "fora");
  const kickoff = Date.parse(inicio);
  if (!/^[a-z0-9._-]{2,40}$/i.test(liga) || !casa || !fora || casa.length > 80 || fora.length > 80 || !(Math.abs(Date.now() - kickoff) < 5 * 86_400_000)) return invalid();
  const state = (await liveStates([{ id: `${liga}|${kickoff}|${casa}|${fora}`, liga, inicio, casa, fora }], { perLeague: 1 })).values().next().value;
  return send({ detalhe: state ? await liveDetail(state.fonte) : null }, 30);
}
