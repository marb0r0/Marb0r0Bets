/** O que a aprendizagem contínua (learning.ts) mandou aplicar. Sem dados, tudo fica como foi calibrado de origem. */
export type LearnedInput = {
  em: string;
  mercados: Record<string, { ajuste: number; ativa: boolean }>;
  agentes: Record<string, { votos: number; peso: number }>;
};

let version = "";
let markets = new Map<string, number>();
let weights: Record<string, number> = {};

export function setLearned(input: LearnedInput | null): void {
  version = input?.em ?? "";
  markets = new Map(Object.entries(input?.mercados ?? {}).flatMap(([key, m]): Array<[string, number]> =>
    m.ativa && Number.isFinite(m.ajuste) && Math.abs(m.ajuste) <= 0.35 ? [[key, m.ajuste]] : []));
  weights = Object.fromEntries(Object.entries(input?.agentes ?? {}).flatMap(([id, a]): Array<[string, number]> =>
    a.votos >= 30 && a.peso >= 0.4 && a.peso <= 1.6 ? [[id, a.peso]] : []));
}
export const learnedVersion = (): string => version;
export const learnedShift = (source: "core" | "study", market: string): number => markets.get(`${source}|${market}`) ?? 0;
/** O peso aprendido com todos os jogos vale mais do que o deste dispositivo. */
export const withLearnedWeights = (local: Record<string, number> | undefined): Record<string, number> => ({ ...local, ...weights });
