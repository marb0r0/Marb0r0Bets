/**
 * Aprendizagem contínua: a cada recolha, os jogos terminados corrigem os mercados e o peso de cada agente.
 *
 * Mercados: a correção é um desvio em logit, que começa em zero (a experiência dos 21 890 jogos já está em
 * market-calibration.ts) e cresce com os casos. Só entra em uso depois de ter melhorado previsões de jogos
 * que ainda não tinha visto. Agentes: ganha peso quem acerta mais do que as odds de fecho já previam.
 */
import type { ShotPace } from "./remates-vivo.ts";
import { followsFavourite } from "./agent-evidence.ts";
import { resolveStudyMarket } from "./agent-learning.ts";
import { fairFromOdds, type EvidenceFile, type EvidenceRecord, type EvidenceResult } from "./evidence.ts";
import { calibrateMarketProbability } from "./market-calibration.ts";

export type MarketLesson = {
  casos: number; previsto: number; real: number;
  /** Desvio em logit aplicado à probabilidade quando `ativa`. */
  ajuste: number;
  ativa: boolean;
};
export type AgentLesson = { votos: number; peso: number };
export type Learning = {
  em: string; jogos: number;
  /** Chave `study|mercado` ou `core|mercado`. */
  mercados: Record<string, MarketLesson>;
  agentes: Record<string, AgentLesson>;
  /** Escolhas mostradas, por categoria. */
  revisao?: Record<string, MarketLesson>;
  /** Peso dos remates nos golos que faltam, ao vivo. */
  remates?: ShotPace;
  /** Erro da previsão por semana, ao lado do erro da odd de fecho nos mesmos jogos. */
  semanas: Array<{ inicio: string; jogos: number; erro: number; erroFecho: number | null }>;
};

export const MIN_CASES = 60;
/** Quanto pesa começar em zero: equivale a cerca de 150 casos. */
const PRIOR_INFORMATION = 30;
const MAX_ADJUST = 0.35;
/** Um caso antigo vale metade ao fim de tantos casos novos: a experiência recente conta mais. */
const HALF_LIFE_CASES = 600;
const AGENT_PRIOR_VOTES = 200;
const AGENT_HALF_LIFE_MS = 180 * 86_400_000;
const RESULT_DELAY_MS = 3 * 3_600_000;

const logit = (p: number) => Math.log(p / (1 - p));
const clampP = (p: number) => Math.min(0.985, Math.max(0.015, p));
export const shift = (p: number, by: number) => 1 / (1 + Math.exp(-(logit(clampP(p)) + by)));
const loss = (p: number, hit: number) => -Math.log(Math.max(1e-6, hit ? p : 1 - p));
const round = (value: number, digits = 4) => Number(value.toFixed(digits));
const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);

type Case = { at: number; p: number; hit: number };

/** Percorre os casos por ordem e, em cada um, só usa o que já se sabia antes desse jogo. */
export function learnMarket(cases: Case[]): MarketLesson {
  const list = [...cases].sort((a, b) => a.at - b.at);
  let error = 0, information = 0, known = 0;
  const decay = 0.5 ** (1 / HALF_LIFE_CASES);
  const adjust = () => Math.max(-MAX_ADJUST, Math.min(MAX_ADJUST, error / (information + PRIOR_INFORMATION)));
  const learnUntil = (at: number) => {
    for (; known < list.length && list[known].at + RESULT_DELAY_MS <= at; known++) {
      const { p, hit } = list[known];
      error = error * decay + (hit - p);
      information = information * decay + p * (1 - p);
    }
  };
  const gains = list.map((item) => {
    learnUntil(item.at);
    return loss(item.p, item.hit) - loss(shift(item.p, adjust()), item.hit);
  });
  learnUntil(Infinity);
  const gain = mean(gains);
  const error95 = Math.sqrt(gains.reduce((s, v) => s + (v - gain) ** 2, 0) / Math.max(1, gains.length - 1) / Math.max(1, gains.length)) * 1.64;
  return {
    casos: list.length, previsto: round(mean(list.map((c) => c.p))), real: round(mean(list.map((c) => c.hit))),
    ajuste: round(adjust()), ativa: list.length >= MIN_CASES && gain > error95 && Math.abs(adjust()) >= 0.01,
  };
}

/** Mercados presos às percentagens 1X2 do cartão: corrigi-los à parte dava números que não batem certo. */
const TIED_TO_1X2 = new Set(["1", "X", "2", "1X", "X2", "12"]);

type Finished = { game: EvidenceRecord; agents: string[]; result: EvidenceResult; at: number };

export function learn(files: EvidenceFile[], now: string): Learning {
  const nowMs = Date.parse(now);
  const done: Finished[] = files.flatMap((file) => Object.values(file.jogos).flatMap((game) =>
    game.resultado && !game.anulado ? [{ game, agents: file.agentes, result: game.resultado, at: Date.parse(game.inicio) }] : []));

  const cases = new Map<string, Case[]>();
  const add = (source: "study" | "core", market: string, at: number, p: number, result: EvidenceResult) => {
    if (TIED_TO_1X2.has(market)) return;
    const hit = resolveStudyMarket(market, result.g, result.est);
    if (hit === null || !(p > 0 && p < 1)) return;
    const key = `${source}|${market}`;
    if (!cases.has(key)) cases.set(key, []);
    cases.get(key)!.push({ at, p, hit: Number(hit) });
  };
  for (const { game, result, at } of done) {
    for (const [market, p] of Object.entries(game.ultima.ap ?? {})) add("study", market, at, p, result);
    for (const [market, raw] of Object.entries(game.ultima.mk)) {
      const p = calibrateMarketProbability("core", market, raw, game.ultima.tg === 1, null);
      if (p !== null) add("core", market, at, p, result);
    }
  }

  const agents = new Map<string, { votes: number; weight: number; edge: number }>();
  for (const { game, agents: ids, result, at } of done) {
    const reference = fairFromOdds(result.fecho) ?? game.ultima.p;
    const won = result.g[0] > result.g[1] ? 0 : result.g[0] === result.g[1] ? 1 : 2;
    const weight = 0.5 ** (Math.max(0, nowMs - at) / AGENT_HALF_LIFE_MS);
    [...game.ultima.votos].forEach((code, i) => {
      const pick = "1X2".indexOf(code), id = ids[i];
      if (pick < 0 || !id) return;
      const row = agents.get(id) ?? { votes: 0, weight: 0, edge: 0 };
      row.votes += 1;
      row.weight += weight;
      row.edge += weight * (Number(pick === won) - reference[pick]);
      agents.set(id, row);
    });
  }

  const weeks = new Map<string, Finished[]>();
  for (const item of done) {
    const day = new Date(item.at);
    const monday = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - ((day.getUTCDay() + 6) % 7))).toISOString().slice(0, 10);
    weeks.set(monday, [...(weeks.get(monday) ?? []), item]);
  }
  const outcome = (g: [number, number]) => (g[0] > g[1] ? 0 : g[0] === g[1] ? 1 : 2);

  return {
    em: now, jogos: done.length,
    mercados: Object.fromEntries([...cases].map(([key, list]): [string, MarketLesson] => [key, learnMarket(list)]).sort((a, b) => b[1].casos - a[1].casos)),
    agentes: Object.fromEntries([...agents].map(([id, row]): [string, AgentLesson] => {
      const edge = row.edge / (row.weight + AGENT_PRIOR_VOTES);
      // Quem só repete o favorito não acrescenta nada: não ganha peso por ter tido uma boa série.
      const peso = Math.max(0.4, Math.min(followsFavourite(id) ? 1 : 1.6, 1 + edge * 8));
      return [id, { votos: row.votes, peso: round(peso, 3) }];
    })),
    semanas: [...weeks].sort((a, b) => a[0].localeCompare(b[0])).slice(-12).map(([inicio, list]) => {
      const priced = list.flatMap((item) => { const close = fairFromOdds(item.result.fecho); return close ? [{ item, close }] : []; });
      const used = priced.length ? priced.map((x) => x.item) : list;
      return {
        inicio, jogos: list.length,
        erro: round(mean(used.map((x) => -Math.log(Math.max(1e-6, x.game.ultima.p[outcome(x.result.g)]))))),
        erroFecho: priced.length ? round(mean(priced.map((x) => -Math.log(Math.max(1e-6, x.close[outcome(x.item.result.g)]))))) : null,
      };
    }),
  };
}
