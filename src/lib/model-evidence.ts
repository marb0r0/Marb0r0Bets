/**
 * Evidência fora da amostra do modelo de futebol 1X2.
 *
 * Enquanto `validated` for falso, o motor continua a mostrar candidatos, mas só para
 * observação e com stake 0. Só deve passar a verdadeiro quando `npm run backtest:picks`
 * mostrar um IC95% de ROI acima de zero em picks que não serviram para afinar o modelo.
 */
export const MODEL_EVIDENCE = {
  validated: false,
  measuredAt: "2026-12-21",
  /**
   * Picks do motor atual em jogos posteriores à afinação (jul/2024 a set/2026),
   * 15 ligas, odds Bet365, stake fixa.
   */
  sample: 93,
  predictedHitRate: 0.625,
  actualHitRate: 0.559,
  roi: -0.033,
} as const;

const pct = (value: number) => `${(value * 100).toFixed(1).replace(".", ",")}%`;

export const UNVALIDATED_MODEL_NOTE =
  `Modelo sem vantagem comprovada: no teste mais recente (${MODEL_EVIDENCE.sample} picks) previa ` +
  `${pct(MODEL_EVIDENCE.predictedHitRate)} de acerto e teve ${pct(MODEL_EVIDENCE.actualHitRate)}, ` +
  `com ROI de ${pct(MODEL_EVIDENCE.roi)}. Só observação, stake 0.`;

/** Parâmetros de força das equipas com menor Log Loss no período de treino (até jun/2024). */
export const FOOTBALL_STRENGTH_PARAMS = { halfLifeDays: 365, priorWeight: 15 } as const;
