/**
 * Integridade de feeds, proveniência imutável de previsões, reconciliação de banca,
 * guarda estatística contra múltiplas comparações e recursos de jogo responsável.
 *
 * Alinhado com docs/arquivo/ROADMAP_500_MELHORIAS.md (pontos 301–500).
 */

export type FeedFreshnessStatus = "fresh" | "aging" | "stale" | "missing";

export type FeedFreshnessReport = {
  status: FeedFreshnessStatus;
  ageSeconds: number | null;
  thresholdSeconds: number;
  label: string;
  allowLiveSignals: boolean;
};

/** Limites de frescura (segundos) por fase e modalidade. */
export const FEED_FRESHNESS_THRESHOLDS_SEC: Record<string, { in: number; pre: number; post: number }> = {
  football: { in: 60, pre: 600, post: 86_400 },
  basketball: { in: 45, pre: 600, post: 86_400 },
  hockey: { in: 60, pre: 600, post: 86_400 },
  baseball: { in: 90, pre: 900, post: 86_400 },
  tennis: { in: 45, pre: 600, post: 86_400 },
  mma: { in: 60, pre: 900, post: 86_400 },
  esports: { in: 60, pre: 900, post: 86_400 },
  default: { in: 60, pre: 600, post: 86_400 },
};

/** Avalia a idade real de um feed face ao limite da fase/modalidade. */
export function assessFeedFreshness(
  updatedAtMs: number | null | undefined,
  phase: "pre" | "in" | "post",
  sport = "default",
  nowMs = Date.now(),
): FeedFreshnessReport {
  const table = FEED_FRESHNESS_THRESHOLDS_SEC[sport] ?? FEED_FRESHNESS_THRESHOLDS_SEC.default;
  const thresholdSeconds = table[phase];
  if (typeof updatedAtMs !== "number" || !Number.isFinite(updatedAtMs) || updatedAtMs <= 0) {
    return {
      status: "missing",
      ageSeconds: null,
      thresholdSeconds,
      label: "Sem carimbo temporal do feed",
      allowLiveSignals: false,
    };
  }
  const ageSeconds = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  if (ageSeconds <= thresholdSeconds) {
    return {
      status: "fresh",
      ageSeconds,
      thresholdSeconds,
      label: ageSeconds < 5 ? "Atualizado agora" : `Atualizado há ${ageSeconds}s`,
      allowLiveSignals: true,
    };
  }
  if (ageSeconds <= thresholdSeconds * 2) {
    return {
      status: "aging",
      ageSeconds,
      thresholdSeconds,
      label: `A envelhecer (${ageSeconds}s)`,
      allowLiveSignals: phase !== "in",
    };
  }
  return {
    status: "stale",
    ageSeconds,
    thresholdSeconds,
    label: `Desatualizado (${ageSeconds}s)`,
    allowLiveSignals: false,
  };
}

export type MatchSnapshotValidationInput = {
  id?: string | null;
  phase?: string | null;
  kickoff?: string | null;
  homeScore?: number | null;
  awayScore?: number | null;
  odds?: { home?: number | null; draw?: number | null; away?: number | null } | null;
};

export type MatchSnapshotValidation = {
  valid: boolean;
  issues: string[];
};

/** Valida IDs, timestamps, placares e odds na fronteira de fornecedores. */
export function validateMatchSnapshot(input: MatchSnapshotValidationInput): MatchSnapshotValidation {
  const issues: string[] = [];
  if (!input.id || typeof input.id !== "string" || !input.id.trim()) {
    issues.push("Identificador do evento ausente.");
  }
  const phase = input.phase ?? "";
  if (!["pre", "in", "post"].includes(phase)) {
    issues.push("Fase do evento inválida.");
  }
  if (!input.kickoff || !Number.isFinite(Date.parse(input.kickoff))) {
    issues.push("Timestamp de kickoff inválido.");
  }
  const checkScore = (label: string, val: number | null | undefined) => {
    if (val === null || val === undefined) return;
    if (typeof val !== "number" || !Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
      issues.push(`Placar ${label} inválido (${String(val)}).`);
    }
  };
  checkScore("casa", input.homeScore);
  checkScore("fora", input.awayScore);
  if (phase === "pre" && ((input.homeScore ?? 0) > 0 || (input.awayScore ?? 0) > 0)) {
    issues.push("Estado contraditório: jogo pré-match com golos registados.");
  }
  if (phase === "post" && (input.homeScore === null || input.homeScore === undefined || input.awayScore === null || input.awayScore === undefined)) {
    issues.push("Jogo terminado sem placar completo.");
  }
  if (input.odds) {
    for (const [k, v] of Object.entries(input.odds)) {
      if (v === null || v === undefined) continue;
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 1 || v > 1000) {
        issues.push(`Odd ${k} fora do intervalo válido (${String(v)}).`);
      }
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Hash determinístico compacto (FNV-1a 32-bit em hex) para versões/parâmetros de modelo. */
export function hashConfigDeterministic(payload: unknown): string {
  const str = JSON.stringify(payload ?? {});
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export type ForecastProvenanceInput = {
  matchId: string;
  market: string;
  modelVersion: string;
  params: Record<string, unknown>;
  probabilities: number[];
  capturedAtIso: string;
  kickoffIso: string;
  source: string;
  tier: "exploratoria" | "validada" | "elegivel";
  abstentionReason?: string | null;
};

export type ForecastProvenanceSnapshot = Readonly<{
  matchId: string;
  market: string;
  modelVersion: string;
  paramsHash: string;
  probabilities: readonly number[];
  probabilitySum: number;
  capturedAtIso: string;
  kickoffIso: string;
  source: string;
  tier: "exploratoria" | "validada" | "elegivel";
  abstentionReason: string | null;
}>;

/**
 * Cria um snapshot imutável pré-kickoff com verificação anti-leakage e normalização.
 * Rejeita capturas após o início do evento ou distribuições inválidas.
 */
export function createForecastProvenanceSnapshot(
  input: ForecastProvenanceInput,
): { ok: true; snapshot: ForecastProvenanceSnapshot } | { ok: false; reason: string } {
  const capMs = Date.parse(input.capturedAtIso);
  const koMs = Date.parse(input.kickoffIso);
  if (!Number.isFinite(capMs) || !Number.isFinite(koMs)) {
    return { ok: false, reason: "Timestamps de captura ou kickoff inválidos." };
  }
  if (capMs > koMs) {
    return { ok: false, reason: "Snapshot rejeitado: captura posterior ao kickoff (leakage temporal)." };
  }
  if (!input.probabilities.length || input.probabilities.some((p) => !Number.isFinite(p) || p < 0 || p > 1)) {
    return { ok: false, reason: "Distribuição de probabilidades inválida." };
  }
  const sum = input.probabilities.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 0.02) {
    return { ok: false, reason: `Probabilidades não normalizadas (soma=${sum.toFixed(4)}).` };
  }
  const normalized = Object.freeze(input.probabilities.map((p) => Number((p / sum).toFixed(6))));
  const snapshot: ForecastProvenanceSnapshot = Object.freeze({
    matchId: input.matchId.trim(),
    market: input.market.trim(),
    modelVersion: input.modelVersion.trim(),
    paramsHash: hashConfigDeterministic(input.params),
    probabilities: normalized,
    probabilitySum: Number(normalized.reduce((a, b) => a + b, 0).toFixed(6)),
    capturedAtIso: new Date(capMs).toISOString(),
    kickoffIso: new Date(koMs).toISOString(),
    source: input.source.trim(),
    tier: input.tier,
    abstentionReason: input.abstentionReason ? input.abstentionReason.trim() : null,
  });
  return { ok: true, snapshot };
}

export type BankrollReconciliationBet = {
  stake: number;
  status: "open" | "won" | "lost" | "void";
  pnl?: number;
};

export type BankrollReconciliationReport = {
  reportedBankroll: number;
  reportedOpenExposure: number;
  computedOpenExposure: number;
  availableBalance: number;
  realizedPnl: number;
  peakBankroll: number;
  drawdownEur: number;
  drawdownPct: number;
  exposureDiscrepancyEur: number;
  isReconciled: boolean;
  warnings: string[];
};

/** Reconcilia saldo, exposição aberta, P&L realizado e drawdown em € e %. */
export function reconcileBankrollLedger(
  input: {
    bankroll: number;
    peakBankroll: number;
    openExposure: number;
    bets: BankrollReconciliationBet[];
  },
  toleranceEur = 0.02,
): BankrollReconciliationReport {
  const reportedBankroll = Number.isFinite(input.bankroll) ? input.bankroll : 0;
  const peakBankroll = Math.max(reportedBankroll, Number.isFinite(input.peakBankroll) ? input.peakBankroll : reportedBankroll);
  const reportedOpenExposure = Math.max(0, Number.isFinite(input.openExposure) ? input.openExposure : 0);

  let computedOpenExposure = 0;
  let realizedPnl = 0;
  for (const b of input.bets) {
    if (!Number.isFinite(b.stake) || b.stake < 0) continue;
    if (b.status === "open") computedOpenExposure += b.stake;
    else if (typeof b.pnl === "number" && Number.isFinite(b.pnl)) realizedPnl += b.pnl;
  }

  const exposureDiscrepancyEur = Number((reportedOpenExposure - computedOpenExposure).toFixed(2));
  const drawdownEur = Number(Math.max(0, peakBankroll - reportedBankroll).toFixed(2));
  const drawdownPct = peakBankroll > 0 ? drawdownEur / peakBankroll : 0;
  const availableBalance = Number(Math.max(0, reportedBankroll - computedOpenExposure).toFixed(2));
  const warnings: string[] = [];
  if (Math.abs(exposureDiscrepancyEur) > toleranceEur) {
    warnings.push(
      `Discrepância de exposição aberta: registado ${reportedOpenExposure.toFixed(2)}€ vs ledger ${computedOpenExposure.toFixed(2)}€.`,
    );
  }
  if (computedOpenExposure > reportedBankroll + toleranceEur) {
    warnings.push("Exposição aberta excede a banca atual configurada.");
  }

  return {
    reportedBankroll: Number(reportedBankroll.toFixed(2)),
    reportedOpenExposure: Number(reportedOpenExposure.toFixed(2)),
    computedOpenExposure: Number(computedOpenExposure.toFixed(2)),
    availableBalance,
    realizedPnl: Number(realizedPnl.toFixed(2)),
    peakBankroll: Number(peakBankroll.toFixed(2)),
    drawdownEur,
    drawdownPct,
    exposureDiscrepancyEur,
    isReconciled: warnings.length === 0,
    warnings,
  };
}

/**
 * Correção Benjamini–Hochberg (FDR) para evitar falsas descobertas ao avaliar
 * múltiplos mercados ou estratégias em simultâneo.
 */
export function applyBenjaminiHochberg(
  items: Array<{ id: string; pValue: number }>,
  fdr = 0.05,
): Array<{ id: string; pValue: number; adjustedPValue: number; significant: boolean }> {
  const valid = items.filter((item) => Number.isFinite(item.pValue) && item.pValue >= 0 && item.pValue <= 1);
  const m = valid.length;
  if (!m) return [];
  const sorted = [...valid].sort((a, b) => a.pValue - b.pValue);
  const adjusted = new Array<number>(m);
  for (let i = m - 1; i >= 0; i--) {
    const rank = i + 1;
    const rawAdj = Math.min(1, (sorted[i].pValue * m) / rank);
    adjusted[i] = i === m - 1 ? rawAdj : Math.min(adjusted[i + 1], rawAdj);
  }
  const threshold = Math.max(0.001, Math.min(0.5, fdr));
  return sorted.map((item, idx) => ({
    id: item.id,
    pValue: item.pValue,
    adjustedPValue: Number(adjusted[idx].toFixed(6)),
    significant: adjusted[idx] <= threshold,
  }));
}

export type ModelDegradationResult = {
  degraded: boolean;
  deltaBrier: number;
  relativeIncreasePct: number;
  recommendation: "manter" | "reduzir_stake" | "suspender";
  reason: string;
};

/** Deteta degradação gradual de calibração (Brier recente vs baseline histórico). */
export function detectModelDegradation(
  recentBrier: number,
  baselineBrier: number,
  sampleSize: number,
): ModelDegradationResult {
  if (
    !Number.isFinite(recentBrier) ||
    !Number.isFinite(baselineBrier) ||
    baselineBrier <= 0 ||
    sampleSize < 25
  ) {
    return {
      degraded: false,
      deltaBrier: 0,
      relativeIncreasePct: 0,
      recommendation: "manter",
      reason: "Amostra insuficiente para avaliar degradação (<25 eventos resolvidos).",
    };
  }
  const deltaBrier = recentBrier - baselineBrier;
  const relativeIncreasePct = (deltaBrier / baselineBrier) * 100;
  if (sampleSize >= 50 && relativeIncreasePct >= 15) {
    return {
      degraded: true,
      deltaBrier: Number(deltaBrier.toFixed(4)),
      relativeIncreasePct: Number(relativeIncreasePct.toFixed(1)),
      recommendation: "suspender",
      reason: `Degradação severa de Brier (+${relativeIncreasePct.toFixed(1)}% em ${sampleSize} eventos) — suspender até revalidação.`,
    };
  }
  if (relativeIncreasePct >= 8) {
    return {
      degraded: true,
      deltaBrier: Number(deltaBrier.toFixed(4)),
      relativeIncreasePct: Number(relativeIncreasePct.toFixed(1)),
      recommendation: "reduzir_stake",
      reason: `Drift moderado de Brier (+${relativeIncreasePct.toFixed(1)}% em ${sampleSize} eventos) — reduzir exposição.`,
    };
  }
  return {
    degraded: false,
    deltaBrier: Number(deltaBrier.toFixed(4)),
    relativeIncreasePct: Number(relativeIncreasePct.toFixed(1)),
    recommendation: "manter",
    reason: "Desempenho dentro da banda histórica esperada.",
  };
}

/** Recursos oficiais de apoio ao jogo responsável (Portugal / UE). */
export const RESPONSIBLE_GAMING_RESOURCES = Object.freeze([
  {
    name: "Linha Vida (ICAD / Portugal)",
    contact: "1414 (gratuita)",
    url: "https://www.icad.pt",
  },
  {
    name: "SRIJ — Jogo Responsável",
    contact: "Informação e autoexclusão",
    url: "https://www.srij.turismodeportugal.pt/pt/jogo-responsavel",
  },
]);

/** Indica se uma alteração de limite/banca exige confirmação explícita do utilizador. */
export function isLimitIncreaseRequiringConfirmation(
  previousAmount: number,
  nextAmount: number,
): boolean {
  if (!Number.isFinite(previousAmount) || !Number.isFinite(nextAmount)) return false;
  return previousAmount > 0 && nextAmount > previousAmount * 1.001;
}
