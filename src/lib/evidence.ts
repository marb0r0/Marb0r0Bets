/**
 * Prova dos prognósticos: o que se previu antes do jogo, o que aconteceu e o que cada agente acrescentou.
 *
 * O trabalho gratuito `recolher-dados` grava estes registos no ramo `dados` do GitHub. Depois do apito
 * inicial um registo não volta a mudar; o histórico do ramo prova quando foi gravado.
 */
import { isEcho } from "./agent-evidence.ts";
import { computeMarketConsensus, type MarketOdds } from "./football.ts";
import { resolveMarketOutcomes } from "./calibration.ts";
import { pairedBootstrapMeanDiff, rpsTriple } from "./forecast-metrics.ts";
import { remainingGoals } from "./live-model.ts";

export type Triple = [home: number, draw: number, away: number];
export type ForecastSnapshot = {
  /** Quando foi gravado e com que versão do modelo. */
  em: string;
  v: string;
  /** Previsão publicada e modelo das equipas sozinho. */
  p: Triple;
  m: Triple;
  odds: Triple | null;
  /** Golos esperados. */
  x: [home: number, away: number];
  /** Mercados de golos: probabilidade prevista. */
  mk: Record<string, number>;
  /** Melhores apostas do estudo: mercado e probabilidade antes de qualquer correção aprendida. */
  ap?: Record<string, number>;
  /** Havia odds de mais/menos golos. */
  tg?: 1;
  /** Um carácter por agente, pela ordem de `EvidenceFile.agentes`: 1, X, 2 ou ponto (sem voto). */
  votos: string;
};
export type EvidenceResult = {
  g: [home: number, away: number];
  fecho: Triple | null;
  /** Minuto e equipa (0 casa, 1 fora) de cada golo e de cada vermelho. */
  golos: Array<[minute: number, side: 0 | 1]>;
  vermelhos: Array<[minute: number, side: 0 | 1]>;
  /** Números finais para fechar cantos, remates e cartões. */
  est?: { cantos?: [number, number]; enquadrados?: [number, number]; amarelos?: [number, number] };
};
export type EvidenceRecord = {
  liga: string; casa: string; fora: string; inicio: string;
  /** Primeiro registo: nunca muda. */
  primeira: ForecastSnapshot;
  /** Último registo antes do jogo. */
  ultima: ForecastSnapshot;
  resultado: EvidenceResult | null;
  /** Adiado ou cancelado: não conta. */
  anulado?: true;
};
export type EvidenceFile = { agentes: string[]; jogos: Record<string, EvidenceRecord> };

export type AgentVerdict = "ensaio" | "em avaliação" | "ajuda" | "repete o favorito" | "retirado";
export type AgentScore = {
  id: string;
  /** Nome mostrado; acrescentado pela recolha. */
  nome?: string;
  votos: number; acertos: number;
  /** Acertos que as odds de fecho já previam para os mesmos votos. */
  esperados: number;
  /** Acertos a mais ou a menos por cada 100 votos, com a margem de erro de 95%. */
  ganho: number; margem: number;
  /** Quanto a odd se mexeu a favor do voto até ao fecho, em percentagem. `null` sem odds. */
  fecho: number | null; fechoMargem: number | null; comOdds: number;
  favorito: number;
  veredito: AgentVerdict;
};
export type Bin = { de: number; n: number; previsto: number; real: number };
export type EvidenceSummary = {
  em: string;
  registados: number; terminados: number; ligas: number;
  previsao: { n: number; perda: number; perdaFecho: number | null; favorito: number; favoritoPrevisto: number; perdaModelo: number;
    /** RPS: conta a distância ao resultado (prever empate falha menos do que prever a derrota). */
    rps?: number; rpsFecho?: number | null;
    /** Diferença de erro para a odd de fecho, com o intervalo de 95% por bootstrap. Negativo é melhor. */
    contraFecho?: { diferenca: number; de: number; a: number; n: number } | null } | null;
  /** Mercados de golos, por faixa de probabilidade. */
  calibracao: Bin[];
  aoVivo: Array<{ minuto: number; n: number; previsto: number; real: number }>;
  semana: { n: number; favorito: number; favoritoPrevisto: number } | null;
  agentes: AgentScore[];
};

export const TRIAL_VOTES = 200;
export const RETIRE_VOTES = 500;
const MARKETS = ["Over 1,5", "Over 2,5", "Over 3,5", "BTTS — Sim", "Casa over 0,5", "Fora over 0,5", "1X", "X2"];
const DAY = 86_400_000;

export const triple = (o: { home: number; draw: number; away: number }): Triple => [o.home, o.draw, o.away];
const round = (value: number, digits = 4) => Number(value.toFixed(digits));
const roundTriple = (t: Triple): Triple => t.map((v) => round(v)) as Triple;

export function buildSnapshot(input: {
  now: string; version: string;
  forecast: { home: number; draw: number; away: number };
  modelRaw: { home: number; draw: number; away: number };
  odds: MarketOdds; homeXg: number; awayXg: number;
  markets: Array<{ name: string; probability: number }>;
  votes: Array<{ id: string; vote: string; status?: string }>;
  bets?: Array<{ market: string; probability: number; calibrated?: boolean }>;
  goalsOdds?: boolean;
}, agents: string[]): ForecastSnapshot {
  const codes = new Map<string, string>();
  for (const vote of input.votes) {
    if (isEcho(vote.id)) continue;
    if (vote.status === "waiting" || !["1", "X", "2"].includes(vote.vote)) continue;
    if (!agents.includes(vote.id)) agents.push(vote.id);
    codes.set(vote.id, vote.vote);
  }
  return {
    em: input.now, v: input.version,
    p: roundTriple(triple(input.forecast)), m: roundTriple(triple(input.modelRaw)),
    odds: input.odds ? triple(input.odds) : null,
    x: [round(input.homeXg, 3), round(input.awayXg, 3)],
    mk: Object.fromEntries(input.markets.filter((m) => MARKETS.includes(m.name)).map((m) => [m.name, round(m.probability)])),
    ...(input.bets?.length ? { ap: Object.fromEntries(input.bets.filter((b) => b.calibrated).map((b) => [b.market, round(b.probability)])) } : {}),
    ...(input.goalsOdds ? { tg: 1 as const } : {}),
    votos: agents.map((id) => codes.get(id) ?? ".").join(""),
  };
}

/** Junta um registo. Depois do início o jogo fica fechado; o primeiro registo nunca é substituído. */
export function recordForecast(
  file: EvidenceFile, id: string,
  match: Pick<EvidenceRecord, "liga" | "casa" | "fora" | "inicio">,
  snapshot: ForecastSnapshot,
): boolean {
  if (!(Date.parse(snapshot.em) < Date.parse(match.inicio))) return false;
  const existing = file.jogos[id];
  if (existing?.resultado || (existing?.anulado && existing.inicio === match.inicio)) return false;
  if (existing && Date.parse(existing.inicio) <= Date.parse(snapshot.em) && existing.inicio === match.inicio) return false;
  file.jogos[id] = { ...match, primeira: existing?.primeira ?? snapshot, ultima: snapshot, resultado: null };
  return true;
}

/** Probabilidades das odds sem margem. */
export function fairFromOdds(odds: Triple | null | undefined): Triple | null {
  if (!odds) return null;
  const fair = computeMarketConsensus({
    home: "", away: "", modelRaw: { home: 1 / 3, draw: 1 / 3, away: 1 / 3 }, modelSource: "recent-form", historicalMatches: 0,
    odds: { home: odds[0], draw: odds[1], away: odds[2] },
  })?.fairMarket;
  return fair ? triple(fair) : null;
}

const outcomeIndex = ([h, a]: [number, number]): 0 | 1 | 2 => (h > a ? 0 : h === a ? 1 : 2);
const loss = (p: number) => -Math.log(Math.max(1e-6, p));
const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
const top = (p: Triple): 0 | 1 | 2 => (p[0] >= p[1] && p[0] >= p[2] ? 0 : p[2] >= p[1] ? 2 : 1);

/**
 * Entre mais de 100 agentes, alguns parecem bons por sorte: para dizer que um ajuda exige-se um desvio de 3,3
 * erros-padrão (equivale a 5% de engano no conjunto dos agentes).
 */
const PROOF = 3.3;

/** Medidas que não se deixam enganar pela sorte: RPS e intervalo da diferença para a odd de fecho. */
function proper(rows: Array<{ p: Triple; close: Triple | null; won: 0 | 1 | 2 }>) {
  const rps = (t: Triple, won: 0 | 1 | 2) => rpsTriple({ home: t[0], draw: t[1], away: t[2] }, won);
  const closed = rows.flatMap((r) => (r.close ? [{ ...r, close: r.close }] : []));
  const diff = closed.length >= 30 ? pairedBootstrapMeanDiff(closed.map((r) => loss(r.p[r.won]) - loss(r.close[r.won])), { iterations: 1000 }) : null;
  return {
    rps: round(mean(rows.map((r) => rps(r.p, r.won)))),
    rpsFecho: closed.length ? round(mean(closed.map((r) => rps(r.close, r.won)))) : null,
    contraFecho: diff ? { diferenca: round(diff.mean), de: round(diff.low), a: round(diff.high), n: diff.n } : null,
  };
}

function verdict(s: Omit<AgentScore, "veredito">): AgentVerdict {
  if (s.votos < TRIAL_VOTES) return "ensaio";
  const proven = (value: number, margin: number | null) => margin !== null && margin > 0 && value > (margin / 1.96) * PROOF;
  if (proven(s.ganho, s.margem) || (s.fecho !== null && s.comOdds >= TRIAL_VOTES && proven(s.fecho, s.fechoMargem))) return "ajuda";
  if (s.favorito >= 0.8) return "repete o favorito";
  return s.votos >= RETIRE_VOTES ? "retirado" : "em avaliação";
}

export function summariseEvidence(files: EvidenceFile[], now: string): EvidenceSummary {
  const rows = files.flatMap((file) => Object.values(file.jogos).map((game) => ({ game, agents: file.agentes })))
    .filter(({ game }) => !game.anulado);
  const done = rows.flatMap(({ game, agents }) => (game.resultado ? [{ game, agents, result: game.resultado, won: outcomeIndex(game.resultado.g) }] : []));
  const nowMs = Date.parse(now);

  const priced = done.flatMap((d) => {
    const close = fairFromOdds(d.result.fecho);
    return close ? [{ ...d, close }] : [];
  });
  const hitRate = (list: typeof done) => ({
    n: list.length,
    favorito: round(mean(list.map((d) => Number(top(d.game.ultima.p) === d.won)))),
    favoritoPrevisto: round(mean(list.map((d) => d.game.ultima.p[top(d.game.ultima.p)]))),
  });

  const bins = new Map<number, { p: number[]; hit: number[] }>();
  for (const { game, result } of done) {
    const outcomes = resolveMarketOutcomes(
      Object.fromEntries(Object.entries(game.ultima.mk).map(([name, probability]) => [name, { probability }])), result.g[0], result.g[1]);
    for (const market of Object.values(outcomes)) {
      // Cada mercado conta pelo lado mais provável.
      const p = Math.max(market.probability, 1 - market.probability);
      const hit = Number(market.outcome === (market.probability >= 0.5));
      const from = Math.min(0.9, Math.floor(p * 10) / 10);
      const bin = bins.get(from) ?? { p: [], hit: [] };
      bin.p.push(p); bin.hit.push(hit);
      bins.set(from, bin);
    }
  }

  const agentRows = new Map<string, { hit: number[]; expected: number[]; move: number[]; favourite: number[] }>();
  for (const { game, agents, result, won } of done) {
    const close = fairFromOdds(result.fecho), open = fairFromOdds(game.ultima.odds);
    const reference = close ?? game.ultima.p;
    [...game.ultima.votos].forEach((code, i) => {
      const pick = "1X2".indexOf(code);
      const id = agents[i];
      if (pick < 0 || !id || isEcho(id)) return;
      const row = agentRows.get(id) ?? { hit: [], expected: [], move: [], favourite: [] };
      row.hit.push(Number(pick === won));
      row.expected.push(reference[pick]);
      row.favourite.push(Number(pick === top(reference)));
      if (close && open) row.move.push(Math.log(close[pick] / open[pick]) * 100);
      agentRows.set(id, row);
    });
  }
  const agentes = [...agentRows].map(([id, row]): AgentScore => {
    const n = row.hit.length;
    const acertos = row.hit.reduce((s, v) => s + v, 0), esperados = row.expected.reduce((s, v) => s + v, 0);
    const variance = row.expected.reduce((s, p) => s + p * (1 - p), 0);
    const move = row.move.length ? mean(row.move) : null;
    const moveSd = row.move.length > 1 ? Math.sqrt(row.move.reduce((s, v) => s + (v - move!) ** 2, 0) / (row.move.length - 1)) : null;
    const base = {
      id, votos: n, acertos, esperados: round(esperados, 1),
      ganho: round(((acertos - esperados) / n) * 100, 2), margem: round((1.96 * Math.sqrt(variance) / n) * 100, 2),
      fecho: move === null ? null : round(move, 3),
      fechoMargem: moveSd === null ? null : round((1.96 * moveSd) / Math.sqrt(row.move.length), 3),
      comOdds: row.move.length, favorito: round(mean(row.favourite), 3),
    };
    return { ...base, veredito: verdict(base) };
  }).sort((a, b) => b.votos - a.votos || a.id.localeCompare(b.id));

  const live = [15, 30, 45, 60, 75, 85].map((minuto) => {
    const at = done.filter((d) => d.result.golos.length === d.result.g[0] + d.result.g[1]);
    const values = at.map(({ game, result }) => {
      const count = (events: EvidenceResult["golos"], side: 0 | 1) => events.filter(([m, s]) => m <= minuto && s === side).length;
      const score = { home: count(result.golos, 0), away: count(result.golos, 1) };
      const left = remainingGoals({
        prior: { home: game.ultima.x[0], away: game.ultima.x[1] }, priorSource: game.ultima.odds ? "odds" : "model", minute: minuto, score,
        evidence: { reds: { home: count(result.vermelhos, 0), away: count(result.vermelhos, 1) } },
      });
      return { previsto: left.home + left.away, real: result.g[0] + result.g[1] - score.home - score.away };
    });
    return { minuto, n: values.length, previsto: round(mean(values.map((v) => v.previsto)), 3), real: round(mean(values.map((v) => v.real)), 3) };
  }).filter((row) => row.n > 0);

  const week = done.filter((d) => nowMs - Date.parse(d.game.inicio) <= 7 * DAY);
  return {
    em: now, registados: rows.length, terminados: done.length, ligas: new Set(rows.map((r) => r.game.liga)).size,
    previsao: done.length ? {
      ...hitRate(done),
      ...proper(priced.length ? priced.map((d) => ({ p: d.game.ultima.p, close: d.close, won: d.won })) : done.map((d) => ({ p: d.game.ultima.p, close: null, won: d.won }))),
      perda: round(mean((priced.length ? priced : done).map((d) => loss(d.game.ultima.p[d.won])))),
      perdaFecho: priced.length ? round(mean(priced.map((d) => loss(d.close[d.won])))) : null,
      perdaModelo: round(mean((priced.length ? priced : done).map((d) => loss(d.game.ultima.m[d.won])))),
    } : null,
    calibracao: [...bins].sort((a, b) => a[0] - b[0]).map(([de, b]) => ({ de, n: b.p.length, previsto: round(mean(b.p)), real: round(mean(b.hit)) })),
    aoVivo: live,
    semana: week.length ? hitRate(week) : null,
    agentes,
  };
}
