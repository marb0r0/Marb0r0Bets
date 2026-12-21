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

/** Recomendação 1X2 "Apostar" dos agentes no mesmo teste (jul/2024 a set/2026): também perde dinheiro. */
export const AGENT_BET_EVIDENCE = {
  sample: 4012,
  predictedHitRate: 0.342,
  actualHitRate: 0.288,
  roi: -0.118,
} as const;

export const UNVALIDATED_AGENT_NOTE =
  `Aposta 1X2 bloqueada: em ${AGENT_BET_EVIDENCE.sample} recomendações históricas os agentes previam ` +
  `${pct(AGENT_BET_EVIDENCE.predictedHitRate)} de acerto e tiveram ${pct(AGENT_BET_EVIDENCE.actualHitRate)}, ` +
  `com ROI de ${pct(AGENT_BET_EVIDENCE.roi)}.`;

/** Parâmetros de força das equipas com menor Log Loss no período de treino (até jun/2024). */
export const FOOTBALL_STRENGTH_PARAMS = { halfLifeDays: 365, priorWeight: 15 } as const;
