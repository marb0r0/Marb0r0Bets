export type SupervisorMarketMetric = {
  market: string;
  observations: number;
  brier: number | null;
  logLoss: number | null;
  eligible: boolean;
};

export type SupervisorInput = {
  match: string;
  forecast: { home: number; draw: number; away: number } | null;
  marketFair?: { home: number; draw: number; away: number } | null;
  dataQuality: string[];
  marketMetrics: SupervisorMarketMetric[];
  degradedMarkets?: string[];
  minimumSample?: number;
  maximumBrier?: number;
  maximumLogLoss?: number;
};

export type SupervisorAuditCheck = {
  check: string;
  passed: boolean;
  detail: string;
};

export type SupervisorResult = {
  decision: "abster" | "observar" | "acompanhar";
  reason: string;
  confidence: "baixa" | "provisória" | "histórica";
  modelPick: string | null;
  marketPick: string | null;
  disagreement: boolean;
  disagreementGap: number | null;
  disagreementSeverity: "nenhuma" | "ligeira" | "moderada" | "material";
  totalVariationDistance: number | null;
  recommendedMaxStakePct: number;
  confidenceReason: string;
  auditChecklist: SupervisorAuditCheck[];
  reliableMarkets: Array<{
    market: string;
    observations: number;
    brier: number;
    logLoss: number | null;
  }>;
  insufficientMarkets: string[];
  degradedMarkets: string[];
  unreliableMarkets: Array<{
    market: string;
    observations: number;
    reason: string;
  }>;
};

const valid = (
  p: SupervisorInput["forecast"]
): p is { home: number; draw: number; away: number } =>
  Boolean(
    p &&
      [p.home, p.draw, p.away].every(
        (v) => Number.isFinite(v) && v >= 0 && v <= 1
      ) &&
      Math.abs(p.home + p.draw + p.away - 1) <= 0.02
  );

const pick = (p: {
  home: number;
  draw: number;
  away: number;
}): [string, number] => {
  const rows: [string, number][] = [
    ["Casa", p.home],
    ["Empate", p.draw],
    ["Fora", p.away],
  ];
  rows.sort((a, b) => b[1] - a[1]);
  return rows[0];
};

function severityOf(
  disagreement: boolean,
  gap: number | null
): SupervisorResult["disagreementSeverity"] {
  if (!disagreement || gap === null) return "nenhuma";
  if (gap >= 0.2) return "material";
  if (gap >= 0.1) return "moderada";
  return "ligeira";
}

export function superviseForecast(input: SupervisorInput): SupervisorResult {
  const minimum = input.minimumSample ?? 30;
  const maximumBrier = input.maximumBrier ?? 0.2;
  const maximumLogLoss = input.maximumLogLoss ?? 0.65;
  if (!Number.isInteger(minimum) || minimum < 1)
    throw new RangeError("Amostra mínima inválida.");
  if (!Number.isFinite(maximumBrier) || maximumBrier < 0)
    throw new RangeError("Limite Brier inválido.");
  if (!Number.isFinite(maximumLogLoss) || maximumLogLoss < 0)
    throw new RangeError("Limite Log Loss inválido.");

  const forecast = valid(input.forecast);
  const marketFair = valid(input.marketFair ?? null);
  const modelPick = forecast ? pick(input.forecast!)[0] : null;
  const marketPick = marketFair ? pick(input.marketFair!)[0] : null;
  const disagreement = Boolean(modelPick && marketPick && modelPick !== marketPick);
  const disagreementGap = disagreement
    ? Math.max(
        Math.abs(input.forecast!.home - input.marketFair!.home),
        Math.abs(input.forecast!.draw - input.marketFair!.draw),
        Math.abs(input.forecast!.away - input.marketFair!.away)
      )
    : null;
  const totalVariationDistance =
    forecast && marketFair
      ? 0.5 *
        (Math.abs(input.forecast!.home - input.marketFair!.home) +
          Math.abs(input.forecast!.draw - input.marketFair!.draw) +
          Math.abs(input.forecast!.away - input.marketFair!.away))
      : null;
  const disagreementSeverity = severityOf(disagreement, disagreementGap);

  const degradedMarkets = [...new Set(input.degradedMarkets ?? [])];
  const eligible = input.marketMetrics.filter(
    (x) =>
      !degradedMarkets.includes(x.market) &&
      x.eligible &&
      x.observations >= minimum &&
      x.brier !== null &&
      Number.isFinite(x.brier)
  );

  // A market is trusted only when both proper scoring rules are present and
  // within limits. Missing Log Loss must never be treated as a reliable result.
  const reliableMarkets = eligible
    .filter(
      (x) =>
        x.brier! <= maximumBrier &&
        typeof x.logLoss === "number" &&
        Number.isFinite(x.logLoss) &&
        x.logLoss >= 0 &&
        x.logLoss <= maximumLogLoss
    )
    .map((x) => ({
      market: x.market,
      observations: x.observations,
      brier: x.brier!,
      logLoss: x.logLoss!,
    }));

  const insufficientMarkets = input.marketMetrics
    .filter((x) => !x.eligible || x.observations < minimum)
    .map((x) => x.market);
  const reliableNames = new Set(reliableMarkets.map((x) => x.market));

  const unreliableMarkets = input.marketMetrics
    .filter((x) => !reliableNames.has(x.market))
    .map((x) => {
      let reason = "Mercado não elegível para validação histórica.";
      if (degradedMarkets.includes(x.market))
        reason = "Mercado com degradação recente detetada.";
      else if (!Number.isFinite(x.observations) || x.observations < minimum)
        reason = `Amostra insuficiente: mínimo de ${minimum} observações.`;
      else if (!x.eligible)
        reason = "Mercado marcado como não elegível pela validação histórica.";
      else if (
        typeof x.brier !== "number" ||
        !Number.isFinite(x.brier) ||
        x.brier < 0
      )
        reason = "Brier Score ausente ou inválido.";
      else if (x.brier > maximumBrier)
        reason = `Brier Score acima do limite (${maximumBrier}).`;
      else if (
        typeof x.logLoss !== "number" ||
        !Number.isFinite(x.logLoss) ||
        x.logLoss < 0
      )
        reason = "Log Loss ausente ou inválido.";
      else if (x.logLoss > maximumLogLoss)
        reason = `Log Loss acima do limite (${maximumLogLoss}).`;
      return { market: x.market, observations: x.observations, reason };
    });

  const blockingQuality = input.dataQuality.filter(
    (reason) => !reason.toLowerCase().includes("odds")
  );
  const materialDisagreement =
    disagreement && disagreementGap !== null && disagreementGap >= 0.2;

  const auditChecklist: SupervisorAuditCheck[] = [
    {
      check: "Distribuição 1X2 válida",
      passed: forecast,
      detail: forecast
        ? "Probabilidades somam ~100% sem valores inválidos."
        : "Distribuição 1X2 ausente ou mal normalizada.",
    },
    {
      check: "Integridade dos dados de entrada",
      passed: blockingQuality.length === 0,
      detail:
        blockingQuality.length === 0
          ? "Sem flags bloqueadoras de forma ou histórico."
          : blockingQuality.join("; "),
    },
    {
      check: "Alinhamento modelo vs mercado",
      passed: !materialDisagreement,
      detail:
        totalVariationDistance === null
          ? "Sem odds de comparação; divergência não medida."
          : materialDisagreement
            ? `Divergência material detetada (${(disagreementGap! * 100).toFixed(1)} p.p.).`
            : `Divergência controlada (TVD ${(totalVariationDistance * 100).toFixed(1)}%).`,
    },
    {
      check: "Estabilidade histórica dos mercados",
      passed: degradedMarkets.length === 0,
      detail:
        degradedMarkets.length === 0
          ? "Sem alertas ativos de degradação recente."
          : `Suspensos: ${degradedMarkets.join(", ")}.`,
    },
    {
      check: `Calibração histórica (≥${minimum} jogos)`,
      passed: reliableMarkets.length > 0,
      detail:
        reliableMarkets.length > 0
          ? `${reliableMarkets.length} mercado(s) com Brier ≤ ${maximumBrier} e Log Loss ≤ ${maximumLogLoss}.`
          : "A aguardar amostra histórica validada por mercado.",
    },
  ];

  if (!forecast) {
    return {
      decision: "abster",
      reason: "Distribuição 1X2 ausente, inválida ou não normalizada.",
      confidence: "baixa",
      modelPick: null,
      marketPick,
      disagreement: false,
      disagreementGap: null,
      disagreementSeverity: "nenhuma",
      totalVariationDistance: null,
      recommendedMaxStakePct: 0,
      confidenceReason: "Abstenção obrigatória por distribuição inválida.",
      auditChecklist,
      reliableMarkets,
      insufficientMarkets,
      degradedMarkets,
      unreliableMarkets,
    };
  }

  if (blockingQuality.length > 0) {
    return {
      decision: "abster",
      reason:
        "Existem limitações nos dados de entrada: " +
        blockingQuality.join("; ") +
        ".",
      confidence: "baixa",
      modelPick,
      marketPick,
      disagreement,
      disagreementGap,
      disagreementSeverity,
      totalVariationDistance,
      recommendedMaxStakePct: 0,
      confidenceReason: "Abstenção por limitações nos dados de base.",
      auditChecklist,
      reliableMarkets,
      insufficientMarkets,
      degradedMarkets,
      unreliableMarkets,
    };
  }

  if (materialDisagreement) {
    return {
      decision: "abster",
      reason:
        "O modelo e o mercado apontam para resultados diferentes, com divergência material.",
      confidence: "baixa",
      modelPick,
      marketPick,
      disagreement,
      disagreementGap,
      disagreementSeverity,
      totalVariationDistance,
      recommendedMaxStakePct: 0,
      confidenceReason:
        "Divergência ≥ 20 p.p. face ao mercado justo sem margem; risco de informação omitida.",
      auditChecklist,
      reliableMarkets,
      insufficientMarkets,
      degradedMarkets,
      unreliableMarkets,
    };
  }

  if (degradedMarkets.length > 0) {
    return {
      decision: "observar",
      reason:
        "Degradação recente detetada em " +
        degradedMarkets.join(", ") +
        ". Suspender temporariamente a confiança nesses mercados até nova validação com amostra suficiente.",
      confidence: "baixa",
      modelPick,
      marketPick,
      disagreement,
      disagreementGap,
      disagreementSeverity,
      totalVariationDistance,
      recommendedMaxStakePct: 0,
      confidenceReason: "Exposição suspensa devido a degradação recente.",
      auditChecklist,
      reliableMarkets,
      insufficientMarkets,
      degradedMarkets,
      unreliableMarkets,
    };
  }

  if (reliableMarkets.length === 0) {
    return {
      decision: "observar",
      reason:
        "Ainda não existe histórico suficiente e fiável por mercado para elevar a confiança.",
      confidence: "provisória",
      modelPick,
      marketPick,
      disagreement,
      disagreementGap,
      disagreementSeverity,
      totalVariationDistance,
      recommendedMaxStakePct: 1,
      confidenceReason:
        "Confiança provisória: teto de exposição conservador (1% banca) até validação histórica completa.",
      auditChecklist,
      reliableMarkets,
      insufficientMarkets,
      degradedMarkets,
      unreliableMarkets,
    };
  }

  const maxObs = Math.max(...reliableMarkets.map((m) => m.observations));
  const bestBrier = Math.min(...reliableMarkets.map((m) => m.brier));
  let stakeCap =
    maxObs >= 60 && bestBrier <= 0.17 ? 3 : maxObs >= 40 ? 2 : 1.5;
  let confidenceReason = `Validado historicamente em ${reliableMarkets.length} mercado(s) (melhor Brier ${bestBrier.toFixed(3)}).`;
  if (disagreementGap !== null && disagreementGap >= 0.14) {
    stakeCap = Math.min(stakeCap, 1);
    confidenceReason += ` Divergência moderada de ${(disagreementGap * 100).toFixed(1)} p.p. vs mercado — teto reduzido para 1%.`;
  }

  return {
    decision: "acompanhar",
    reason:
      "Amostra histórica suficiente em pelo menos um mercado; manter validação e comparar com o mercado.",
    confidence: "histórica",
    modelPick,
    marketPick,
    disagreement,
    disagreementGap,
    disagreementSeverity,
    totalVariationDistance,
    recommendedMaxStakePct: stakeCap,
    confidenceReason,
    auditChecklist,
    reliableMarkets,
    insufficientMarkets,
    degradedMarkets,
    unreliableMarkets,
  };
}
