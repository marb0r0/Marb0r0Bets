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
   * Picks de valor do motor com 55% de modelo, em jogos posteriores à afinação (jul/2024 a set/2026),
   * 15 ligas, odds Bet365, stake fixa. Com a previsão ancorada no mercado deixou de haver picks de valor:
   * uma odd só tem valor se outra casa pagar mais do que o preço justo.
   */
  sample: 93,
  predictedHitRate: 0.625,
  actualHitRate: 0.559,
  roi: -0.033,
} as const;

const pct = (value: number) => `${(value * 100).toFixed(1).replace(".", ",")}%`;

export const UNVALIDATED_MODEL_NOTE =
  `Sem vantagem comprovada contra as casas: nas últimas ${MODEL_EVIDENCE.sample} apostas de valor testadas previa ` +
  `${pct(MODEL_EVIDENCE.predictedHitRate)} de acerto e teve ${pct(MODEL_EVIDENCE.actualHitRate)}, ` +
  `com ROI de ${pct(MODEL_EVIDENCE.roi)}. Só observação, stake 0. ` +
  "Uma aposta só tem valor se a tua casa pagar mais do que a odd justa.";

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

/**
 * Peso do modelo das equipas na previsão 1X2 quando há odds. Em 8918 jogos posteriores à afinação, o preço do
 * mercado sozinho teve Log Loss 0,9786; com 10% de modelo 0,9791; com 30% 0,9807.
 */
export const MARKET_FORECAST_MODEL_WEIGHT = 0;
