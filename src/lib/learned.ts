import { setShotPace } from "./remates-vivo.ts";

/** O que a aprendizagem contínua (learning.ts) mandou aplicar. Sem dados, tudo fica como foi calibrado de origem. */
export type LearnedInput = {
  em: string;
  mercados: Record<string, { ajuste: number; ativa: boolean }>;
  agentes: Record<string, { votos: number; peso: number }>;
  /** Revisão das escolhas mostradas, por categoria (evolucao.ts). */
  revisao?: Record<string, { ajuste: number; ativa: boolean }>;
  remates?: unknown;
};

let version = "";
let markets = new Map<string, number>();
let weights: Record<string, number> = {};
let review = new Map<string, number>();
const active = (rows: Record<string, { ajuste: number; ativa: boolean }> | undefined): Map<string, number> =>
  new Map(Object.entries(rows ?? {}).flatMap(([key, m]): Array<[string, number]> => (m.ativa && Number.isFinite(m.ajuste) && Math.abs(m.ajuste) <= 0.35 ? [[key, m.ajuste]] : [])));

export function setLearned(input: LearnedInput | null): void {
  version = input?.em ?? "";
  setShotPace(input?.remates ?? null);
  markets = active(input?.mercados);
  review = active(input?.revisao);
  weights = Object.fromEntries(Object.entries(input?.agentes ?? {}).flatMap(([id, a]): Array<[string, number]> =>
    a.votos >= 30 && a.peso >= 0.4 && a.peso <= 1.6 ? [[id, a.peso]] : []));
}
export const learnedVersion = (): string => version;
export const learnedShift = (source: "core" | "study", market: string): number => markets.get(`${source}|${market}`) ?? 0;
/** Hipótese corrigida pelo que aconteceu às escolhas dessa categoria. */
export function reviewed(group: string, probability: number): number {
  const by = review.get(group);
  return by ? 1 / (1 + Math.exp(-(Math.log(probability / (1 - probability)) + by))) : probability;
}
/** O peso aprendido com todos os jogos vale mais do que o deste dispositivo. */
export const withLearnedWeights = (local: Record<string, number> | undefined): Record<string, number> => ({ ...local, ...weights });
