/** O que o cartão das outras modalidades mostra: percentagens, estado do jogo e apostas, em frases simples. */
import { reviewed } from "./learned.ts";
import { gridView, isGoalSport, liveGrid, setGrid, teamView, type Cell, type ScoreView } from "./distribuicoes.ts";
import { SPORT_NAME } from "./sport-names.ts";
import { tennisSurface } from "./elo.ts";
import { buildSportTiers, comma, handicapTitle, innerTotals, normalCdf, normalQuantile, type SportTierBet, type SportTiers, tierOf } from "./apostas-modalidades.ts";
import { PER_TIER, TIERS, type TierId } from "./bet-tiers.ts";
import { americanOddsToDecimal, powerDeVigBinary } from "./multi-sport-odds.ts";
import { tennisView } from "./conselho-tenis.ts";
import { volleyView } from "./conselho-voleibol.ts";
import { HANDBALL_PT, VOLLEY_PT, leagueData, measuredTiers, pointsFile, pointsView, tennisCouncil, volleyCouncil, type PointsView } from "./pontos.ts";
import type { MultiSportEvent, MultiSportEventSummary, OtherSport } from "./multi-sport-types.ts";

export { handicapTitle };
export type SportSide = "home" | "away";

export { SPORT_NAME };
export const SPORT_UNIT: Record<OtherSport, string> = {
  basketball: "pontos", tennis: "jogos", hockey: "golos", baseball: "corridas", "american-football": "pontos",
  mma: "assaltos", rugby: "pontos", volleyball: "sets", "australian-football": "pontos", lacrosse: "golos", handball: "golos", futsal: "golos", cs2: "mapas",
};

/** Desvio-padrão da diferença final nas ligas principais. */
const MARGIN_SD: Partial<Record<OtherSport, number>> = { basketball: 12.5, "american-football": 13, hockey: 2.4, baseball: 4.3, rugby: 15, "australian-football": 36, lacrosse: 4.6, handball: 5.4 };

/** Parte do jogo já jogada, de 0 a 1, lida do relógio da ESPN ("7:32 - 3rd", "Halftime", "Top 5th"). */
export function elapsedShare(event: Pick<MultiSportEvent, "sport" | "detail" | "espnSlug">): number | null {
  const text = event.detail ?? "";
  const halves = event.espnSlug === "mens-college-basketball";
  if (event.sport === "handball") return /^1/.test(text) ? 0.25 : /interval/i.test(text) ? 0.5 : /^2/.test(text) ? 0.75 : /prolong|pen/i.test(text) ? 0.97 : null;
  if (event.sport === "rugby") { const minute = Number(/(\d{1,3})\s*'/.exec(text)?.[1] ?? NaN); return Number.isFinite(minute) ? Math.min(0.99, minute / 80) : /half-?time|\bHT\b/i.test(text) ? 0.5 : null; }
  const [periods, minutes] = event.sport === "hockey" ? [3, 20] : event.sport === "american-football" || event.sport === "lacrosse" ? [4, 15] : event.sport === "australian-football" ? [4, 20]
    : event.sport === "baseball" ? [9, 1] : event.sport === "basketball" ? (halves ? [2, 20] : [4, event.espnSlug === "nba" || event.espnSlug === "nba-development" ? 12 : 10]) : [0, 0];
  if (!periods) return null;
  if (/half-?time|\bHT\b/i.test(text)) return 0.5;
  if (/\bOT\b|overtime|shootout|\bSO\b/i.test(text)) return 0.97;
  const period = Number(/(\d+)(?:st|nd|rd|th)/i.exec(text)?.[1] ?? /\bQ(\d)/i.exec(text)?.[1] ?? NaN);
  if (!(period >= 1)) return null;
  if (period > periods) return 0.97;
  if (event.sport === "baseball") return Math.min(0.98, (period - 1 + (/^(bot|mid)/i.test(text) ? 0.5 : /^end/i.test(text) ? 1 : 0)) / periods);
  if (/^end/i.test(text)) return Math.min(0.98, period / periods);
  const clock = /(\d{1,2}):(\d{2})/.exec(text);
  const left = clock ? Number(clock[1]) + Number(clock[2]) / 60 : /^\d+\.\d\b/.test(text) ? Number.parseFloat(text) / 60 : minutes / 2;
  return Math.min(0.995, Math.max(0, (period - Math.min(1, left / minutes)) / periods));
}

/**
 * Probabilidade a meio do jogo: a diferença final segue uma normal centrada na diferença atual mais o que ainda
 * se espera, com a incerteza a encolher com o tempo que falta (Stern, 1994).
 */
export function liveWinProbability(event: MultiSportEvent, before: number | null): number | null {
  if (event.sport === "tennis") return event.linescores ? event.analysis?.liveStudy?.liveWinProbHome ?? null : null;
  const sd = MARGIN_SD[event.sport];
  const elapsed = elapsedShare(event);
  const margin = Number(event.homeScore) - Number(event.awayScore);
  if (!sd || elapsed === null || event.homeScore === null || event.awayScore === null || !Number.isFinite(margin)) return null;
  const left = Math.max(0.004, 1 - elapsed);
  const expected = sd * normalQuantile(Math.min(0.99, Math.max(0.01, before ?? 0.5)));
  return Math.min(0.99, Math.max(0.01, normalCdf((margin + expected * left) / (sd * Math.sqrt(left)))));
}

/** Margem que as casas põem num só preço. */
const ONE_SIDE_MARGIN = 1.04;
/**
 * Probabilidade da casa segundo o mercado. Quando o favorito é tão claro que só há odd do outro lado, ou só handicap,
 * esse preço chega: ignorá-lo deixava o modelo dar 31% a uma equipa que paga 64.
 */
export function marketHome(event: MultiSportEvent): number | null {
  const { odds } = event;
  if (!odds) return null;
  // No andebol pode haver empate: aqui interessa só quem é mais forte.
  if (odds.fairHome !== null) return odds.fairDraw && odds.fairAway ? odds.fairHome / (odds.fairHome + odds.fairAway) : odds.fairHome;
  const single = odds.homeOdds ?? odds.awayOdds;
  if (single !== null && single > 1) {
    const p = 1 / (single * ONE_SIDE_MARGIN);
    return odds.homeOdds !== null ? p : 1 - p;
  }
  const line = Math.abs(Number(/([+-]\d{1,2}(?:\.\d)?)$/.exec(odds.details ?? "")?.[1] ?? NaN));
  const sd = MARGIN_SD[event.sport];
  const model = event.analysis?.modelProbHome ?? null;
  // A sigla da equipa não chega para saber de que lado é um handicap curto.
  if (!sd || model === null || !(line >= sd / 2)) return null;
  const favourite = normalCdf(line / sd);
  return model >= 0.5 ? favourite : 1 - favourite;
}

/** Durante o jogo o quadro da ESPN perde as odds; o resumo do jogo ainda guarda as de fecho. */
export function withClosingOdds(event: MultiSportEvent, summary: MultiSportEventSummary | null): MultiSportEvent {
  const close = summary?.lineMovement;
  if (!close || event.odds?.homeOdds || event.odds?.awayOdds) return event;
  const homeOdds = americanOddsToDecimal(close.mlHomeClose ?? undefined), awayOdds = americanOddsToDecimal(close.mlAwayClose ?? undefined);
  // Aqui o handicap vem com sinal da equipa da casa, por isso serve quando não há odd de vencedor.
  const spread = close.spreadClose === null ? NaN : Number(close.spreadClose), sd = MARGIN_SD[event.sport];
  const bySpread = sd && Number.isFinite(spread) && Math.abs(spread) < 80 ? normalCdf(-spread / sd) : null;
  if (homeOdds === null && awayOdds === null && bySpread === null) return event;
  const fair = homeOdds !== null && awayOdds !== null ? powerDeVigBinary(homeOdds, awayOdds)
    : homeOdds === null && awayOdds === null && bySpread !== null ? { pA: bySpread, pB: 1 - bySpread, overround: null } : null;
  return { ...event, odds: {
    provider: close.provider, details: event.odds?.details ?? null, overUnder: event.odds?.overUnder ?? null,
    homeOdds, awayOdds, fairHome: fair?.pA ?? null, fairAway: fair?.pB ?? null, overround: fair?.overround ?? null,
  } };
}

export const leagueKeyOf = (event: Pick<MultiSportEvent, "leagueKey" | "espnSlug" | "competition" | "home">): string => {
  const key = event.leagueKey ?? event.espnSlug ?? "";
  if (!/, Portugal$/.test(event.competition)) return key;
  if (key === "andebol") return / \(F\)$/.test(event.home) ? key : HANDBALL_PT;
  // Enquanto o modelo português não estiver provado, vale o de sempre.
  const own = key === "voleibol" || key === "voleibol-f" ? VOLLEY_PT[key].liga : null;
  return own && pointsFile()?.ligas[own] ? own : key;
};
export const eventPoints = (event: MultiSportEvent): PointsView | null => (event.sport === "tennis" ? null : pointsView(leagueKeyOf(event), event.home, event.away, Date.parse(event.start), false, event.titulares));

const eloHome = (event: MultiSportEvent) => (event.analysis?.basis.startsWith("Elo com") ? event.analysis.modelProbHome : null);
/** O que os especialistas do voleibol mudam no Elo deste jogo. */
export const volleyOpinion = (event: MultiSportEvent) => {
  const p = event.sport === "volleyball" ? eloHome(event) : null, at = Date.parse(event.start);
  return p === null || !Number.isFinite(at) ? null : volleyView(volleyCouncil(), leagueKeyOf(event), { at, home: event.home, away: event.away }, p);
};
/** O que os especialistas do ténis mudam no Elo deste encontro. */
export const tennisOpinion = (event: MultiSportEvent) => {
  const p = event.sport === "tennis" ? eloHome(event) : null, at = Date.parse(event.start);
  return p === null || !Number.isFinite(at) ? null : tennisView(tennisCouncil(), { at, home: event.home, away: event.away, tournament: event.competition.split(" · ")[1] ?? "" }, p, event.espnSlug === "atp");
};

/** Média entre o Elo e os pontos esperados: em jogos novos errou menos do que cada um sozinho. */
export function modelHome(event: MultiSportEvent): { p: number; solid: boolean } | null {
  const view = eventPoints(event), byPoints = view ? normalCdf((view.home - view.away) / view.sd.margem) : null;
  const other = event.analysis?.modelProbHome ?? null, elo = eloHome(event);
  const council = tennisOpinion(event) ?? volleyOpinion(event);
  if (council) return { p: Math.min(0.97, Math.max(0.03, council.p)), solid: true };
  if (byPoints !== null) return { p: Math.min(0.97, Math.max(0.03, elo === null ? byPoints : (elo + byPoints) / 2)), solid: true };
  return other === null ? null : { p: other, solid: elo !== null };
}

/** As três razões que mais pesam num jogo, já com o lado que favorecem. */
export function sportReasons(event: MultiSportEvent): string[] {
  const one = (v: number) => comma(Number(Math.abs(v).toFixed(1)));
  const council = tennisOpinion(event) ?? volleyOpinion(event);
  if (council) {
    const weight = council.p * (1 - council.p) * 100;
    return council.opinioes.map((o) => ({ ...o, v: o.empurra * weight })).filter((o) => o.id !== "firme" && Math.abs(o.v) >= 0.8)
      .sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 3).map((o) => `${o.nome}: mais ${one(o.v)}% para ${o.v > 0 ? event.home : event.away}`);
  }
  const view = eventPoints(event), unit = SPORT_UNIT[event.sport];
  return (view?.opinioes ?? []).map((o) => ({ ...o, part: Math.abs(o.pontos) / (o.tipo === "margem" ? view!.sd.margem : view!.sd.total) })).filter((o) => o.part >= 0.015)
    .sort((a, b) => b.part - a.part).slice(0, 3)
    .map((o) => (o.tipo === "margem" ? `${o.nome}: mais ${one(o.pontos)} ${unit} para ${o.pontos > 0 ? event.home : event.away}` : `${o.nome}: ${o.pontos > 0 ? "mais" : "menos"} ${one(o.pontos)} ${unit} no jogo`));
}

const lead = (c: Cell) => (c.sh === undefined ? c.h - c.a : c.sh - c.sa!);
export type SportForecast = { home: number; away: number; source: "mercado" | "elo" | "modelo" | "ao vivo" };

/** Antes do jogo manda o mercado sem margem, que acerta mais do que os nossos modelos; sem odds fica o modelo. */
export function sportForecast(event: MultiSportEvent): SportForecast | null {
  const fair = marketHome(event);
  const model = modelHome(event);
  const before = fair ?? model?.p ?? null;
  if (event.phase === "in") {
    const cells = liveCells(event), won = cells?.reduce((s, c) => s + (lead(c) > 0 ? c.p : 0), 0), lost = cells?.reduce((s, c) => s + (lead(c) < 0 ? c.p : 0), 0);
    const home = cells && won! + lost! > 0 ? Math.min(0.99, Math.max(0.01, won! / (won! + lost!))) : liveWinProbability(event, before);
    return home === null ? null : { home, away: 1 - home, source: "ao vivo" };
  }
  // Num combate sem odds só há o registo de cada um, que não chega para uma percentagem.
  if (event.phase === "post" || before === null || (event.sport === "mma" && fair === null)) return null;
  // No andebol há empates: sem odds, a hipótese sai da distância esperada entre as equipas.
  const view = event.sport === "handball" && !event.odds?.fairDraw ? eventPoints(event) : null, near = (at: number) => normalCdf((at - (view!.home - view!.away)) / view!.sd.margem);
  const decided = 1 - (event.odds?.fairDraw ?? (view ? near(0.5) - near(-0.5) : 0));
  return { home: before * decided, away: (1 - before) * decided, source: fair !== null ? "mercado" : model?.solid ? "elo" : "modelo" };
}

export type SportBet = { id: string; market: string; title: string; probability: number; fairOdds: number; bookOdds: number | null; testing: boolean };

export const winnerPick = (event: MultiSportEvent, side: SportSide): SportBet | null => {
  const forecast = sportForecast(event);
  if (!forecast || event.phase !== "pre") return null;
  const probability = forecast[side];
  return {
    id: side === "home" ? "1" : "2", market: `Vencedor · ${event[side]}`, title: `${event[side]} vence`, probability, fairOdds: 1 / probability,
    bookOdds: (side === "home" ? event.odds?.homeOdds : event.odds?.awayOdds) ?? null, testing: forecast.source === "modelo",
  };
};

/** Os quatro torneios maiores jogam-se, nos homens, à melhor de cinco sets. */
const isBestOfFive = (event: MultiSportEvent) => event.espnSlug === "atp" && /australian open|roland garros|french open|wimbledon|us open/i.test(event.competition);
/** Um tipo de aposta que ficou mais de 4 pontos abaixo do previsto em jogos que cheguem não se mostra. */
const MAX_GAP = 0.04, MIN_CASES = 200;
export function trusted(league: string, bet: Pick<SportTierBet, "kind">, tier: TierId): boolean {
  const seen = measuredTiers(league)?.[`${bet.kind} ${tier}`];
  // As contas set a set só se mostram depois de medidas.
  if (/^(sets|j-)/.test(bet.kind)) return Boolean(seen && seen.n >= MIN_CASES && seen.previsto - seen.certo <= MAX_GAP);
  if (!seen) return true;
  // Com poucos casos o acaso pesa mais: só se esconde o que falha para lá dele.
  const slack = seen.n < MIN_CASES ? Math.max(MAX_GAP, 1.6 * Math.sqrt((seen.previsto * (1 - seen.previsto)) / Math.max(1, seen.n))) : MAX_GAP;
  return seen.previsto - seen.certo <= slack;
}

/** Desvio habitual do total quando ainda não o medimos nessa prova. */
const TOTAL_SD: Partial<Record<OtherSport, number>> = { basketball: 17.5, "american-football": 13.5, rugby: 17, "australian-football": 30, handball: 6.7 };
function viewOf(event: MultiSportEvent, pHome: number): { view: ScoreView | null; over: boolean; sets: { toWin: 2 | 3; cells: Cell[] } | null } {
  const { sport } = event, league = leagueData(leagueKeyOf(event));
  if (sport === "tennis" || sport === "volleyball") {
    const place = sport === "tennis" ? tennisSurface(event.competition.split(" · ")[1] ?? "", Date.parse(event.start)) : "todos", shape = league?.sets?.[place] ?? league?.sets?.todos;
    if (!shape) return { view: null, over: true, sets: null };
    const toWin = sport === "volleyball" || isBestOfFive(event) ? 3 : 2, cells = setGrid(sport === "tennis" ? "tenis" : "voleibol", pHome, toWin, shape);
    return { view: gridView(cells), over: Math.abs(pHome - 0.5) < 0.15, sets: { toWin, cells } };
  }
  const own = eventPoints(event), line = event.odds?.overUnder ?? null;
  if (!own) {
    // Sem histórico das equipas, a linha e as odds das casas chegam para as outras apostas.
    const margem = league?.desvio.margem || MARGIN_SD[sport], total = league?.desvio.total || TOTAL_SD[sport];
    if (!line || !margem || !(isGoalSport(sport) || total) || marketHome(event) === null) return { view: null, over: true, sets: null };
    const lead = isGoalSport(sport) ? margem * normalQuantile(Math.min(0.9, Math.max(0.1, pHome))) * 0.8 : 0;
    return { view: teamView(sport, { home: (line + lead) / 2, away: (line - lead) / 2 }, pHome, { total: total ?? margem, margem, equipa: league?.desvio.equipa || Math.hypot(total ?? margem, margem) / 2 }, league?.forma), over: true, sets: null };
  }
  const total = own.home + own.away;
  // Uma linha da casa muito longe dos pontos habituais é engano da fonte.
  const centre = line !== null && Math.abs(line - total) < 2.5 * own.sd.total ? line : total, scale = centre / total;
  return { view: teamView(sport, { home: own.home * scale, away: own.away * scale }, pHome, own.sd, own.forma), over: total >= (centre === line ? line : own.mean), sets: null };
}

const LIVE_CACHE = new WeakMap<MultiSportEvent, { file: unknown; cells: Cell[] | null }>();
/** Resultados finais que ainda podem acontecer, com o marcador e o tempo de agora. `null` quando a fonte não diz a que altura vai o jogo. */
export function liveCells(event: MultiSportEvent): Cell[] | null {
  const file = pointsFile(), known = LIVE_CACHE.get(event);
  if (known && known.file === file) return known.cells;
  const cells = readLive(event);
  LIVE_CACHE.set(event, { file, cells });
  return cells;
}
function readLive(event: MultiSportEvent): Cell[] | null {
  const h = Number(event.homeScore), a = Number(event.awayScore);
  if (event.homeScore === null || event.awayScore === null || !Number.isFinite(h) || !Number.isFinite(a)) return null;
  if (event.phase === "post") {
    if (event.sport !== "tennis" && event.sport !== "volleyball") return h + a > 0 ? [{ h, a, p: 1 }] : null;
    const inner = innerTotals(event);
    return inner ? [{ sh: h, sa: a, h: inner[0], a: inner[1], p: 1 }] : null;
  }
  const before = marketHome(event) ?? modelHome(event)?.p ?? null;
  if (event.phase !== "in" || before === null) return null;
  if (event.sport === "tennis" || event.sport === "volleyball") {
    const league = leagueData(leagueKeyOf(event)), place = event.sport === "tennis" ? tennisSurface(event.competition.split(" · ")[1] ?? "", Date.parse(event.start)) : "todos", shape = league?.sets?.[place] ?? league?.sets?.todos;
    const lines = event.linescores, toWin = event.sport === "volleyball" || isBestOfFive(event) ? 3 : 2;
    if (!shape || !lines || h + a > 4) return null;
    const read = (list: string[]) => list.map((x) => Number.parseInt(x, 10)), home = read(lines.home), away = read(lines.away), done = h + a, sum = (list: number[]) => list.slice(0, done).reduce((s, v) => s + v, 0);
    if (home.length < done || away.length < done || [...home, ...away].some((v) => !Number.isFinite(v))) return null;
    const now: [number, number] = [home[done] ?? 0, away[done] ?? 0], most = event.sport === "tennis" ? 6 : 40;
    return setGrid(event.sport === "tennis" ? "tenis" : "voleibol", before, toWin, shape, { sets: [h, a], inner: [sum(home), sum(away)], current: Math.max(...now) > most || (event.sport === "tennis" && now[0] + now[1] >= 12) ? [6, 6] : now });
  }
  const elapsed = elapsedShare(event), view = viewOf(event, before).view;
  if (elapsed === null || !view) return null;
  const left = Math.max(0.002, 1 - elapsed);
  // Uma prova sem medição própria segue a maior do seu desporto.
  const league = leagueData(leagueKeyOf(event)), all = pointsFile()?.ligas, model = event.sport === "basketball" ? all?.nba : event.sport === "american-football" ? all?.nfl : event.sport === "hockey" ? all?.nhl : undefined;
  return liveGrid(event.sport, view.mean, { total: view.sd.total, margem: view.sd.margin }, [h, a], left, { forma: eventPoints(event)?.forma ?? league?.forma, ritmo: league?.ritmo ?? model?.ritmo, golos: league?.golos ?? model?.golos });
}
/** Quatro apostas por nível com o marcador de agora. */
export function liveSportTiers(event: MultiSportEvent): SportTiers | null {
  const cells = event.phase === "in" ? liveCells(event) : null, forecast = cells && sportForecast(event);
  if (!cells || !forecast) return null;
  const sets = cells[0]?.sh !== undefined, view = gridView(cells), unit = event.sport === "tennis" ? "jogos" : event.sport === "volleyball" ? "pontos" : SPORT_UNIT[event.sport];
  const toWin = event.sport === "volleyball" || isBestOfFive(event) ? 3 : 2, mean = viewOf(event, 0.5).view?.mean.total ?? view.mean.total;
  const tiers = buildSportTiers({ home: event.home, away: event.away, unit, pHome: forecast.home, view, over: view.mean.total >= mean, sets: sets ? { toWin, cells } : null });
  for (const { id } of TIERS) tiers[id] = tiers[id].filter((bet) => trusted(leagueKeyOf(event), bet, id)).slice(0, PER_TIER);
  return TIERS.some(({ id }) => tiers[id].length) ? tiers : null;
}

/** Resultado esperado, com a mesma hipótese de vitória e a mesma linha das apostas do cartão. */
export function expectedScore(event: MultiSportEvent): { home: number; away: number } | null {
  const forecast = event.phase === "pre" && event.sport !== "tennis" && event.sport !== "volleyball" && eventPoints(event) ? sportForecast(event) : null;
  const mean = forecast && viewOf(event, forecast.home).view?.mean;
  return mean ? { home: mean.home, away: mean.away } : null;
}

const TIERS_CACHE = new WeakMap<MultiSportEvent, { file: unknown; tiers: SportTiers | null }>();
/** Quatro apostas em cada nível de risco para um jogo por disputar; só ficam menos quando as contas não dão para mais. */
export function sportTiers(event: MultiSportEvent): SportTiers | null {
  const known = TIERS_CACHE.get(event), file = pointsFile();
  if (known && known.file === file) return known.tiers;
  const tiers = tiersFor(event);
  TIERS_CACHE.set(event, { file, tiers });
  return tiers;
}
function tiersFor(event: MultiSportEvent): SportTiers | null {
  const forecast = sportForecast(event);
  if (!forecast || event.phase !== "pre" || forecast.source === "modelo") return null;
  const league = leagueKeyOf(event), unit = event.sport === "tennis" ? "jogos" : event.sport === "volleyball" ? "pontos" : SPORT_UNIT[event.sport];
  const draw = Math.max(0, 1 - forecast.home - forecast.away), strength = forecast.home / (forecast.home + forecast.away);
  const tiers = buildSportTiers({ home: event.home, away: event.away, unit, pHome: strength, draw, bookHome: event.odds?.homeOdds, bookAway: event.odds?.awayOdds, ...viewOf(event, strength) });
  for (const { id } of TIERS) tiers[id] = tiers[id].filter((bet) => trusted(league, bet, id));
  const out: SportTiers = { cautelosas: [], normais: [], arriscadas: [] };
  // A revisão pode mudar uma aposta de categoria. O vencedor fica igual à percentagem do cartão.
  for (const { id } of TIERS) for (const bet of tiers[id]) {
    const probability = bet.kind === "vencedor" ? bet.probability : reviewed(`outras|${id}`, bet.probability);
    if (probability === bet.probability) out[id].push(bet); else out[tierOf(probability)].push({ ...bet, probability, fairOdds: 1 / probability, base: bet.probability });
  }
  for (const { id } of TIERS) out[id] = out[id].slice(0, PER_TIER);
  return out;
}

const MIN_FAIR_ODDS = 1.1;
/** Vencedores mais prováveis do dia, sem os favoritos que não pagam nada. */
export const topSportPicks = (events: MultiSportEvent[], limit = 5) =>
  events
    .flatMap((event) => {
      const forecast = sportForecast(event);
      const pick = forecast && winnerPick(event, forecast.home >= forecast.away ? "home" : "away");
      return pick && !pick.testing && pick.probability >= 0.6 && pick.fairOdds >= MIN_FAIR_ODDS ? [{ event, pick }] : [];
    })
    .sort((a, b) => b.pick.probability - a.pick.probability)
    .slice(0, limit);

const lisbon = (iso: string, options: Intl.DateTimeFormatOptions, locale = "pt-PT") => new Date(iso).toLocaleString(locale, { timeZone: "Europe/Lisbon", ...options });

/** Hora de Portugal; os jogos americanos da madrugada dizem o dia. `day` é o dia aberto, em AAAAMMDD. */
export function startLabel(iso: string, day: string): string {
  if (!Number.isFinite(Date.parse(iso))) return "Hora por confirmar";
  const time = lisbon(iso, { hour: "2-digit", minute: "2-digit" });
  const own = lisbon(iso, { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").replace(/-/g, "");
  return own === day ? time : `${lisbon(iso, { weekday: "short" }).replace(/\.$/, "")}, ${time}`;
}

const LEADER: Record<string, string> = {
  points: "pontos", pts: "pontos", rebounds: "ressaltos", reb: "ressaltos", assists: "assistências", ast: "assistências",
  goals: "golos", g: "golos", a: "assistências", saves: "defesas", "passing yards": "jardas de passe", pass: "jardas de passe",
  "rushing yards": "jardas de corrida", rush: "jardas de corrida", "receiving yards": "jardas de receção", rec: "jardas de receção",
  "home runs": "home runs", "runs batted in": "corridas impulsionadas",
};
export const leaderLines = (event: MultiSportEvent): string[] =>
  (event.leaders ?? []).flatMap((item) => {
    const what = LEADER[item.category.toLowerCase().replace(/ leader$/, "")];
    return what && /^\d+(\.\d+)?$/.test(item.value) ? [`${item.player}, ${item.value} ${what}`] : [];
  });
