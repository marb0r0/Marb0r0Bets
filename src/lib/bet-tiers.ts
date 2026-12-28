/**
 * Três níveis de risco por jogo, com quatro apostas em cada um.
 *
 * Cautelosas até 1,25; normais acima de 1,25 e até 1,60; arriscadas acima de 1,60. O nível sai da odd que a casa
 * paga, quando a conhecemos, e da odd justa do modelo nos outros mercados.
 */
import { paceTitle, readPaceMarket } from "./lances-nome.ts";
import { reviewed } from "./learned.ts";
import type { LiveMatchAgentReport, MatchAgentReport, PreMatchMarketOpportunity } from "./agent-types.ts";
import { readableBet } from "./best-bets.ts";
import type { BetclicOdds } from "./betclic-odds.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { forecastProbabilities, impliedTotalGoals, MARKET_RHO, scoreMatrix, summarize, type LiveForecast, type MatchView } from "./football.ts";
import { calibrateMarketProbability } from "./market-calibration.ts";
import { favouriteOf } from "./safest-line.ts";
import { SHOT_STRENGTH_RHO } from "./shot-strength.ts";

export type TierId = "cautelosas" | "normais" | "arriscadas";
export const PER_TIER = 4;
export const TIERS: ReadonlyArray<{ id: TierId; name: string; range: string; min: number; max: number; target: number }> = [
  { id: "cautelosas", name: "Cautelosas", range: "odd até 1,25", min: 1, max: 1.25, target: 1.13 },
  { id: "normais", name: "Normais", range: "odd de 1,25 a 1,60", min: 1.25, max: 1.6, target: 1.35 },
  { id: "arriscadas", name: "Arriscadas", range: "odd acima de 1,60", min: 1.6, max: Infinity, target: 1.75 },
];

export type TierBet = {
  id: string;
  market: string;
  title: string;
  /** Texto original da seleção, de que a liquidação automática precisa. */
  selection: string;
  probability: number;
  fairOdds: number;
  /** Odd de uma casa, quando é conhecida. */
  bookOdds: number | null;
  /** Hipótese antes da revisão da categoria. */
  base?: number;
  /** A mesma aposta foi escolhida pelo estudo dos agentes. */
  fromAgents: boolean;
  /** Ordem de preferência: dados, preço e proximidade ao centro da faixa. */
  score: number;
};
export type BetTiers = Record<TierId, TierBet[]>;

type Candidate = TierBet & {
  group: string;
  /** Vai contra o favorito do cartão: só entra se faltarem apostas. */
  against: boolean;
  tier: TierId;
  /** Resultados em que a aposta ganha; ausente em cantos, cartões e remates. */
  wins: boolean[] | null;
};

type Market = { group: string; side?: "home" | "away"; usual: number; title: (home: string, away: string) => string };
const team = (side: "home" | "away", text: string) => (home: string, away: string) => `${side === "home" ? home : away} ${text}`;

/** `usual`: 1 quando qualquer casa tem o mercado à vista, menos quando é preciso procurá-lo. */
const MARKETS: Record<string, Market> = {
  "1": { group: "resultado", side: "home", usual: 1, title: team("home", "vence") },
  "2": { group: "resultado", side: "away", usual: 1, title: team("away", "vence") },
  "X": { group: "resultado", usual: 0.4, title: () => "Empate" },
  "1X": { group: "dupla", side: "home", usual: 1, title: team("home", "ou empate") },
  "X2": { group: "dupla", side: "away", usual: 1, title: team("away", "ou empate") },
  "12": { group: "dupla", usual: 0.8, title: () => "Não há empate" },
  "Over 0,5": { group: "golos", usual: 1, title: () => "Mais de 0,5 golos" },
  "Over 1,5": { group: "golos", usual: 1, title: () => "Mais de 1,5 golos" },
  "Over 2,5": { group: "golos", usual: 1, title: () => "Mais de 2,5 golos" },
  "Over 3,5": { group: "golos", usual: 1, title: () => "Mais de 3,5 golos" },
  "Over 4,5": { group: "golos", usual: 0.8, title: () => "Mais de 4,5 golos" },
  "Over 5,5": { group: "golos", usual: 0.6, title: () => "Mais de 5,5 golos" },
  "Under 1,5": { group: "golos", usual: 1, title: () => "Menos de 1,5 golos" },
  "Under 2,5": { group: "golos", usual: 1, title: () => "Menos de 2,5 golos" },
  "Under 3,5": { group: "golos", usual: 1, title: () => "Menos de 3,5 golos" },
  "Under 4,5": { group: "golos", usual: 1, title: () => "Menos de 4,5 golos" },
  "Under 5,5": { group: "golos", usual: 0.8, title: () => "Menos de 5,5 golos" },
  "BTTS — Sim": { group: "ambas", usual: 1, title: () => "Ambas as equipas marcam" },
  "BTTS — Não": { group: "ambas", usual: 1, title: () => "Pelo menos uma equipa não marca" },
  "Casa over 0,5": { group: "golos-casa", side: "home", usual: 0.9, title: team("home", "marca pelo menos 1 golo") },
  "Casa over 1,5": { group: "golos-casa", side: "home", usual: 0.9, title: team("home", "marca 2 ou mais golos") },
  "Casa over 2,5": { group: "golos-casa", side: "home", usual: 0.8, title: team("home", "marca 3 ou mais golos") },
  "Casa under 1,5": { group: "golos-casa", side: "away", usual: 0.8, title: team("home", "marca no máximo 1 golo") },
  "Fora over 0,5": { group: "golos-fora", side: "away", usual: 0.9, title: team("away", "marca pelo menos 1 golo") },
  "Fora over 1,5": { group: "golos-fora", side: "away", usual: 0.9, title: team("away", "marca 2 ou mais golos") },
  "Fora over 2,5": { group: "golos-fora", side: "away", usual: 0.8, title: team("away", "marca 3 ou mais golos") },
  "Fora under 1,5": { group: "golos-fora", side: "home", usual: 0.8, title: team("away", "marca no máximo 1 golo") },
  "Casa sem sofrer": { group: "baliza", side: "home", usual: 0.8, title: team("home", "não sofre golos") },
  "Fora sem sofrer": { group: "baliza", side: "away", usual: 0.8, title: team("away", "não sofre golos") },
  "Casa vence sem sofrer": { group: "baliza", side: "home", usual: 0.8, title: team("home", "vence sem sofrer golos") },
  "Fora vence sem sofrer": { group: "baliza", side: "away", usual: 0.8, title: team("away", "vence sem sofrer golos") },
  "AH Casa -1,5": { group: "handicap", side: "home", usual: 0.9, title: team("home", "vence por 2 ou mais golos") },
  "AH Fora -1,5": { group: "handicap", side: "away", usual: 0.9, title: team("away", "vence por 2 ou mais golos") },
  "AH Casa -2,5": { group: "handicap", side: "home", usual: 0.7, title: team("home", "vence por 3 ou mais golos") },
  "AH Casa +1,5": { group: "handicap", side: "home", usual: 0.8, title: team("home", "não perde por 2 ou mais golos") },
  "AH Fora +1,5": { group: "handicap", side: "away", usual: 0.8, title: team("away", "não perde por 2 ou mais golos") },
  "AH Fora +2,5": { group: "handicap", side: "away", usual: 0.6, title: team("away", "não perde por 3 ou mais golos") },
  "Casa & BTTS": { group: "combinada", side: "home", usual: 0.7, title: team("home", "vence e ambas marcam") },
  "Fora & BTTS": { group: "combinada", side: "away", usual: 0.7, title: team("away", "vence e ambas marcam") },
  "Casa & Over 2,5": { group: "combinada", side: "home", usual: 0.8, title: team("home", "vence e há mais de 2,5 golos") },
  "Fora & Over 2,5": { group: "combinada", side: "away", usual: 0.8, title: team("away", "vence e há mais de 2,5 golos") },
  "Casa & Under 2,5": { group: "combinada", side: "home", usual: 0.6, title: team("home", "vence e há menos de 2,5 golos") },
  "Fora & Under 2,5": { group: "combinada", side: "away", usual: 0.6, title: team("away", "vence e há menos de 2,5 golos") },
  "1X & Over 1,5": { group: "combinada", side: "home", usual: 0.6, title: team("home", "ou empate, e há mais de 1,5 golos") },
  "1X & Under 3,5": { group: "combinada", side: "home", usual: 0.6, title: team("home", "ou empate, e há menos de 3,5 golos") },
  "1X & Under 4,5": { group: "combinada", side: "home", usual: 0.6, title: team("home", "ou empate, e há menos de 4,5 golos") },
  "X2 & Over 1,5": { group: "combinada", side: "away", usual: 0.6, title: team("away", "ou empate, e há mais de 1,5 golos") },
  "X2 & Under 3,5": { group: "combinada", side: "away", usual: 0.6, title: team("away", "ou empate, e há menos de 3,5 golos") },
  "X2 & Under 4,5": { group: "combinada", side: "away", usual: 0.6, title: team("away", "ou empate, e há menos de 4,5 golos") },
  "Casa & Over 1,5": { group: "combinada", side: "home", usual: 0.7, title: team("home", "vence e há mais de 1,5 golos") },
  "Casa & Under 4,5": { group: "combinada", side: "home", usual: 0.7, title: team("home", "vence e há menos de 4,5 golos") },
  "Fora & Over 1,5": { group: "combinada", side: "away", usual: 0.7, title: team("away", "vence e há mais de 1,5 golos") },
  "Fora & Under 4,5": { group: "combinada", side: "away", usual: 0.7, title: team("away", "vence e há menos de 4,5 golos") },
  "1X & Under 5,5": { group: "combinada", side: "home", usual: 0.6, title: team("home", "ou empate, e há menos de 5,5 golos") },
  "X2 & Under 5,5": { group: "combinada", side: "away", usual: 0.6, title: team("away", "ou empate, e há menos de 5,5 golos") },
  "Casa & Under 5,5": { group: "combinada", side: "home", usual: 0.7, title: team("home", "vence e há menos de 5,5 golos") },
  "Fora & Under 5,5": { group: "combinada", side: "away", usual: 0.7, title: team("away", "vence e há menos de 5,5 golos") },
  "BTTS & Over 2,5": { group: "ambas", usual: 0.8, title: () => "Ambas marcam e há mais de 2,5 golos" },
  "1X & BTTS": { group: "combinada", side: "home", usual: 0.6, title: team("home", "ou empate, e ambas marcam") },
  "X2 & BTTS": { group: "combinada", side: "away", usual: 0.6, title: team("away", "ou empate, e ambas marcam") },
  "Casa ou Over 2,5": { group: "combinada", side: "home", usual: 0.5, title: team("home", "vence ou há mais de 2,5 golos") },
  "Fora ou Over 2,5": { group: "combinada", side: "away", usual: 0.5, title: team("away", "vence ou há mais de 2,5 golos") },
  "Casa ou BTTS": { group: "combinada", side: "home", usual: 0.5, title: team("home", "vence ou ambas marcam") },
  "Fora ou BTTS": { group: "combinada", side: "away", usual: 0.5, title: team("away", "vence ou ambas marcam") },
  "1–3 golos": { group: "golos", usual: 0.6, title: () => "Entre 1 e 3 golos no jogo" },
  "1–4 golos": { group: "golos", usual: 0.6, title: () => "Entre 1 e 4 golos no jogo" },
  "2–4 golos": { group: "golos", usual: 0.6, title: () => "Entre 2 e 4 golos no jogo" },
  "2–5 golos": { group: "golos", usual: 0.6, title: () => "Entre 2 e 5 golos no jogo" },
  "2–3 golos": { group: "golos", usual: 0.6, title: () => "2 ou 3 golos no jogo" },
};

/** O nome de cada aposta, como a app o escreve. */
export const MARKET_TITLES: Record<string, (home: string, away: string) => string> = Object.fromEntries(Object.entries(MARKETS).map(([id, { title }]) => [id, title]));

const HALF: Record<string, (home: string, away: string) => string> = { "1": team("home", "vence a 2.ª parte"), "2": team("away", "vence a 2.ª parte"), "1X": team("home", "não perde a 2.ª parte"), X2: team("away", "não perde a 2.ª parte") };
/** O nome de uma aposta, também das da 2.ª parte, que levam o resultado ao intervalo no fim. */
export function marketTitle(market: string): ((home: string, away: string) => string) | undefined {
  const pace = readPaceMarket(market);
  if (pace) return (home, away) => paceTitle(home, away, pace);
  const half = /^2P (1|2|1X|X2) @\d+-\d+$/.exec(market);
  return half ? HALF[half[1]] : Object.prototype.hasOwnProperty.call(MARKET_TITLES, market) ? MARKET_TITLES[market] : undefined;
}

const PROPS = new Set(["Cantos", "Remates enquadrados", "Cartões", "Jogador a marcar"]);
const SIDED = new Set(["resultado", "dupla", "handicap", "combinada", "baliza"]);
const RESULT = new Set(["1", "X", "2", "1X", "12", "X2"]);

/** Acima disto a aposta já está quase decidida e nenhuma casa a paga. */
const MAX_PROBABILITY = 0.965;
/** Odd máxima das arriscadas: para cima é lotaria. Só se passa daqui quando faltam apostas. */
const MAX_ODDS = 6;
const LAST_RESORT_ODDS = 12;

export const tierOf = (odds: number): TierId => (odds <= 1.25 ? "cautelosas" : odds <= 1.6 ? "normais" : "arriscadas");

function reweight(matrix: number[][], target: { home: number; draw: number; away: number }): number[][] {
  const fit = summarize(matrix);
  const ratio = (wanted: number, now: number) => (now > 1e-9 ? wanted / now : 0);
  const next = matrix.map((row, h) => row.map((p, a) => p * (h > a ? ratio(target.home, fit.home) : h === a ? ratio(target.draw, fit.draw) : ratio(target.away, fit.away))));
  const sum = next.flat().reduce((total, p) => total + p, 0);
  return sum > 0 ? next.map((row) => row.map((p) => p / sum)) : matrix;
}

/** Probabilidade de cada resultado final, coerente com as percentagens 1X2 do cartão. */
export function finalScoreMatrix(match: MatchView, live: LiveForecast | null): number[][] {
  if (match.phase === "in" && live) {
    const rest = scoreMatrix(live.remainingXg.home, live.remainingXg.away, 0, 8);
    const size = Math.max(live.score.home, live.score.away) + 9;
    const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    rest.forEach((row, h) => row.forEach((p, a) => { matrix[h + live.score.home][a + live.score.away] = p; }));
    return reweight(matrix, live.probabilities);
  }
  const rho = match.consensus ? MARKET_RHO : SHOT_STRENGTH_RHO;
  return reweight(scoreMatrix(match.homeXg, match.awayXg, rho), forecastProbabilities(match));
}

const overlap = (matrix: number[][], a: boolean[], b: boolean[]) => {
  let joint = 0, differs = 0, index = 0;
  for (const row of matrix) for (const p of row) {
    if (a[index] && b[index]) joint += p;
    else if (a[index] !== b[index]) differs += p;
    index++;
  }
  return { joint, differs };
};

/** O maior grupo de apostas compatíveis entre si; em caso de empate, o que tem as melhores. A lista vem ordenada. */
function bestCoherentSet(items: Candidate[], compatible: (a: Candidate, b: Candidate) => boolean): Candidate[] {
  const allowed = items.map((a) => items.map((b) => a !== b && compatible(a, b)));
  let best: number[] = [];
  const search = (start: number, chosen: number[]) => {
    if (chosen.length > best.length) best = chosen;
    for (let i = start; i < items.length && best.length < PER_TIER; i++) {
      if (chosen.every((k) => allowed[k][i])) search(i + 1, [...chosen, i]);
    }
  };
  search(0, []);
  return best.map((index) => items[index]);
}

export type TierInput = {
  match: MatchView;
  report?: MatchAgentReport | null;
  live?: LiveForecast | null;
  liveReport?: LiveMatchAgentReport | null;
  betclic?: BetclicOdds | null;
};

export function buildBetTiers({ match, report, live, liveReport, betclic }: TierInput): BetTiers | null {
  if (match.phase === "post" || (match.phase === "in" && !live)) return null;
  const playing = match.phase === "in";
  const matrix = finalScoreMatrix(match, live ?? null);
  const goalsOdds = impliedTotalGoals(match.marketTotal) !== null;
  const favourite = favouriteOf(playing && live ? live.probabilities : forecastProbabilities(match));
  const study = playing ? liveReport?.liveStudy : report?.preMatchStudy;
  const chosen = new Set((study?.topOpportunities ?? []).map((item) => item.market));

  const bookOdds = (market: string): number | null => {
    if (playing) return null;
    if (market === "1") return betclic?.home ?? match.odds?.home ?? null;
    if (market === "X") return betclic?.draw ?? match.odds?.draw ?? null;
    if (market === "2") return betclic?.away ?? match.odds?.away ?? null;
    const total = match.marketTotal;
    if (!total) return null;
    const line = total.line.toFixed(1).replace(".", ",");
    return market === `Over ${line}` ? total.over : market === `Under ${line}` ? total.under : null;
  };

  const make = (base: Omit<Candidate, "tier" | "score" | "fairOdds">, usual: number, calibrated: boolean): Candidate[] => {
    const { bookOdds: book, probability: raw } = base;
    if (!(raw > 0) || raw > MAX_PROBABILITY) return [];
    // As apostas de resultado têm de bater certo com as percentagens do cartão.
    const probability = playing || RESULT.has(base.market) ? raw : reviewed(`futebol|${tierOf(book ?? 1 / raw)}`, raw);
    const fairOdds = 1 / probability;
    const odds = book ?? fairOdds;
    if (odds > LAST_RESORT_ODDS || odds < 1.02) return [];
    const tier = tierOf(odds);
    const { target } = TIERS.find((item) => item.id === tier)!;
    const value = book === null ? 0 : Math.max(-0.5, Math.min(0.5, (probability * book - 1) * 6));
    const score = usual + (calibrated ? 0.35 : 0) + (base.fromAgents ? 0.5 : 0) + value
      - Math.abs(Math.log(odds / target)) * (tier === "arriscadas" ? 1.6 : 4);
    return [{ ...base, probability, ...(probability === raw ? {} : { base: raw }), fairOdds, tier, score }];
  };

  const candidates: Candidate[] = Object.entries(MARKETS).flatMap(([name, market]) => {
    // Contrariar o favorito nas apostas de resultado desmentia o prognóstico do cartão. Sobra a proteção com handicap.
    const against = SIDED.has(market.group) && Boolean(market.side) && favourite.side !== "draw" && market.side !== favourite.side;
    if (against && !/^AH \w+ \+/.test(name)) return [];
    const wins: boolean[] = [];
    let probability = 0;
    matrix.forEach((row, h) => row.forEach((p, a) => {
      const won = resolveBinaryMarketOutcome(name, h, a) === true;
      wins.push(won);
      if (won) probability += p;
    }));
    const corrected = playing || RESULT.has(name) ? null : calibrateMarketProbability("core", name, probability, goalsOdds);
    return make({
      id: name, market: name, title: market.title(match.home, match.away), selection: market.title(match.home, match.away), probability: corrected ?? probability,
      bookOdds: bookOdds(name), fromAgents: chosen.has(name), group: market.group, against, wins,
    }, market.usual, corrected !== null || RESULT.has(name));
  });

  const props: Array<Pick<PreMatchMarketOpportunity, "id" | "market" | "selection" | "probability"> & { category: string; calibrated?: boolean }> =
    playing ? (liveReport?.liveStudy?.topOpportunities ?? []) : (report?.preMatchStudy?.propOpportunities ?? []);
  for (const prop of props) {
    if (!PROPS.has(prop.category)) continue;
    candidates.push(...make({
      id: prop.id, market: prop.market, title: readableBet(prop.selection), selection: prop.selection, probability: prop.probability,
      bookOdds: null, fromAgents: true, group: prop.category, against: false, wins: null,
    }, 0.4, Boolean(prop.calibrated)));
  }

  /** Duas apostas do mesmo jogo não se podem contradizer nem ser a mesma com outro nome. */
  const goTogether = (a: Candidate, b: Candidate, minLift: number, minDiff: number) => {
    if (!a.wins || !b.wins) return a.group !== b.group;
    const { joint, differs } = overlap(matrix, a.wins, b.wins);
    return differs > minDiff && joint > 0.01 && joint >= minLift * a.probability * b.probability;
  };
  const extreme = (item: Candidate) => item.against || (item.bookOdds ?? item.fairOdds) > MAX_ODDS;

  const picked: Candidate[] = [];
  for (const pass of [{ lift: 0.75, perGroup: 1 }, { lift: 0.75, perGroup: 2 }, { lift: 0.5, perGroup: PER_TIER }]) {
    for (const { id } of TIERS) {
      const inTier = () => picked.filter((item) => item.tier === id);
      for (const candidate of candidates.filter((item) => item.tier === id && !extreme(item)).sort((a, b) => b.score - a.score)) {
        if (inTier().length >= PER_TIER) break;
        if (picked.includes(candidate) || inTier().filter((item) => item.group === candidate.group).length >= pass.perGroup) continue;
        if (picked.every((other) => goTogether(candidate, other, pass.lift, 0.02))) picked.push(candidate);
      }
    }
  }
  // Jogos desequilibrados ou perto do fim: recomeça o nível em falta, exigindo coerência só dentro dele.
  for (const { id } of TIERS) {
    if (picked.filter((item) => item.tier === id).length >= PER_TIER) continue;
    const best = bestCoherentSet(
      candidates.filter((item) => item.tier === id).sort((a, b) => Number(extreme(a)) - Number(extreme(b)) || b.score - a.score).slice(0, 24),
      (a, b) => goTogether(a, b, 0, 0.005),
    );
    if (best.length > picked.filter((item) => item.tier === id).length) {
      picked.splice(0, picked.length, ...picked.filter((item) => item.tier !== id), ...best);
    }
  }

  const result: BetTiers = { cautelosas: [], normais: [], arriscadas: [] };
  for (const { tier, group: _group, against: _against, wins: _wins, ...bet } of picked.sort((a, b) => b.probability - a.probability)) result[tier].push(bet);
  return result;
}
