import { specialsNow } from "../especiais.ts";
import { loadAgents, loadEvolution, loadArchiveIndex, loadArchiveMonth, loadClubs, loadCouncil, loadElo, loadLeagueHistory, loadLearning, loadMarket, loadPoints, loadProfiles, loadPublicPicks, loadSeal, loadSeason, loadSportPicks, loadDayBets, loadCounts, loadLiveMeasure, loadMultis, loadLiveTips, loadSummary } from "../dados.ts";
import { isOpenMulti } from "../../src/lib/multiplas.ts";
import { recommendationsPaused } from "../acessos.ts";
import { allPlaces } from "../lugares.ts";
import { applySecurityHeaders, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

const MAX_HISTORY = 420;

export default async function dadosHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  const action = readQueryString(req, "action");
  /** O que entra na contagem do dia: quem abre a página não pode ver uma cópia de há dez minutos. */
  const fresh = ["escolhas", "escolhas-modalidades", "apostas-dia", "especiais", "vivo", "contagem"].includes(action);
  const send = (body: unknown, found: boolean) => {
    res.setHeader("Cache-Control", found ? fresh ? "public, s-maxage=60, stale-while-revalidate=120" : "public, s-maxage=600, stale-while-revalidate=3600" : "public, s-maxage=60");
    return res.status(200).json(body);
  };
  if (action === "resumo") {
    const summary = await loadSummary();
    return send({ resumo: summary }, Boolean(summary));
  }
  if (action === "aprendizagem") {
    const learning = await loadLearning();
    return send({ aprendizagem: learning }, Boolean(learning));
  }
  if (action === "agentes") {
    const agents = await loadAgents();
    return send({ agentes: agents }, Boolean(agents));
  }
  if (action === "escolhas") {
    const picks = await loadPublicPicks();
    return send({ escolhas: picks }, Boolean(picks));
  }
  if (action === "selo") {
    const seen = readQueryString(req, "n");
    const seal = await loadSeal(/^\d{1,7}$/.test(seen) ? Number(seen) : null);
    return send(seal ?? { selo: null, visto: null }, Boolean(seal));
  }
  if (action === "clubes") {
    const clubs = await loadClubs();
    return send({ clubes: clubs }, Boolean(clubs));
  }
  if (action === "epoca") {
    const season = await loadSeason();
    return send({ epoca: season }, Boolean(season));
  }
  if (action === "conselho") {
    const council = await loadCouncil();
    return send({ conselho: council }, Boolean(council));
  }
  if (action === "mercado") {
    const market = await loadMarket();
    // As notas de cada equipa já viajam com os jogos; aqui segue só o resumo do teste.
    const summary = market?.grupos ? { em: market.em, odds: market.odds, grupos: market.grupos } : null;
    return send({ mercado: summary }, Boolean(summary));
  }
  if (action === "pontos") {
    const points = await loadPoints();
    return send({ pontos: points }, Boolean(points));
  }
  if (action === "escolhas-modalidades") {
    const picks = await loadSportPicks();
    return send({ escolhas: picks }, Boolean(picks));
  }
  if (action === "especiais") {
    const file = await specialsNow();
    return send({ especiais: file }, Boolean(file));
  }
  if (action === "apostas-dia") {
    const bets = (await recommendationsPaused()) ? null : await loadDayBets();
    return send({ apostas: bets }, Boolean(bets));
  }
  if (action === "contagem") {
    const counts = await loadCounts();
    return send({ contagem: counts }, Boolean(counts));
  }
  if (action === "multiplas") {
    // As que estão por decidir vêm com a conversa, que as acompanha ao minuto; aqui seguem só as já fechadas.
    const file = await loadMultis();
    return send({ multiplas: file ? { ...file, lista: file.lista.filter((m) => !isOpenMulti(m)) } : null }, Boolean(file));
  }
  if (action === "vivo") {
    const live = await loadLiveTips();
    return send({ vivo: live }, Boolean(live));
  }
  if (action === "vivo-medida") {
    const measure = await loadLiveMeasure();
    return send({ medida: measure }, Boolean(measure));
  }
  if (action === "lugares") {
    const { file, completo } = await allPlaces();
    return send({ lugares: file }, Boolean(file) && completo);
  }
  if (action === "evolucao") {
    const evolution = await loadEvolution();
    return send({ evolucao: evolution }, Boolean(evolution));
  }
  if (action === "arquivo") {
    const month = readQueryString(req, "mes");
    if (!month) { const index = await loadArchiveIndex(); return send({ meses: index?.meses ?? [] }, Boolean(index)); }
    const archive = await loadArchiveMonth(month);
    return send({ arquivo: archive }, Boolean(archive));
  }
  if (action === "elo") {
    const elo = await loadElo();
    return send({ elo }, Boolean(elo));
  }
  if (action === "equipas") {
    const ids = readQueryString(req, "ids").split(",").filter((id) => /^\d{1,12}$/.test(id)).slice(0, 4);
    if (!ids.length) return res.status(400).json({ error: "invalid_parameters" });
    const profiles = await loadProfiles(ids);
    return send({ equipas: profiles }, Object.keys(profiles).length > 0);
  }
  if (action === "historico") {
    const rows = await loadLeagueHistory(readQueryString(req, "liga"));
    return send({ jogos: rows.slice(-MAX_HISTORY) }, rows.length > 0);
  }
  return res.status(404).json({ error: "not_found" });
}
