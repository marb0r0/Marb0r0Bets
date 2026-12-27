/** Prognósticos que o bot envia: usam a mesma previsão que a app mostra. */
import { computeMarketConsensus, type LiveForecast, type MatchView } from "./football.ts";
import { safestLine } from "./safest-line.ts";
import {
  getCalibratedProbabilityBias, getLearningScoreAdjustment, type TelegramLearningState, type TelegramPreLiveReading,
} from "./telegram-alerts.ts";

const whole = (probability: number) => `${Math.round(probability * 100)}%`;

/** Leitura pré-jogo, ou null se o jogo não tem odds 1X2 utilizáveis. */
export function buildPreLiveReading(match: MatchView, now = Date.now()): TelegramPreLiveReading | null {
  const consensus = match.consensus ?? computeMarketConsensus(match);
  if (match.phase !== "pre" || !match.odds || !consensus) return null;
  const side = consensus.topOutcome === "1" ? "home" : consensus.topOutcome === "X" ? "draw" : "away";
  const pickLabel = side === "draw" ? "Empate (X)" : `${match[side]} (${consensus.topOutcome})`;

  const line = safestLine({ ...match, consensus }, now);

  return {
    matchId: match.id,
    league: match.league,
    match: `${match.home} vs ${match.away}`,
    kickoff: match.kickoff,
    pickLabel,
    safeLine: line ? `${line.label}: ${whole(line.probability)} (justa ${line.fairOdds.toFixed(2)})` : null,
    odd: match.odds[side],
    fairProbPct: consensus.topProbability * 100,
    modelProbPct: match.modelRaw[side] * 100,
    probabilities: { home: consensus.home * 100, draw: consensus.draw * 100, away: consensus.away * 100 },
    xgHome: match.homeXg,
    xgAway: match.awayXg,
    over25Pct: match.model.over25 * 100,
    bttsPct: match.model.btts * 100,
    book: match.book,
    // Só com histórico da liga a segunda opinião do modelo merece ser mostrada
    historicalMatches: match.modelSource === "historical-strength" ? match.historicalMatches : 0,
    agentSnapshot: {
      mercado: Number(consensus.topProbability.toFixed(4)),
      forca_xg: Number(match.modelRaw[side].toFixed(4)),
    },
  };
}

export type LiveCall = { label: string; market: string | null; reason: string; probability: number | null };

/** Acima deste valor a odd já não paga; abaixo é quase moeda ao ar. */
const LIVE_MAX_PROBABILITY = 0.85;
const LIVE_MIN_PROBABILITY = 0.55;

/** Jogadas que o bot pode propor com o resultado atual. `source` é o nome do mercado no modelo. */
function liveOptions(match: MatchView, homeScore: number, awayScore: number) {
  const total = homeScore + awayScore;
  const line = (value: number) => `${value},5`;
  return [
    { label: `Mais de ${line(total)} golos`, market: `Over ${total}.5`, source: `Over ${line(total)}`, why: "ainda falta pelo menos um golo" },
    { label: `Menos de ${line(total + 1)} golos`, market: `Under ${total + 1}.5`, source: `Under ${line(total + 1)}`, why: "no máximo mais um golo" },
    ...(homeScore > 0 && awayScore > 0 ? [] : [
      { label: "Ambas marcam", market: "BTTS Yes", source: "BTTS — Sim", why: "as duas equipas marcam até ao fim" },
      { label: "Ambas marcam: não", market: "BTTS No", source: "BTTS — Não", why: "pelo menos uma equipa fica a zero" },
    ]),
    { label: `Vitória ${match.home}`, market: "1", source: "1", why: `vitória de ${match.home}` },
    { label: `Vitória ${match.away}`, market: "2", source: "2", why: `vitória de ${match.away}` },
    { label: `${match.home} ou Empate (1X)`, market: "1X", source: "1X", why: `${match.home} não perde` },
    { label: `${match.away} ou Empate (X2)`, market: "X2", source: "X2", why: `${match.away} não perde` },
  ];
}

/** Nome do mercado na app. */
export const sourceOf = (market: string): string =>
  market === "BTTS Yes" ? "BTTS — Sim" : market === "BTTS No" ? "BTTS — Não" : market.replace(/^(Over|Under) (\d+)\.5$/, "$1 $2,5");

/**
 * Jogada ao vivo com maior probabilidade no modelo ao vivo, dentro do intervalo em que a odd ainda pode pagar.
 * Sem modelo ao vivo fiável não há jogada: o bot não inventa uma percentagem.
 */
export function pickLiveCall(params: {
  match: MatchView;
  minute: number;
  homeScore: number;
  awayScore: number;
  shotsOnTarget?: number;
  forecast: LiveForecast | null | undefined;
  learning?: TelegramLearningState;
  /** Limita a escolha a estes mercados do modelo. */
  only?: string[];
}): LiveCall {
  const { match, minute, homeScore, awayScore, forecast, learning } = params;
  const none = (reason: string): LiveCall => ({ label: "sem jogada recomendada", market: null, reason, probability: null });
  if (!forecast) return none("Sem dados ao vivo suficientes para calcular probabilidades.");
  if (forecast.varFreezeAlert || forecast.scoreReconciled === false) {
    return none("Resultado em revisão ou por confirmar. Esperar antes de decidir.");
  }

  const probabilityOf = (name: string) => forecast.markets.find((m) => m.name === name)?.probability ?? null;
  const candidates = params.only ?? liveOptions(match, homeScore, awayScore).map((option) => option.source);

  const ranked = liveOptions(match, homeScore, awayScore)
    .filter((option) => candidates.includes(option.source))
    .flatMap((option) => {
      const raw = probabilityOf(option.source);
      if (raw === null || getLearningScoreAdjustment(learning, match.league, option.market, "in").avoid) return [];
      const probability = raw - getCalibratedProbabilityBias(learning, match.league, option.market, "in");
      return probability >= LIVE_MIN_PROBABILITY && probability <= LIVE_MAX_PROBABILITY ? [{ ...option, probability }] : [];
    })
    .sort((a, b) => b.probability - a.probability);
  const best = ranked[0];
  if (!best) return none("Nenhuma linha junta boa probabilidade e odd que compense neste momento.");

  const remaining = forecast.remainingXg.home + forecast.remainingXg.away;
  const shots = params.shotsOnTarget ? `, ${params.shotsOnTarget} remates à baliza` : "";
  return {
    label: best.label,
    market: best.market,
    probability: best.probability,
    reason:
      `${whole(best.probability)} de probabilidade: ${best.why}. Só compensa com odd acima de ${(1 / best.probability).toFixed(2)}. ` +
      `${homeScore}-${awayScore}${minute > 0 ? ` aos ${minute}'` : ""}${shots}; esperam-se mais ${remaining.toFixed(1).replace(".", ",")} golos.`,
  };
}

/** Último prognóstico enviado para um jogo, com as probabilidades desse momento. */
export type SentForecast = { market: string; label: string; probabilities: Record<string, number>; count: number };

export const probabilitiesByMarket = (markets: Array<{ name: string; probability: number }>): Record<string, number> =>
  Object.fromEntries(markets.map((m) => [m.name, Number(m.probability.toFixed(3))]));

/** Diferença mínima, para o bot não andar a trocar de ideias por meio ponto. */
const OVERTAKE_MARGIN = 0.05;
/** Depois disto já quase não há mercado aberto. */
const OVERTAKE_LAST_MINUTE = 85;

/**
 * Prognóstico que estava atrás do último enviado e agora lhe passou à frente, ou null.
 * Uma linha que já era mais provável nessa altura (por exemplo “ou empate”) não é novidade.
 */
export function pickOvertaking(params: Parameters<typeof pickLiveCall>[0] & { sent: SentForecast }): LiveCall | null {
  const { sent, forecast, minute } = params;
  if (!forecast || minute > OVERTAKE_LAST_MINUTE) return null;
  const source = sourceOf(sent.market);
  const before = sent.probabilities[source];
  const now = forecast.markets.find((m) => m.name === source)?.probability;
  if (before === undefined || now === undefined) return null;
  const only = forecast.markets
    .filter((m) => m.name !== source && (sent.probabilities[m.name] ?? 1) < before && m.probability >= now + OVERTAKE_MARGIN)
    .map((m) => m.name);
  const call = pickLiveCall({ ...params, only });
  if (!call.market) return null;
  return { ...call, reason: `Passou à frente de “${sent.label}”, que tinha ${whole(before)} e agora tem ${whole(now)}. ${call.reason}` };
}
