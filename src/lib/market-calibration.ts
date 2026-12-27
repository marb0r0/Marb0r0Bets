import { learnedShift } from "./learned.ts";

/**
 * Correção de probabilidade por mercado.
 *
 * Cada par [a, b] corrige o modelo: logit(p corrigida) = a + b * logit(p). Foi ajustado com jogos
 * até junho de 2024 e verificado em jogos posteriores. Ver docs/AGENT_ARCHITECTURE.md.
 * Um mercado sem entrada não teve amostra suficiente e não pode ser apresentado como Alta Precisão.
 *
 * Os mercados de golos têm duas versões: com odds de mais/menos golos o total vem do preço; sem elas vem do modelo das equipas.
 */
type Correction = readonly [intercept: number, slope: number];
type Table = Readonly<Record<string, Correction>>;

/** Mercados calculados diretamente da matriz de golos. */
const CORE: Table = {
  "1": [0.052, 1.052],
  "12": [-0.174, 1.138],
  "AH Casa -1,5": [-0.134, 1.011],
  "AH Fora +1,5": [0.134, 1.011],
  "1X": [-0.044, 1.111],
  "2": [0.076, 1.108],
  "BTTS — Não": [-0.025, 0.854],
  "BTTS — Sim": [0.049, 1],
  "Casa +1 (incl. empate)": [0.028, 1.037],
  "Casa over 0,5": [-0.054, 1.106],
  "Casa sem sofrer": [-0.075, 0.995],
  "Fora +1 (incl. empate)": [-0.019, 1.08],
  "Fora over 0,5": [-0.017, 1.056],
  "Over 1,5": [-0.124, 1.102],
  "Over 2,5": [0.033, 1.086],
  "Under 2,5": [0.009, 1.078],
  "Under 3,5": [-0.115, 1.131],
  "X2": [-0.008, 1.077],
};
/**
 * Sem odds de golos. Refeito em dezembro de 2026: desde que o total é puxado para a média do campeonato, o modelo
 * das equipas já acerta sozinho, e a correção antiga baixava os golos uma segunda vez. Só "ambas marcam" ganha com correção.
 */
const AS_IS: Correction = [0, 1];
const BTTS_YES: Correction = [0.03, 0.8], BTTS_NO: Correction = [-0.03, 0.8];
const CORE_WITHOUT_GOALS_ODDS: Table = {
  "BTTS — Não": BTTS_NO,
  "BTTS — Sim": BTTS_YES,
  "Casa +1 (incl. empate)": [0.055, 1.048],
  "Casa over 0,5": AS_IS,
  "Casa sem sofrer": AS_IS,
  "Fora +1 (incl. empate)": [0.007, 1.093],
  "Fora over 0,5": AS_IS,
  "Over 1,5": AS_IS,
  "Over 2,5": AS_IS,
  "Under 2,5": AS_IS,
  "Under 3,5": AS_IS,
};

/** Mercados propostos pelo estudo pré-jogo dos agentes. */
const STUDY: Table = {
  "1": [0.094, 1.095],
  "1X": [0.073, 1.002],
  "Cantos Over 7,5": [0.083, 0.86],
  "Cantos Over 8,5": [-0.105, 0.912],
  "Cantos Under 10,5": [-0.109, 0.851],
  "Cartões Over 2,5": [0.085, 0.964],
  "Cartões Over 3,5": [0.063, 0.921],
  "Cartões Under 3,5": [-0.254, 0.621],
  "Cartões Under 4,5": [-0.107, 0.832],
  "Cartões Under 5,5": [0.057, 0.988],
  "Casa +1.0 (AH)": [-0.02, 1.032],
  "Casa -1.0 (AH)": [-0.014, 1.067],
  "Casa 0.0 (DNB)": [0.059, 1.014],
  "Casa Cantos Over 4,5": [-0.035, 1.068],
  "Casa Cartões Over 1,5": [-0.107, 0.873],
  "Casa Remates Enq. Over 3,5": [0.198, 1.163],
  "Casa over 0,5": [0.036, 1.031],
  "Casa over 1,5": [0.074, 1.065],
  "Fora +1.0 (AH)": [0.032, 1.021],
  "Fora 0.0 (DNB)": [0.02, 1.069],
  "Fora Cantos Over 3,5": [-0.386, 0.974],
  "Fora Cartões Over 1,5": [0.035, 0.916],
  "Fora Remates Enq. Over 2,5": [-0.344, 1.036],
  "Fora over 0,5": [-0.045, 1.058],
  "Fora over 1,5": [0.043, 1.062],
  "Over 1,5": [0.05, 1.043],
  "Remates Enq. Over 6,5": [0.136, 0.955],
  "Remates Enq. Over 7,5": [-0.032, 0.93],
  "Remates Enq. Under 8,5": [-0.05, 0.892],
  "Remates Enq. Under 9,5": [0.017, 0.773],
  "Under 3,5": [0.017, 1.048],
  "X2": [-0.037, 1.079],
};
const STUDY_WITHOUT_GOALS_ODDS: Table = {
  "BTTS — Sim": BTTS_YES,
  "Casa +1.0 (AH)": [-0.02, 1.063],
  "Casa -1.0 (AH)": [-0.082, 1.082],
  "Casa 0.0 (DNB)": [0.061, 1.021],
  "Casa over 0,5": AS_IS,
  "Casa over 1,5": AS_IS,
  "Fora +1.0 (AH)": [0.095, 1.042],
  "Fora 0.0 (DNB)": [0.006, 1.108],
  "Fora over 0,5": AS_IS,
  "Fora over 1,5": AS_IS,
  "Over 1,5": [0.024, 0.892],
  "Over 2,5": AS_IS,
  "Under 2,5": AS_IS,
};

const lookup = (table: Table, market: string): Correction | undefined =>
  Object.prototype.hasOwnProperty.call(table, market) ? table[market] : undefined;

/** Abaixo desta odd justa a pick acerta quase sempre, mas não paga o risco. */
export const MIN_USEFUL_FAIR_ODDS = 1.1;

/** Medido em jogos de jul/2024 a set/2026, 15 ligas, com `npm run backtest:core`. */
export const HIT_RATE_NOTE =
  "Acertar muito não é o mesmo que ganhar dinheiro. Em 20 986 picks deste tipo o acerto foi de 84,6%, " +
  "mas nas 4331 com odds conhecidas o retorno foi de -3,8%. " +
  "Só têm valor se a tua casa pagar mais do que a odd justa.";

export function calibrateMarketProbability(
  source: "core" | "study",
  market: string,
  probability: number,
  hasGoalsOdds: boolean,
  /** Desvio aprendido com jogos recentes; `null` devolve só a calibração de origem. */
  learned: number | null = learnedShift(source, market)
): number | null {
  const correction =
    (hasGoalsOdds ? undefined : lookup(source === "core" ? CORE_WITHOUT_GOALS_ODDS : STUDY_WITHOUT_GOALS_ODDS, market)) ??
    lookup(source === "core" ? CORE : STUDY, market);
  if (!correction || !Number.isFinite(probability)) return null;
  const [a, b] = correction;
  const p = Math.min(0.985, Math.max(0.015, probability));
  return 1 / (1 + Math.exp(-(a + (learned ?? 0) + b * Math.log(p / (1 - p)))));
}
