/**
 * Correção de probabilidade por mercado das picks de Alta Precisão.
 *
 * Cada par [a, b] corrige o modelo: logit(p corrigida) = a + b * logit(p). Foi ajustado com jogos
 * até junho de 2024 e verificado em jogos posteriores. Ver docs/FORECAST_QUALITY_GATES.md.
 * Um mercado sem entrada não teve amostra suficiente e não pode ser apresentado como Alta Precisão.
 */
type Correction = readonly [intercept: number, slope: number];

/** Mercados calculados diretamente da matriz de golos. */
const CORE_CORRECTIONS: Readonly<Record<string, Correction>> = {
  "1": [0.018, 1.145],
  "12": [-0.124, 1.13],
  "1X": [-0.025, 1.07],
  "2": [0.127, 1.165],
  "BTTS — Não": [-0.028, 0.474],
  "BTTS — Sim": [-0.052, 0.604],
  "Casa +1 (incl. empate)": [0.074, 1.01],
  "Casa over 0,5": [0.194, 0.826],
  "Casa sem sofrer": [-0.216, 0.89],
  "Fora +1 (incl. empate)": [0.107, 0.986],
  "Fora over 0,5": [0.113, 0.792],
  "Over 1,5": [0.337, 0.599],
  "Over 2,5": [-0.083, 0.672],
  "Under 2,5": [0.122, 0.445],
  "Under 3,5": [0.445, 0.607],
  "X2": [-0.036, 1.094],
};

/** Mercados propostos pelo estudo pré-jogo dos agentes. */
const STUDY_CORRECTIONS: Readonly<Record<string, Correction>> = {
  "1": [-0.159, 0.94],
  "1X": [-0.069, 1.108],
  "BTTS — Sim": [-0.222, 0.637],
  "Cantos Over 7,5": [0.01, 0.899],
  "Cantos Over 8,5": [-0.033, 0.955],
  "Cantos Under 10,5": [-0.135, 0.809],
  "Cartões Over 2,5": [0.041, 0.978],
  "Cartões Over 3,5": [0.004, 0.898],
  "Cartões Under 3,5": [-0.246, 0.686],
  "Cartões Under 4,5": [-0.09, 0.773],
  "Cartões Under 5,5": [-0.055, 1.053],
  "Casa +1.0 (AH)": [0.286, 1.116],
  "Casa -1.0 (AH)": [0.209, 1.07],
  "Casa 0.0 (DNB)": [0.002, 1.108],
  "Casa Cantos Over 4,5": [0.047, 1.145],
  "Casa Cartões Over 1,5": [-0.094, 0.841],
  "Casa Remates Enq. Over 3,5": [0.134, 1.22],
  "Casa over 0,5": [0.26, 0.9],
  "Casa over 1,5": [-0.041, 0.921],
  "Fora +1.0 (AH)": [0.212, 1.104],
  "Fora 0.0 (DNB)": [0.077, 1.043],
  "Fora Cantos Over 3,5": [-0.065, 0.934],
  "Fora Cartões Over 1,5": [0.042, 0.887],
  "Fora Remates Enq. Over 2,5": [-0.18, 1.045],
  "Fora over 0,5": [0.103, 1.03],
  "Fora over 1,5": [0.044, 0.998],
  "Over 1,5": [-0.035, 0.922],
  "Over 2,5": [-0.164, 0.874],
  "Remates Enq. Over 6,5": [-0.044, 0.975],
  "Remates Enq. Over 7,5": [-0.036, 0.977],
  "Remates Enq. Under 8,5": [-0.052, 0.825],
  "Remates Enq. Under 9,5": [-0.052, 0.969],
  "Under 2,5": [-0.166, 0.677],
  "X2": [0.005, 1.079],
};

/** Abaixo desta odd justa a pick acerta quase sempre, mas não paga o risco. */
export const MIN_USEFUL_FAIR_ODDS = 1.1;

/** Medido em jogos de jul/2024 a set/2026, 15 ligas, com `npm run backtest:core`. */
export const HIT_RATE_NOTE =
  "Acertar muito não é o mesmo que ganhar dinheiro. Em 17 278 picks deste tipo o acerto foi de 84,5%, " +
  "mas nas 3155 com odds conhecidas (média 1,14) o retorno foi de -4,8%. " +
  "Só têm valor se a tua casa pagar mais do que a odd justa.";

export function calibrateMarketProbability(
  source: "core" | "study",
  market: string,
  probability: number
): number | null {
  const table = source === "core" ? CORE_CORRECTIONS : STUDY_CORRECTIONS;
  const correction = Object.prototype.hasOwnProperty.call(table, market) ? table[market] : undefined;
  if (!correction || !Number.isFinite(probability)) return null;
  const [a, b] = correction;
  const p = Math.min(0.985, Math.max(0.015, probability));
  return 1 / (1 + Math.exp(-(a + b * Math.log(p / (1 - p)))));
}
