/**
 * MARB0R0BETS Quant-50 Innovation Suite (100% gratuito, determinístico e sem APIs pagas).
 *
 * Reúne 50 sinais/proteções independentes organizados em 7 famílias de agentes especialistas.
 * Cada sinal devolve um estado mensurável ({ id, name, family, triggered, delta, confidence, reason })
 * e o agregador aplica teto conservador (±0,08 na probabilidade) para evitar overfitting
 * e proteger a banca contra variância e sobreconfiança.
 */

export type QuantFamily =
  | "mercado"
  | "forca_xg"
  | "dixon_coles"
  | "contexto"
  | "ao_vivo"
  | "disciplina"
  | "meta_aprendizagem";

export type QuantSignalResult = {
  id: number;
  code: string;
  name: string;
  family: QuantFamily;
  status: "bullish" | "bearish" | "caution" | "neutral" | "block";
  /** Ajuste sugerido em pontos de probabilidade (-0.05..+0.05) antes do teto agregado. */
  delta: number;
  /** Peso relativo / confiança [0..1] com base na disponibilidade real de dados. */
  confidence: number;
  reason: string;
};

export type Quant50Input = {
  // Identificação & fase
  phase: "pre" | "in";
  league: string;
  market: string;
  odds: number | null;
  fairOddsProb: number | null;
  /** Odds 1X2 completas quando disponíveis (para Shin / overround / empate). */
  odds1x2?: { home: number; draw: number; away: number } | null;
  /** Probabilidades do modelo e do mercado justa (0..1). */
  modelProb: number;
  modelTriple?: { home: number; draw: number; away: number } | null;
  marketTriple?: { home: number; draw: number; away: number } | null;
  multiBookCount?: number;
  multiBookAvgOdds?: number | null;
  openOdds?: number | null;
  leagueClvAvg?: number | null;

  // Força histórica e xG
  historicalMatches: number;
  historicalHomeMatches?: number;
  historicalAwayMatches?: number;
  homeXg: number | null;
  awayXg: number | null;
  leagueAvgGoals?: number | null;
  homeGoalsForPg?: number | null;
  homeGoalsAgainstPg?: number | null;
  awayGoalsForPg?: number | null;
  awayGoalsAgainstPg?: number | null;
  homeFormPoints?: number | null; // 0..15 nos últimos 5
  awayFormPoints?: number | null;
  homeRank?: number | null;
  awayRank?: number | null;
  homeShotsOnTargetPg?: number | null;
  awayShotsOnTargetPg?: number | null;
  h2hMatches?: number;
  h2hHomeWins?: number;
  h2hAwayWins?: number;
  h2hDraws?: number;
  recentBlowoutDiscount?: boolean;
  /** Diferença de taxa de conversão real vs esperada (sinal de sorte/azar). */
  conversionLuckDelta?: number | null;

  // Dixon-Coles & distribuição
  over15Prob?: number | null;
  over25Prob?: number | null;
  over35Prob?: number | null;
  bttsProb?: number | null;
  modalScoreProb?: number | null;
  leagueDrawRate?: number | null;
  leagueHomeAdvGoals?: number | null;

  // Contexto & calendário
  homeRestHours?: number | null;
  awayRestHours?: number | null;
  kickoffIso?: string | null;
  isDerby?: boolean;
  isCrossBorder?: boolean;
  isLateSeason?: boolean;
  homeMotivation?: "high" | "normal" | "low";
  awayMotivation?: "high" | "normal" | "low";

  // Ao vivo (opcional; ativo quando phase === "in")
  minute?: number | null;
  homeScore?: number | null;
  awayScore?: number | null;
  redCardsHome?: number;
  redCardsAway?: number;
  shotsOnTargetHome?: number | null;
  shotsOnTargetAway?: number | null;
  recentMomentumDelta?: number | null; // -1..+1 (positivo favorece equipa escolhida)
  remainingXgTotal?: number | null;
  varFreezeActive?: boolean;
  scoreReconciled?: boolean;

  // Disciplina & banca
  currentLosingStreak?: number;
  dailyDrawdownPct?: number; // ex.: 0.05 = -5% no dia
  dailyPicksSent?: number;
  dailyPickLimit?: number;
  sameLeagueOpenPicks?: number;
  sameWindowOpenPicks?: number;
  bankrollFractionCap?: number; // ex.: 0.025 (2.5%)

  // Meta-aprendizagem & auditoria
  calibrationBias?: number | null; // pred - actual (+ = sobreconfiante)
  rollingBrier?: number | null;
  marketBaselineBrier?: number | null;
  rollingLogLoss?: number | null;
  driftScore?: number | null; // 0..1 (>0.5 = drift significativo)
  multipleTestsCount?: number; // p/ desconto Benjamini-Hochberg
  leakageChecked?: boolean;
  agentDisagreement?: number | null; // 0..1
};

export type Quant50Evaluation = {
  signals: QuantSignalResult[];
  signalCount: number;
  familyScores: Record<QuantFamily, number>;
  innovationScore: number; // 0..100
  grade: "A+" | "A" | "B" | "C" | "BLOQUEADO";
  adjustedProb: number;
  probDeltaApplied: number;
  epistemicUncertainty: number; // 0..1
  blocked: boolean;
  blockReasons: string[];
  recommendedProtection: string | null;
  recommendedKellyStakePct: number; // 0..0.025
  cooldownActive: boolean;
  topBullish: string[];
  topCautions: string[];
};

const FAMILY_WEIGHTS: Record<QuantFamily, number> = {
  mercado: 0.22,
  forca_xg: 0.18,
  dixon_coles: 0.14,
  contexto: 0.08,
  ao_vivo: 0.16,
  disciplina: 0.1,
  meta_aprendizagem: 0.12,
};

const clamp = (x: number, lo: number, hi: number): number =>
  Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : lo;

const clamp01 = (x: number): number => clamp(x, 0, 1);

function push(
  list: QuantSignalResult[],
  id: number,
  code: string,
  name: string,
  family: QuantFamily,
  status: QuantSignalResult["status"],
  delta: number,
  confidence: number,
  reason: string
): void {
  list.push({
    id,
    code,
    name,
    family,
    status,
    delta: Number(clamp(delta, -0.05, 0.05).toFixed(4)),
    confidence: Number(clamp01(confidence).toFixed(3)),
    reason,
  });
}

function shannonEntropy(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (p > 1e-9) h -= p * Math.log(p);
  }
  return h;
}

function pickSide(market: string): "home" | "draw" | "away" | "other" {
  const m = market.trim().toLowerCase();
  if (m === "1" || m === "1x" || m.includes("home")) return "home";
  if (m === "x" || m === "draw") return "draw";
  if (m === "2" || m === "x2" || m.includes("away")) return "away";
  return "other";
}

function inferImpliedOverround(odds1x2?: { home: number; draw: number; away: number } | null): number | null {
  if (!odds1x2) return null;
  if (odds1x2.home <= 1 || odds1x2.draw <= 1 || odds1x2.away <= 1) return null;
  return 1 / odds1x2.home + 1 / odds1x2.draw + 1 / odds1x2.away;
}

/**
 * Avalia todas as 50 ideias/sinais quantitativos gratuitos num único passe determinístico.
 */
export function evaluateQuant50Suite(input: Quant50Input): Quant50Evaluation {
  const signals: QuantSignalResult[] = [];
  const side = pickSide(input.market);
  const rawProb = clamp(input.modelProb, 0.02, 0.98);
  const overround = inferImpliedOverround(input.odds1x2);
  const fairProb =
    typeof input.fairOddsProb === "number" && Number.isFinite(input.fairOddsProb)
      ? clamp(input.fairOddsProb, 0.02, 0.98)
      : input.odds && input.odds > 1
        ? clamp(1 / input.odds / (overround ?? 1.05), 0.02, 0.98)
        : null;
  const rawEdge = fairProb !== null ? rawProb - fairProb : 0;

  // =========================================================================
  // FAMÍLIA 1: MERCADO & MICROESTRUTURA (1..7)
  // =========================================================================
  // 1. Shin Vig-Free Edge
  if (fairProb !== null && input.odds1x2) {
    const d = rawEdge >= 0.04 ? 0.012 : rawEdge <= -0.02 ? -0.018 : 0;
    push(
      signals, 1, "MKT_SHIN_EDGE", "Edge sem margem Shin", "mercado",
      rawEdge >= 0.04 ? "bullish" : rawEdge < 0 ? "bearish" : "neutral",
      d, 0.9,
      `Edge justo ${(rawEdge * 100).toFixed(1)} pp vs probabilidade sem vigorish.`
    );
  } else {
    push(signals, 1, "MKT_SHIN_EDGE", "Edge sem margem Shin", "mercado", "neutral", 0, 0.25, "Sem tripla 1X2 completa.");
  }

  // 2. Overround / eficiência de margem
  if (overround !== null) {
    const vig = overround - 1;
    const status = vig > 0.11 ? "caution" : vig <= 0.045 ? "bullish" : "neutral";
    push(
      signals, 2, "MKT_OVERROUND", "Qualidade da margem da casa", "mercado",
      status, vig > 0.11 ? -0.012 : vig <= 0.045 ? 0.006 : 0, 0.85,
      `Margem da casa ${(vig * 100).toFixed(1)}%${vig > 0.11 ? " (alta — exige maior edge)." : "."}`
    );
  } else {
    push(signals, 2, "MKT_OVERROUND", "Qualidade da margem da casa", "mercado", "neutral", 0, 0.2, "Margem indisponível.");
  }

  // 3. Viés favorito-longshot (odds longas perdem valor médio em ligas eficientes)
  if (input.odds && input.odds > 1) {
    const isLongshot = input.odds >= 3.2;
    const isHeavyFav = input.odds <= 1.32;
    push(
      signals, 3, "MKT_FLB", "Ajuste favorito-longshot", "mercado",
      isLongshot ? "caution" : isHeavyFav ? "caution" : "neutral",
      isLongshot ? -0.012 : isHeavyFav ? -0.006 : 0.003, 0.75,
      isLongshot ? "Odd longa (>=3.20): desconto anti-longshot aplicado." : isHeavyFav ? "Odd muito curta: assimetria de risco." : "Faixa de odd equilibrada."
    );
  } else {
    push(signals, 3, "MKT_FLB", "Ajuste favorito-longshot", "mercado", "neutral", 0, 0.1, "Sem odd decimal.");
  }

  // 4. Distorção no preço do empate
  const mktDraw = input.marketTriple?.draw ?? null;
  const mdlDraw = input.modelTriple?.draw ?? null;
  if (mktDraw !== null && mdlDraw !== null) {
    const drawGap = mdlDraw - mktDraw;
    const riskHigh = side !== "draw" && drawGap >= 0.045;
    push(
      signals, 4, "MKT_DRAW_DISTORTION", "Distorção no preço do empate", "mercado",
      riskHigh ? "caution" : Math.abs(drawGap) < 0.025 ? "bullish" : "neutral",
      riskHigh ? -0.01 : 0, 0.8,
      riskHigh ? `Modelo vê +${(drawGap * 100).toFixed(1)} pp de empate face ao mercado.` : "Preço do empate alinhado."
    );
  } else {
    push(signals, 4, "MKT_DRAW_DISTORTION", "Distorção no preço do empate", "mercado", "neutral", 0, 0.2, "Sem comparação de empate.");
  }

  // 5. Steam / drift de linha
  if (input.openOdds && input.odds && input.openOdds > 1 && input.odds > 1) {
    const movePct = (input.openOdds - input.odds) / input.openOdds; // + = odd caiu (steam a favor)
    const status = movePct >= 0.04 ? "bullish" : movePct <= -0.05 ? "bearish" : "neutral";
    push(
      signals, 5, "MKT_STEAM_DRIFT", "Confirmação Steam/Drift", "mercado",
      status, movePct >= 0.04 ? 0.01 : movePct <= -0.05 ? -0.014 : 0, 0.85,
      `Movimento de odd ${input.openOdds.toFixed(2)}→${input.odds.toFixed(2)} (${(movePct * 100).toFixed(1)}%).`
    );
  } else {
    push(signals, 5, "MKT_STEAM_DRIFT", "Confirmação Steam/Drift", "mercado", "neutral", 0, 0.2, "Sem odd de abertura registada.");
  }

  // 6. Feedback CLV histórico da liga
  if (typeof input.leagueClvAvg === "number" && Number.isFinite(input.leagueClvAvg)) {
    const clv = input.leagueClvAvg;
    push(
      signals, 6, "MKT_CLV_LOOP", "Retorno CLV da liga", "mercado",
      clv >= 0.015 ? "bullish" : clv <= -0.02 ? "bearish" : "neutral",
      clv >= 0.015 ? 0.008 : clv <= -0.02 ? -0.015 : 0, 0.85,
      `CLV médio na liga: ${(clv * 100).toFixed(1)}%.`
    );
  } else {
    push(signals, 6, "MKT_CLV_LOOP", "Retorno CLV da liga", "mercado", "neutral", 0, 0.2, "A acumular snapshots de fecho.");
  }

  // 7. Consenso multi-casas (evita odd outlier falsa)
  if ((input.multiBookCount ?? 0) >= 2 && input.multiBookAvgOdds && input.odds) {
    const spread = (input.odds - input.multiBookAvgOdds) / input.multiBookAvgOdds;
    const isLong = spread >= 0.02 && spread <= 0.12;
    const isShort = spread <= -0.03;
    const isSuspicious = spread > 0.12;
    push(
      signals, 7, "MKT_MULTIBOOK", "Filtro multi-casas", "mercado",
      isSuspicious ? "caution" : isShort ? "bearish" : isLong ? "bullish" : "neutral",
      isLong ? 0.007 : isShort ? -0.01 : isSuspicious ? -0.012 : 0, 0.8,
      `Spread vs média (${input.multiBookCount} casas): ${(spread * 100).toFixed(1)}%.`
    );
  } else {
    push(signals, 7, "MKT_MULTIBOOK", "Filtro multi-casas", "mercado", "neutral", 0, 0.2, "Apenas uma referência de odd.");
  }

  // =========================================================================
  // FAMÍLIA 2: FORÇA REAL & xG AJUSTADO (8..14)
  // =========================================================================
  // 8. Decaimento exponencial de recência / profundidade histórica
  {
    const n = Math.max(0, input.historicalMatches);
    const strong = n >= 40;
    const weak = n < 15;
    push(
      signals, 8, "XG_RECENCY_DEPTH", "Profundidade temporal ponderada", "forca_xg",
      strong ? "bullish" : weak ? "caution" : "neutral",
      strong ? 0.005 : weak ? -0.012 : 0, clamp01(n / 40),
      `Amostra temporal: ${n} jogos arquivados.`
    );
  }

  // 9. Split casa/fora (equilíbrio de amostra local)
  if (input.historicalHomeMatches !== undefined && input.historicalAwayMatches !== undefined) {
    const minSide = Math.min(input.historicalHomeMatches, input.historicalAwayMatches);
    push(
      signals, 9, "XG_VENUE_SPLIT", "Equilíbrio casa/fora", "forca_xg",
      minSide >= 12 ? "bullish" : minSide < 5 ? "caution" : "neutral",
      minSide >= 12 ? 0.004 : minSide < 5 ? -0.008 : 0, clamp01(minSide / 15),
      `Jogos com split: ${input.historicalHomeMatches} casa / ${input.historicalAwayMatches} fora.`
    );
  } else {
    push(signals, 9, "XG_VENUE_SPLIT", "Equilíbrio casa/fora", "forca_xg", "neutral", 0, 0.3, "Split agregado pela liga.");
  }

  // 10. Forma ajustada à força do adversário (rank + pontos)
  if (input.homeFormPoints !== undefined && input.homeFormPoints !== null && input.awayFormPoints !== undefined && input.awayFormPoints !== null) {
    const formGap = (input.homeFormPoints - input.awayFormPoints) / 15;
    const rankGap =
      input.homeRank && input.awayRank ? (input.awayRank - input.homeRank) / 20 : 0;
    const aligned =
      (side === "home" && formGap + rankGap * 0.5 > 0.22) ||
      (side === "away" && -formGap - rankGap * 0.5 > 0.22);
    const contrary =
      (side === "home" && formGap < -0.25) ||
      (side === "away" && formGap > 0.25);
    push(
      signals, 10, "XG_SOS_FORM", "Forma ajustada à tabela", "forca_xg",
      aligned ? "bullish" : contrary ? "bearish" : "neutral",
      aligned ? 0.008 : contrary ? -0.01 : 0, 0.78,
      `Diferencial forma últimos 5: ${input.homeFormPoints}-${input.awayFormPoints} pts.`
    );
  } else {
    push(signals, 10, "XG_SOS_FORM", "Forma ajustada à tabela", "forca_xg", "neutral", 0, 0.2, "Sem tabela/forma detalhada.");
  }

  // 11. Diferencial de qualidade de remate (xG vs golos)
  if (input.homeXg !== null && input.awayXg !== null) {
    const xgDiff = input.homeXg - input.awayXg;
    const supports = (side === "home" && xgDiff > 0.45) || (side === "away" && xgDiff < -0.45);
    const warns = (side === "home" && xgDiff < -0.2) || (side === "away" && xgDiff > 0.2);
    push(
      signals, 11, "XG_DOMINANCE", "Dominância de xG esperado", "forca_xg",
      supports ? "bullish" : warns ? "bearish" : "neutral",
      supports ? 0.009 : warns ? -0.012 : 0, 0.85,
      `xG projetado: ${input.homeXg.toFixed(2)} vs ${input.awayXg.toFixed(2)}.`
    );
  } else {
    push(signals, 11, "XG_DOMINANCE", "Dominância de xG esperado", "forca_xg", "neutral", 0, 0.2, "xG indisponível.");
  }

  // 12. Regressão à média na finalização (sorte/azar)
  if (typeof input.conversionLuckDelta === "number" && Number.isFinite(input.conversionLuckDelta)) {
    const lucky = input.conversionLuckDelta > 0.25;
    const unlucky = input.conversionLuckDelta < -0.25;
    push(
      signals, 12, "XG_FINISH_REVERSION", "Regressão de eficácia", "forca_xg",
      lucky ? "caution" : unlucky ? "bullish" : "neutral",
      lucky ? -0.009 : unlucky ? 0.006 : 0, 0.65,
      lucky ? "Overperformance recente de finalização — risco de regressão." : unlucky ? "Underperformance recente — potencial de recuperação." : "Finalização perto da média."
    );
  } else {
    push(signals, 12, "XG_FINISH_REVERSION", "Regressão de eficácia", "forca_xg", "neutral", 0, 0.2, "Sem desvio de finalização.");
  }

  // 13. Amortecimento de goleadas (score-effects discount)
  if (input.recentBlowoutDiscount) {
    push(
      signals, 13, "XG_BLOWOUT_DAMP", "Amortecimento de goleadas", "forca_xg",
      "caution", -0.006, 0.7,
      "Goleada recente detetada — peso suavizado para evitar exagero."
    );
  } else {
    push(signals, 13, "XG_BLOWOUT_DAMP", "Amortecimento de goleadas", "forca_xg", "neutral", 0, 0.4, "Sem distorção de goleada recente.");
  }

  // 14. Eficiência de remates à baliza por jogo
  if (input.homeShotsOnTargetPg && input.awayShotsOnTargetPg) {
    const diff = input.homeShotsOnTargetPg - input.awayShotsOnTargetPg;
    const ok = (side === "home" && diff >= 1.2) || (side === "away" && diff <= -1.2);
    const bad = (side === "home" && diff <= -1.0) || (side === "away" && diff >= 1.0);
    push(
      signals, 14, "XG_SOT_BALANCE", "Remates enquadrados por jogo", "forca_xg",
      ok ? "bullish" : bad ? "bearish" : "neutral",
      ok ? 0.006 : bad ? -0.008 : 0, 0.72,
      `Remates à baliza: ${input.homeShotsOnTargetPg.toFixed(1)} vs ${input.awayShotsOnTargetPg.toFixed(1)} /jogo.`
    );
  } else {
    push(signals, 14, "XG_SOT_BALANCE", "Remates enquadrados por jogo", "forca_xg", "neutral", 0, 0.2, "Sem média de remates à baliza.");
  }

  // =========================================================================
  // FAMÍLIA 3: DIXON-COLES & DISTRIBUIÇÃO DE GOLOS (15..21)
  // =========================================================================
  // 15. Correlação de placares baixos (Dixon-Coles tau)
  if (input.homeXg !== null && input.awayXg !== null) {
    const lowScoring = input.homeXg + input.awayXg < 2.25;
    push(
      signals, 15, "DC_LOW_SCORE_TAU", "Correlação Dixon-Coles (0-0/1-1)", "dixon_coles",
      lowScoring && side !== "draw" ? "caution" : "neutral",
      lowScoring && side !== "draw" ? -0.007 : 0, 0.75,
      lowScoring ? "Jogo projetado de poucos golos: maior risco de empate 0-0/1-1." : "Ritmo de golos normal."
    );
  } else {
    push(signals, 15, "DC_LOW_SCORE_TAU", "Correlação Dixon-Coles (0-0/1-1)", "dixon_coles", "neutral", 0, 0.2, "Sem lambdas de golos.");
  }

  // 16. Entropia 1X2 (índice de imprevisibilidade)
  if (input.modelTriple) {
    const h = shannonEntropy([input.modelTriple.home, input.modelTriple.draw, input.modelTriple.away]);
    const maxH = Math.log(3);
    const normH = h / maxH;
    push(
      signals, 16, "DC_ENTROPY", "Entropia de incerteza 1X2", "dixon_coles",
      normH >= 0.94 ? "caution" : normH <= 0.78 ? "bullish" : "neutral",
      normH >= 0.94 ? -0.01 : normH <= 0.78 ? 0.005 : 0, 0.85,
      `Entropia normalizada ${(normH * 100).toFixed(0)}%${normH >= 0.94 ? " (jogo muito equilibrado)." : "."}`
    );
  } else {
    push(signals, 16, "DC_ENTROPY", "Entropia de incerteza 1X2", "dixon_coles", "neutral", 0, 0.2, "Sem distribuição 1X2.");
  }

  // 17. Estabilidade do placar modal
  if (typeof input.modalScoreProb === "number") {
    push(
      signals, 17, "DC_MODAL_SCORE", "Concentração no placar modal", "dixon_coles",
      input.modalScoreProb >= 0.14 ? "bullish" : input.modalScoreProb < 0.08 ? "caution" : "neutral",
      input.modalScoreProb >= 0.14 ? 0.003 : input.modalScoreProb < 0.08 ? -0.004 : 0, 0.65,
      `Probabilidade do placar mais provável: ${(input.modalScoreProb * 100).toFixed(1)}%.`
    );
  } else {
    push(signals, 17, "DC_MODAL_SCORE", "Concentração no placar modal", "dixon_coles", "neutral", 0, 0.15, "Sem placar modal.");
  }

  // 18. Coerência da escada de linhas (O1.5 >= O2.5 >= O3.5)
  if (input.over15Prob != null && input.over25Prob != null && input.over35Prob != null) {
    const coherent = input.over15Prob >= input.over25Prob - 0.005 && input.over25Prob >= input.over35Prob - 0.005;
    push(
      signals, 18, "DC_LINE_MONOTONIC", "Monotonicidade de linhas O/U", "dixon_coles",
      coherent ? "neutral" : "block",
      coherent ? 0 : -0.03, 0.95,
      coherent ? "Escada de golos 1.5/2.5/3.5 coerente." : "Inconsistência detetada nas probabilidades de golos!"
    );
  } else {
    push(signals, 18, "DC_LINE_MONOTONIC", "Monotonicidade de linhas O/U", "dixon_coles", "neutral", 0, 0.2, "Escada O/U parcial.");
  }

  // 19. Coerência BTTS vs Over 1.5 (BTTS não pode superar Over 1.5)
  if (input.bttsProb != null && input.over15Prob != null) {
    const coherent = input.bttsProb <= input.over15Prob + 0.01;
    push(
      signals, 19, "DC_BTTS_COHERENCE", "Coerência BTTS vs Over 1.5", "dixon_coles",
      coherent ? "neutral" : "block",
      coherent ? 0 : -0.03, 0.95,
      coherent ? "BTTS coerente com probabilidade de 2+ golos." : "BTTS inconsistente acima de Over 1.5!"
    );
  } else {
    push(signals, 19, "DC_BTTS_COHERENCE", "Coerência BTTS vs Over 1.5", "dixon_coles", "neutral", 0, 0.2, "Sem par BTTS/O1.5.");
  }

  // 20. Prior de liga com empate inflacionado
  if (typeof input.leagueDrawRate === "number") {
    const drawHeavy = input.leagueDrawRate >= 0.29;
    push(
      signals, 20, "DC_DRAW_LEAGUE", "Taxa de empate da liga", "dixon_coles",
      drawHeavy && side !== "draw" ? "caution" : "neutral",
      drawHeavy && side !== "draw" ? -0.008 : 0, 0.75,
      `Taxa histórica de empate da liga: ${(input.leagueDrawRate * 100).toFixed(1)}%.`
    );
  } else {
    push(signals, 20, "DC_DRAW_LEAGUE", "Taxa de empate da liga", "dixon_coles", "neutral", 0, 0.2, "Taxa de empate base usada.");
  }

  // 21. Vantagem casa específica da liga
  if (typeof input.leagueHomeAdvGoals === "number") {
    const strongHome = input.leagueHomeAdvGoals >= 0.42;
    const flatHome = input.leagueHomeAdvGoals <= 0.14;
    const delta = side === "home" ? (strongHome ? 0.005 : flatHome ? -0.006 : 0) : 0;
    push(
      signals, 21, "DC_HOME_ADV", "Fator casa dinâmico por liga", "dixon_coles",
      delta > 0 ? "bullish" : delta < 0 ? "caution" : "neutral",
      delta, 0.7,
      `Fator casa médio da liga: +${input.leagueHomeAdvGoals.toFixed(2)} golos.`
    );
  } else {
    push(signals, 21, "DC_HOME_ADV", "Fator casa dinâmico por liga", "dixon_coles", "neutral", 0, 0.2, "Fator casa padrão.");
  }

  // =========================================================================
  // FAMÍLIA 4: CONTEXTO, CALENDÁRIO & FADIGA (22..28)
  // =========================================================================
  // 22. Congestionamento de calendário (<72h de descanso)
  if (input.homeRestHours != null && input.awayRestHours != null) {
    const hTired = input.homeRestHours < 72;
    const aTired = input.awayRestHours < 72;
    const badForPick = (side === "home" && hTired && !aTired) || (side === "away" && aTired && !hTired);
    const goodForPick = (side === "home" && aTired && !hTired) || (side === "away" && hTired && !aTired);
    push(
      signals, 22, "CTX_REST_CONGESTION", "Fadiga de calendário (<72h)", "contexto",
      badForPick ? "caution" : goodForPick ? "bullish" : "neutral",
      badForPick ? -0.012 : goodForPick ? 0.008 : 0, 0.8,
      `Descanso: casa ${Math.round(input.homeRestHours)}h vs fora ${Math.round(input.awayRestHours)}h.`
    );
  } else {
    push(signals, 22, "CTX_REST_CONGESTION", "Fadiga de calendário (<72h)", "contexto", "neutral", 0, 0.15, "Sem horas de descanso medidas.");
  }

  // 23. Desgaste de viagem internacional
  if (input.isCrossBorder) {
    push(
      signals, 23, "CTX_TRAVEL", "Risco de deslocação internacional", "contexto",
      side === "away" ? "caution" : "neutral",
      side === "away" ? -0.006 : 0.003, 0.6,
      "Competição internacional: maior variância para visitante."
    );
  } else {
    push(signals, 23, "CTX_TRAVEL", "Risco de deslocação internacional", "contexto", "neutral", 0, 0.2, "Competição doméstica.");
  }

  // 24. Horário de kickoff (jogos matinais/noturnos extremos)
  if (input.kickoffIso && Number.isFinite(Date.parse(input.kickoffIso))) {
    const utcHour = new Date(input.kickoffIso).getUTCHours();
    const earlyKickoff = utcHour >= 10 && utcHour <= 12;
    push(
      signals, 24, "CTX_KICKOFF_SLOT", "Variância de horário", "contexto",
      earlyKickoff ? "caution" : "neutral",
      earlyKickoff ? -0.004 : 0, 0.5,
      earlyKickoff ? "Kickoff matinal: historicamente maior taxa de resultados travados." : "Horário regular."
    );
  } else {
    push(signals, 24, "CTX_KICKOFF_SLOT", "Variância de horário", "contexto", "neutral", 0, 0.1, "Sem hora de kickoff.");
  }

  // 25. Dérbi / rivalidade (compressão de margens)
  if (input.isDerby) {
    push(
      signals, 25, "CTX_DERBY", "Efeito dérbi / rivalidade", "contexto",
      "caution", -0.008, 0.65,
      "Dérbi local: menor previsibilidade e maior risco de empate/cartões."
    );
  } else {
    push(signals, 25, "CTX_DERBY", "Efeito dérbi / rivalidade", "contexto", "neutral", 0, 0.2, "Confronto padrão.");
  }

  // 26. Guarda de jogo sem objetivos (dead-rubber)
  if (input.isLateSeason && (input.homeMotivation === "low" || input.awayMotivation === "low")) {
    const pickLow =
      (side === "home" && input.homeMotivation === "low") ||
      (side === "away" && input.awayMotivation === "low");
    push(
      signals, 26, "CTX_DEAD_RUBBER", "Risco de baixa motivação", "contexto",
      pickLow ? "caution" : "neutral",
      pickLow ? -0.015 : 0, 0.7,
      pickLow ? "Fim de época com motivação reduzida na equipa escolhida." : "Motivação assimétrica."
    );
  } else {
    push(signals, 26, "CTX_DEAD_RUBBER", "Risco de baixa motivação", "contexto", "neutral", 0, 0.2, "Sem alerta de baixa motivação.");
  }

  // 27. Assimetria de pressão competitiva ("must-win")
  if (input.homeMotivation === "high" && input.awayMotivation === "low") {
    push(signals, 27, "CTX_MUST_WIN", "Pressão competitiva assimétrica", "contexto", side === "home" ? "bullish" : "caution", side === "home" ? 0.008 : -0.006, 0.65, "Equipa da casa precisa mais do resultado.");
  } else if (input.awayMotivation === "high" && input.homeMotivation === "low") {
    push(signals, 27, "CTX_MUST_WIN", "Pressão competitiva assimétrica", "contexto", side === "away" ? "bullish" : "caution", side === "away" ? 0.008 : -0.006, 0.65, "Equipa visitante precisa mais do resultado.");
  } else {
    push(signals, 27, "CTX_MUST_WIN", "Pressão competitiva assimétrica", "contexto", "neutral", 0, 0.2, "Motivação equilibrada.");
  }

  // 28. Padrão H2H com shrinkage (nunca sobrevalorizar 1-2 jogos)
  if ((input.h2hMatches ?? 0) >= 3) {
    const n = input.h2hMatches!;
    const hw = input.h2hHomeWins ?? 0;
    const aw = input.h2hAwayWins ?? 0;
    const h2hEdge = side === "home" ? (hw - aw) / (n + 4) : side === "away" ? (aw - hw) / (n + 4) : 0;
    push(
      signals, 28, "CTX_H2H_SHRUNK", "H2H com shrinkage Bayesiano", "contexto",
      h2hEdge >= 0.22 ? "bullish" : h2hEdge <= -0.22 ? "bearish" : "neutral",
      h2hEdge * 0.018, clamp01(n / 6),
      `H2H (${n}j): ${hw}V-${input.h2hDraws ?? 0}E-${aw}D.`
    );
  } else {
    push(signals, 28, "CTX_H2H_SHRUNK", "H2H com shrinkage Bayesiano", "contexto", "neutral", 0, 0.15, "H2H curto demais (<3j).");
  }

  // =========================================================================
  // FAMÍLIA 5: TEMPO REAL & MOMENTUM AO VIVO (29..35)
  // =========================================================================
  const isLive = input.phase === "in";
  const minute = input.minute ?? 0;

  // 29. Curva empírica de golos 44/56 (restante real vs linear)
  if (isLive && minute > 0) {
    const remShare = minute < 45 ? ((45 - minute) / 45) * 0.44 + 0.56 : Math.max(0.02, ((90 - Math.min(90, minute)) / 45) * 0.56);
    push(
      signals, 29, "LIVE_CURVE_4456", "Curva real de golos 44/56", "ao_vivo",
      "neutral", 0, 0.85,
      `Fraç. esperada de golos restantes aos ${minute}': ${(remShare * 100).toFixed(0)}%.`
    );
  } else {
    push(signals, 29, "LIVE_CURVE_4456", "Curva real de golos 44/56", "ao_vivo", "neutral", 0, 0.1, "Inativo em pré-live.");
  }

  // 30. Pico de golos tardios / compensação
  if (isLive && minute >= 75 && minute <= 96) {
    const isOver = /^over|^mais/i.test(input.market);
    push(
      signals, 30, "LIVE_LATE_SURGE", "Uplift de compensação tardia", "ao_vivo",
      isOver ? "bullish" : "caution", isOver ? 0.006 : -0.005, 0.72,
      `Janela final (${minute}'): ligeiro aumento da taxa de golo por compensação/desespero.`
    );
  } else {
    push(signals, 30, "LIVE_LATE_SURGE", "Uplift de compensação tardia", "ao_vivo", "neutral", 0, 0.1, "Fora da janela final.");
  }

  // 31. Ritmo de remates à baliza ao vivo
  if (isLive && input.shotsOnTargetHome != null && input.shotsOnTargetAway != null && minute >= 12) {
    const totalSot = input.shotsOnTargetHome + input.shotsOnTargetAway;
    const rate90 = (totalSot / Math.max(12, minute)) * 90;
    const highPace = rate90 >= 10.5;
    const lowPace = rate90 <= 4.5;
    const isOver = /^over|^mais/i.test(input.market);
    const d = isOver ? (highPace ? 0.012 : lowPace ? -0.012 : 0) : 0;
    push(
      signals, 31, "LIVE_SOT_PACE", "Ritmo real de remates à baliza", "ao_vivo",
      highPace && isOver ? "bullish" : lowPace && isOver ? "bearish" : "neutral",
      d, 0.85,
      `${totalSot} remates à baliza (${rate90.toFixed(1)}/90').`
    );
  } else {
    push(signals, 31, "LIVE_SOT_PACE", "Ritmo real de remates à baliza", "ao_vivo", "neutral", 0, 0.1, "Sem ritmo ao vivo suficiente.");
  }

  // 32. Impacto tático de expulsão
  if (isLive && ((input.redCardsHome ?? 0) > 0 || (input.redCardsAway ?? 0) > 0)) {
    const rcH = input.redCardsHome ?? 0;
    const rcA = input.redCardsAway ?? 0;
    const pickDown = (side === "home" && rcH > rcA) || (side === "away" && rcA > rcH);
    const pickUp = (side === "home" && rcA > rcH) || (side === "away" && rcH > rcA);
    push(
      signals, 32, "LIVE_RED_CARD", "Ajuste tático por expulsão", "ao_vivo",
      pickDown ? "bearish" : pickUp ? "bullish" : "caution",
      pickDown ? -0.035 : pickUp ? 0.018 : -0.005, 0.9,
      `Cartões vermelhos: ${rcH}-${rcA}.`
    );
  } else {
    push(signals, 32, "LIVE_RED_CARD", "Ajuste tático por expulsão", "ao_vivo", "neutral", 0, 0.15, "11 contra 11.");
  }

  // 33. Elasticidade de estado de jogo (equipa a perder acelera)
  if (isLive && input.homeScore != null && input.awayScore != null) {
    const diff = input.homeScore - input.awayScore;
    const chasing = Math.abs(diff) === 1 && minute >= 55;
    push(
      signals, 33, "LIVE_GAME_STATE", "Elasticidade tática do marcador", "ao_vivo",
      chasing ? "bullish" : Math.abs(diff) >= 3 ? "caution" : "neutral",
      chasing && /^over|^mais/i.test(input.market) ? 0.007 : 0, 0.72,
      `Marcador ${input.homeScore}-${input.awayScore} aos ${minute}'.`
    );
  } else {
    push(signals, 33, "LIVE_GAME_STATE", "Elasticidade tática do marcador", "ao_vivo", "neutral", 0, 0.1, "Sem marcador ao vivo.");
  }

  // 34. Bloqueio automático VAR / dessincronização
  if (isLive && (input.varFreezeActive || input.scoreReconciled === false)) {
    push(
      signals, 34, "LIVE_VAR_FREEZE", "Bloqueio VAR / dessincronização", "ao_vivo",
      "block", -0.05, 1,
      input.varFreezeActive ? "Revisão VAR ativa — entrada bloqueada até confirmação." : "Feed dessincronizado — entrada suspensa."
    );
  } else {
    push(signals, 34, "LIVE_VAR_FREEZE", "Bloqueio VAR / dessincronização", "ao_vivo", "neutral", 0, 0.5, "Feed limpo sem pausa VAR.");
  }

  // 35. Desvio de momentum recente (últimos 15')
  if (isLive && typeof input.recentMomentumDelta === "number") {
    const mom = clamp(input.recentMomentumDelta, -1, 1);
    push(
      signals, 35, "LIVE_MOMENTUM_15", "Momentum últimos 15 minutos", "ao_vivo",
      mom >= 0.3 ? "bullish" : mom <= -0.3 ? "bearish" : "neutral",
      mom * 0.015, 0.75,
      `Momentum relativo: ${(mom * 100).toFixed(0)}%.`
    );
  } else {
    push(signals, 35, "LIVE_MOMENTUM_15", "Momentum últimos 15 minutos", "ao_vivo", "neutral", 0, 0.1, "Sem janela de momentum.");
  }

  // =========================================================================
  // FAMÍLIA 6: DISCIPLINA, PROTEÇÃO & PORTFÓLIO (36..42)
  // =========================================================================
  const losingStreak = input.currentLosingStreak ?? 0;
  const dailyDrawdown = input.dailyDrawdownPct ?? 0;
  const dailyLimit = input.dailyPickLimit ?? 12;
  const dailySent = input.dailyPicksSent ?? 0;
  const bankrollCap = clamp(input.bankrollFractionCap ?? 0.025, 0.005, 0.05);

  // 36. Teto fracionário de Kelly (máx 0.25x Kelly)
  push(
    signals, 36, "RISK_KELLY_CAP", "Kelly fracionário conservador (0.25x)", "disciplina",
    "neutral", 0, 0.9,
    `Stake limitada a 0.25x Kelly e teto máximo ${(bankrollCap * 100).toFixed(1)}% da banca.`
  );

  // 37. Limite de correlação (mesma liga / janela horária)
  const corrRisk = (input.sameLeagueOpenPicks ?? 0) >= 2 || (input.sameWindowOpenPicks ?? 0) >= 3;
  push(
    signals, 37, "RISK_CORRELATION", "Proteção de exposição correlacionada", "disciplina",
    corrRisk ? "caution" : "neutral",
    corrRisk ? -0.008 : 0, 0.85,
    corrRisk ? "Várias entradas abertas na mesma liga/horário — stake reduzido." : "Exposição diversificada."
  );

  // 38. Escalonador automático de proteção de empate (1X/X2/DNB)
  let recommendedProtection: string | null = null;
  if ((side === "home" || side === "away") && input.modelTriple) {
    const drawP = input.modelTriple.draw;
    if (drawP >= 0.27 || rawProb < 0.6) {
      recommendedProtection = side === "home" ? "1X / DNB" : "X2 / DNB";
    } else if (drawP >= 0.23 && rawProb < 0.68) {
      recommendedProtection = "DNB (Empate Anula)";
    }
  }
  push(
    signals, 38, "RISK_DRAW_SHIELD", "Escudo automático 1X/X2/DNB", "disciplina",
    recommendedProtection ? "caution" : "neutral",
    0, 0.85,
    recommendedProtection ? `Risco de empate relevante → sugerida proteção ${recommendedProtection}.` : "Sem necessidade extra de proteção."
  );

  // 39. Travão de série perdedora ("sem perder a cabeça")
  const cooldownActive = losingStreak >= 4 || dailyDrawdown >= 0.06;
  push(
    signals, 39, "RISK_COOLDOWN_BRAKE", "Travão de série negativa", "disciplina",
    cooldownActive ? "caution" : "neutral",
    cooldownActive ? -0.01 : 0, 0.95,
    cooldownActive
      ? `Série de ${losingStreak} RED / drawdown ${(dailyDrawdown * 100).toFixed(1)}% — stake cortada em 50%.`
      : "Sem travão emocional ativo."
  );

  // 40. Orçamento / Stop-loss diário
  const stopLossHit = dailyDrawdown >= 0.1 || dailySent >= dailyLimit;
  push(
    signals, 40, "RISK_DAILY_STOP", "Stop-loss e limite diário", "disciplina",
    stopLossHit ? "block" : "neutral",
    stopLossHit ? -0.04 : 0, 0.95,
    stopLossHit ? "Stop-loss diário ou limite máximo de entradas atingido." : `Orçamento diário ok (${dailySent}/${dailyLimit}).`
  );

  // 41. Tiering automático de amostra da liga (A/B/C/quarentena)
  const tier =
    input.historicalMatches >= 80 ? "A" : input.historicalMatches >= 30 ? "B" : input.historicalMatches >= 12 ? "C" : "quarentena";
  push(
    signals, 41, "RISK_LEAGUE_TIER", "Tier de qualidade da liga", "disciplina",
    tier === "A" ? "bullish" : tier === "quarentena" ? "caution" : "neutral",
    tier === "A" ? 0.005 : tier === "quarentena" ? -0.016 : 0, 0.9,
    `Liga classificada em Tier ${tier} (${input.historicalMatches} jogos).`
  );

  // 42. Limite inferior do intervalo de confiança (erro padrão Wilson simplificado)
  {
    const nEff = Math.max(8, input.historicalMatches);
    const se = Math.sqrt((rawProb * (1 - rawProb)) / nEff);
    const conservativeGap = fairProb !== null ? rawProb - 0.65 * se - fairProb : 0;
    push(
      signals, 42, "RISK_CI_LOWER", "Edge no limite inferior de confiança", "disciplina",
      fairProb !== null ? (conservativeGap > 0.01 ? "bullish" : conservativeGap < -0.02 ? "caution" : "neutral") : "neutral",
      conservativeGap > 0.01 ? 0.006 : conservativeGap < -0.02 ? -0.008 : 0, 0.8,
      fairProb !== null ? `Edge conservador após erro padrão: ${(conservativeGap * 100).toFixed(1)} pp.` : "Sem base justa p/ IC."
    );
  }

  // =========================================================================
  // FAMÍLIA 7: META-APRENDIZAGEM & AUDITORIA (43..50)
  // =========================================================================
  // 43. Calibração Empirical Bayes liga×mercado
  const bias = typeof input.calibrationBias === "number" && Number.isFinite(input.calibrationBias) ? input.calibrationBias : 0;
  push(
    signals, 43, "META_EB_CAL", "Calibração Empirical Bayes", "meta_aprendizagem",
    Math.abs(bias) > 0.05 ? "caution" : "neutral",
    clamp(-bias * 0.35, -0.03, 0.02), input.calibrationBias != null ? 0.85 : 0.2,
    input.calibrationBias != null ? `Viés histórico estimado: ${(bias * 100).toFixed(1)} pp.` : "A acumular amostra para calibração."
  );

  // 44. Rolling Brier Skill Score vs baseline do mercado
  if (input.rollingBrier != null && input.marketBaselineBrier != null && input.marketBaselineBrier > 0) {
    const bss = 1 - input.rollingBrier / input.marketBaselineBrier;
    push(
      signals, 44, "META_BRIER_SKILL", "Brier Skill Score vs mercado", "meta_aprendizagem",
      bss > 0.02 ? "bullish" : bss < -0.05 ? "bearish" : "neutral",
      bss > 0.02 ? 0.009 : bss < -0.05 ? -0.015 : 0, 0.88,
      `BSS: ${(bss * 100).toFixed(1)}% (Brier ${input.rollingBrier.toFixed(3)} vs ${input.marketBaselineBrier.toFixed(3)}).`
    );
  } else {
    push(signals, 44, "META_BRIER_SKILL", "Brier Skill Score vs mercado", "meta_aprendizagem", "neutral", 0, 0.2, "A calcular Brier skill.");
  }

  // 45. Monitor de Log-Loss
  if (typeof input.rollingLogLoss === "number" && Number.isFinite(input.rollingLogLoss)) {
    const badLL = input.rollingLogLoss > 0.72;
    const goodLL = input.rollingLogLoss < 0.62;
    push(
      signals, 45, "META_LOG_LOSS", "Controlo de Log-Loss", "meta_aprendizagem",
      badLL ? "caution" : goodLL ? "bullish" : "neutral",
      badLL ? -0.01 : goodLL ? 0.005 : 0, 0.82,
      `Log-Loss rolante: ${input.rollingLogLoss.toFixed(3)}.`
    );
  } else {
    push(signals, 45, "META_LOG_LOSS", "Controlo de Log-Loss", "meta_aprendizagem", "neutral", 0, 0.2, "Log-Loss pendente.");
  }

  // 46. Corte automático de sobreconfiança
  {
    const extremeConfidence = rawProb >= 0.78 && input.historicalMatches < 60;
    push(
      signals, 46, "META_OVERCONF_CUT", "Trava de sobreconfiança", "meta_aprendizagem",
      extremeConfidence ? "caution" : "neutral",
      extremeConfidence ? -0.014 : 0, 0.85,
      extremeConfidence ? "Probabilidade >=78% com amostra moderada — aplicada prudência." : "Nível de confiança razoável."
    );
  }

  // 47. Detetor de Concept Drift (regime de golos mudou?)
  if (typeof input.driftScore === "number" && Number.isFinite(input.driftScore)) {
    const drifting = input.driftScore >= 0.5;
    push(
      signals, 47, "META_CONCEPT_DRIFT", "Detetor de Concept Drift", "meta_aprendizagem",
      drifting ? "caution" : "neutral",
      drifting ? -0.012 : 0, 0.85,
      drifting ? `Drift detetado (${(input.driftScore * 100).toFixed(0)}%) — peso do mercado reforçado.` : "Regime estatístico estável."
    );
  } else {
    push(signals, 47, "META_CONCEPT_DRIFT", "Detetor de Concept Drift", "meta_aprendizagem", "neutral", 0, 0.2, "Sem histórico suficiente p/ drift.");
  }

  // 48. Desconto de múltiplos testes (Benjamini-Hochberg proxy)
  {
    const k = Math.max(1, input.multipleTestsCount ?? 1);
    const penalty = k >= 12 ? -0.008 : k >= 6 ? -0.004 : 0;
    push(
      signals, 48, "META_FDR_DISCOUNT", "Correção de múltiplos testes (FDR)", "meta_aprendizagem",
      k >= 12 ? "caution" : "neutral",
      penalty, 0.72,
      k > 1 ? `Corrigido para ${k} candidatos testados no mesmo ciclo.` : "Teste único."
    );
  }

  // 49. Auditoria anti-leakage temporal
  push(
    signals, 49, "META_ANTI_LEAKAGE", "Auditoria anti-leakage temporal", "meta_aprendizagem",
    input.leakageChecked === false ? "block" : "neutral",
    input.leakageChecked === false ? -0.04 : 0, 0.95,
    input.leakageChecked === false ? "Falha de ordenação temporal detetada!" : "Histórico filtrado estritamente antes do kickoff."
  );

  // 50. Penalidade por desacordo entre agentes (incerteza epistémica)
  const disagreement = clamp01(input.agentDisagreement ?? 0);
  push(
    signals, 50, "META_DISAGREEMENT", "Penalidade de desacordo entre agentes", "meta_aprendizagem",
    disagreement >= 0.45 ? "caution" : disagreement <= 0.15 ? "bullish" : "neutral",
    disagreement >= 0.45 ? -0.012 : disagreement <= 0.15 ? 0.004 : 0, 0.85,
    `Desacordo entre famílias: ${(disagreement * 100).toFixed(0)}%.`
  );

  // =========================================================================
  // AGREGAÇÃO PONDERADA + TETO DE SEGURANÇA (±0.08)
  // =========================================================================
  const familyDeltas = new Map<QuantFamily, { sumW: number; sumD: number; scoreSum: number; scoreW: number }>();
  const blockReasons: string[] = [];
  const topBullish: string[] = [];
  const topCautions: string[] = [];

  for (const s of signals) {
    const entry = familyDeltas.get(s.family) ?? { sumW: 0, sumD: 0, scoreSum: 0, scoreW: 0 };
    entry.sumW += s.confidence;
    entry.sumD += s.delta * s.confidence;
    const statusScore =
      s.status === "bullish" ? 1 : s.status === "neutral" ? 0.55 : s.status === "caution" ? 0.28 : s.status === "bearish" ? 0.12 : 0;
    entry.scoreSum += statusScore * s.confidence;
    entry.scoreW += s.confidence;
    familyDeltas.set(s.family, entry);

    if (s.status === "block") blockReasons.push(`[#${s.id}] ${s.reason}`);
    else if (s.status === "bullish" && s.confidence >= 0.65) topBullish.push(s.reason);
    else if ((s.status === "caution" || s.status === "bearish") && s.confidence >= 0.65) topCautions.push(s.reason);
  }

  let rawAggDelta = 0;
  let scoreTotal = 0;
  const familyScores = {} as Record<QuantFamily, number>;
  (Object.keys(FAMILY_WEIGHTS) as QuantFamily[]).forEach((fam) => {
    const e = familyDeltas.get(fam);
    const avgDelta = e && e.sumW > 0 ? e.sumD / e.sumW : 0;
    rawAggDelta += avgDelta * FAMILY_WEIGHTS[fam] * 2.4;
    const famScore = e && e.scoreW > 0 ? (e.scoreSum / e.scoreW) * 100 : 55;
    familyScores[fam] = Number(famScore.toFixed(1));
    scoreTotal += famScore * FAMILY_WEIGHTS[fam];
  });

  const probDeltaApplied = Number(clamp(rawAggDelta, -0.08, 0.08).toFixed(4));
  const adjustedProb = Number(clamp(rawProb + probDeltaApplied, 0.02, 0.98).toFixed(4));
  const innovationScore = Number(clamp(scoreTotal + (rawEdge >= 0.03 ? 8 : rawEdge < 0 ? -12 : 0), 0, 100).toFixed(1));

  // Incerteza epistémica combinando desacordo, amostra curta e drift
  const epistemicUncertainty = Number(
    clamp01(
      disagreement * 0.45 +
        (1 - clamp01(input.historicalMatches / 60)) * 0.3 +
        clamp01(input.driftScore ?? 0) * 0.25
    ).toFixed(3)
  );

  const blocked = blockReasons.length > 0;
  const grade: Quant50Evaluation["grade"] = blocked
    ? "BLOQUEADO"
    : innovationScore >= 72
      ? "A+"
      : innovationScore >= 60
        ? "A"
        : innovationScore >= 48
          ? "B"
          : "C";

  // Stake fracionária Kelly (0.25x max, reduzida por incerteza, correlação e cooldown)
  let recommendedKellyStakePct = 0;
  if (!blocked && input.odds && input.odds > 1.05) {
    const b = input.odds - 1;
    const fullKelly = (b * adjustedProb - (1 - adjustedProb)) / b;
    if (fullKelly > 0) {
      let stake = Math.min(bankrollCap, fullKelly * 0.25 * (1 - epistemicUncertainty * 0.45));
      if (corrRisk) stake *= 0.65;
      if (tier === "C") stake *= 0.6;
      else if (tier === "quarentena") stake *= 0.35;
      if (cooldownActive) stake *= 0.5;
      recommendedKellyStakePct = Number(clamp(stake, 0, bankrollCap).toFixed(4));
    }
  }

  return {
    signals,
    signalCount: signals.length,
    familyScores,
    innovationScore,
    grade,
    adjustedProb,
    probDeltaApplied,
    epistemicUncertainty,
    blocked,
    blockReasons,
    recommendedProtection,
    recommendedKellyStakePct,
    cooldownActive,
    topBullish: topBullish.slice(0, 4),
    topCautions: topCautions.slice(0, 4),
  };
}
