// Rigorous individual agent evaluation:
// Brier Score, Log-Loss, Brier Skill Score vs market, 5-bin calibration (ECE),
// league & market breakdowns, and leave-one-out incremental contribution to the ensemble.
// Pure browser + Node 22 TypeScript module.

export interface AgentEvalSample {
  id: string;
  league: string;
  market: string;
  outcome: 0 | 1;
  marketFairProb: number;
  agentProbs: Record<string, number>;
  ensembleProb?: number;
}

export interface AgentCalibrationBin {
  label: string;
  min: number;
  max: number;
  count: number;
  avgPredicted: number;
  actualRate: number;
  gap: number;
}

export interface AgentSegmentScore {
  segment: string;
  n: number;
  brierScore: number;
  logLoss: number;
  marketBrierScore: number;
  brierSkillScoreVsMarket: number;
}

export type AgentEvaluationVerdict =
  | "boost"
  | "keep"
  | "prune_quarantine"
  | "insufficient_sample";

export interface IndividualAgentReport {
  agentId: string;
  n: number;
  brierScore: number;
  logLoss: number;
  marketBrierScore: number;
  brierSkillScoreVsMarket: number;
  ece: number;
  calibrationBins: AgentCalibrationBin[];
  byLeague: AgentSegmentScore[];
  byMarket: AgentSegmentScore[];
  /** Positive = removing this agent HURTS ensemble Brier (unique positive contribution) */
  leaveOneOutDeltaBrier: number;
  /** Positive = removing this agent HURTS ensemble Log-Loss (unique positive contribution) */
  leaveOneOutDeltaLogLoss: number;
  recommendedWeightMultiplier: number;
  verdict: AgentEvaluationVerdict;
  reason: string;
}

export interface AgentEvaluationSummary {
  sampleSize: number;
  fullEnsembleBrier: number;
  fullEnsembleLogLoss: number;
  marketBrier: number;
  agents: IndividualAgentReport[];
}

export interface AgentEvaluationOptions {
  weights?: Record<string, number>;
  minSample?: number;
  minUniqueContribution?: number;
}

const EPS = 1e-6;

function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.max(EPS, Math.min(1 - EPS, p));
}

function brierLoss(prob: number, outcome: 0 | 1): number {
  const diff = clampProb(prob) - outcome;
  return diff * diff;
}

function logLossValue(prob: number, outcome: 0 | 1): number {
  const p = clampProb(prob);
  return outcome === 1 ? -Math.log(p) : -Math.log(1 - p);
}

function round(v: number, digits = 5): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function computeWeightedEnsemble(
  agentProbs: Record<string, number>,
  weights: Record<string, number>,
  excludeAgent?: string,
): number | null {
  let wSum = 0;
  let pSum = 0;
  for (const [id, prob] of Object.entries(agentProbs)) {
    if (id === excludeAgent) continue;
    if (!Number.isFinite(prob) || prob <= 0 || prob >= 1) continue;
    const w = weights[id] !== undefined ? Math.max(0, weights[id]) : 1;
    if (w <= 0) continue;
    wSum += w;
    pSum += w * clampProb(prob);
  }
  if (wSum <= 0) return null;
  return clampProb(pSum / wSum);
}

function buildCalibrationBins(
  pairs: Array<{ pred: number; outcome: 0 | 1 }>,
): { bins: AgentCalibrationBin[]; ece: number } {
  const edges = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
  const bins: AgentCalibrationBin[] = [];
  let ece = 0;
  const total = pairs.length;
  for (let i = 0; i < edges.length - 1; i += 1) {
    const min = edges[i];
    const max = edges[i + 1];
    const inBin = pairs.filter((p) =>
      i === edges.length - 2 ? p.pred >= min && p.pred <= max : p.pred >= min && p.pred < max,
    );
    if (inBin.length === 0) {
      bins.push({
        label: `${Math.round(min * 100)}-${Math.round(max * 100)}%`,
        min,
        max,
        count: 0,
        avgPredicted: 0,
        actualRate: 0,
        gap: 0,
      });
      continue;
    }
    const avgPred = inBin.reduce((s, p) => s + p.pred, 0) / inBin.length;
    const actual = inBin.reduce((s, p) => s + p.outcome, 0) / inBin.length;
    const gap = Math.abs(avgPred - actual);
    if (total > 0) ece += (inBin.length / total) * gap;
    bins.push({
      label: `${Math.round(min * 100)}-${Math.round(max * 100)}%`,
      min,
      max,
      count: inBin.length,
      avgPredicted: round(avgPred, 4),
      actualRate: round(actual, 4),
      gap: round(gap, 4),
    });
  }
  return { bins, ece: round(ece, 4) };
}

function buildSegments(
  rows: Array<{ segment: string; pred: number; mkt: number; outcome: 0 | 1 }>,
): AgentSegmentScore[] {
  const map = new Map<string, Array<{ pred: number; mkt: number; outcome: 0 | 1 }>>();
  for (const r of rows) {
    const key = r.segment || "Desconhecido";
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return Array.from(map.entries())
    .map(([segment, list]) => {
      const brier = list.reduce((s, r) => s + brierLoss(r.pred, r.outcome), 0) / list.length;
      const ll = list.reduce((s, r) => s + logLossValue(r.pred, r.outcome), 0) / list.length;
      const mb = list.reduce((s, r) => s + brierLoss(r.mkt, r.outcome), 0) / list.length;
      const bss = mb > EPS ? 1 - brier / mb : 0;
      return {
        segment,
        n: list.length,
        brierScore: round(brier),
        logLoss: round(ll),
        marketBrierScore: round(mb),
        brierSkillScoreVsMarket: round(bss),
      };
    })
    .sort((a, b) => b.n - a.n || a.segment.localeCompare(b.segment));
}

export function evaluateIndividualAgents(
  samples: AgentEvalSample[],
  options: AgentEvaluationOptions = {},
): AgentEvaluationSummary {
  const weights = options.weights ?? {};
  const minSample = Math.max(10, Math.floor(options.minSample ?? 30));
  const minUniqueContribution = options.minUniqueContribution ?? 0.0005;

  const valid = samples.filter(
    (s) =>
      (s.outcome === 0 || s.outcome === 1)
      && Number.isFinite(s.marketFairProb)
      && s.marketFairProb > 0
      && s.marketFairProb < 1,
  );

  const agentIds = new Set<string>();
  for (const s of valid) {
    for (const id of Object.keys(s.agentProbs ?? {})) {
      agentIds.add(id);
    }
  }

  let ensBrierSum = 0;
  let ensLogSum = 0;
  let mktBrierSum = 0;
  let ensCount = 0;

  for (const s of valid) {
    const ens = typeof s.ensembleProb === "number" && Number.isFinite(s.ensembleProb)
      ? clampProb(s.ensembleProb)
      : computeWeightedEnsemble(s.agentProbs, weights);
    if (ens === null) continue;
    ensBrierSum += brierLoss(ens, s.outcome);
    ensLogSum += logLossValue(ens, s.outcome);
    mktBrierSum += brierLoss(s.marketFairProb, s.outcome);
    ensCount += 1;
  }

  const fullEnsembleBrier = ensCount > 0 ? round(ensBrierSum / ensCount) : 0;
  const fullEnsembleLogLoss = ensCount > 0 ? round(ensLogSum / ensCount) : 0;
  const marketBrier = ensCount > 0 ? round(mktBrierSum / ensCount) : 0;

  const agents: IndividualAgentReport[] = [];

  for (const agentId of Array.from(agentIds).sort()) {
    const pairs: Array<{ pred: number; outcome: 0 | 1 }> = [];
    const leagueRows: Array<{ segment: string; pred: number; mkt: number; outcome: 0 | 1 }> = [];
    const marketRows: Array<{ segment: string; pred: number; mkt: number; outcome: 0 | 1 }> = [];

    let bSum = 0;
    let lSum = 0;
    let mSum = 0;
    let looBrierDeltaSum = 0;
    let looLogDeltaSum = 0;
    let looCount = 0;

    for (const s of valid) {
      const p = s.agentProbs?.[agentId];
      if (typeof p !== "number" || !Number.isFinite(p) || p <= 0 || p >= 1) continue;
      const pred = clampProb(p);
      bSum += brierLoss(pred, s.outcome);
      lSum += logLossValue(pred, s.outcome);
      mSum += brierLoss(s.marketFairProb, s.outcome);
      pairs.push({ pred, outcome: s.outcome });
      leagueRows.push({ segment: s.league, pred, mkt: s.marketFairProb, outcome: s.outcome });
      marketRows.push({ segment: s.market, pred, mkt: s.marketFairProb, outcome: s.outcome });

      const full = computeWeightedEnsemble(s.agentProbs, weights);
      const without = computeWeightedEnsemble(s.agentProbs, weights, agentId);
      if (full !== null && without !== null) {
        looBrierDeltaSum += brierLoss(without, s.outcome) - brierLoss(full, s.outcome);
        looLogDeltaSum += logLossValue(without, s.outcome) - logLossValue(full, s.outcome);
        looCount += 1;
      }
    }

    const n = pairs.length;
    if (n === 0) continue;
    const brierScore = round(bSum / n);
    const logLoss = round(lSum / n);
    const marketBrierScore = round(mSum / n);
    const brierSkillScoreVsMarket = marketBrierScore > EPS
      ? round(1 - brierScore / marketBrierScore)
      : 0;
    const leaveOneOutDeltaBrier = looCount > 0 ? round(looBrierDeltaSum / looCount, 6) : 0;
    const leaveOneOutDeltaLogLoss = looCount > 0 ? round(looLogDeltaSum / looCount, 6) : 0;

    const { bins, ece } = buildCalibrationBins(pairs);

    let verdict: AgentEvaluationVerdict = "keep";
    let recommendedWeightMultiplier = 1.0;
    let reason = "Contribuição neutra; manter peso base.";

    if (n < minSample) {
      verdict = "insufficient_sample";
      recommendedWeightMultiplier = 1.0;
      reason = `Amostra insuficiente (${n}/${minSample}) para alterar peso.`;
    } else if (
      leaveOneOutDeltaBrier >= minUniqueContribution
      && (brierSkillScoreVsMarket > 0 || leaveOneOutDeltaLogLoss > 0)
    ) {
      verdict = "boost";
      const bonus = Math.min(0.35, leaveOneOutDeltaBrier * 25 + Math.max(0, brierSkillScoreVsMarket) * 0.5);
      recommendedWeightMultiplier = round(1 + Math.max(0.05, bonus), 3);
      reason = `Acrescenta valor único ao ensemble (LOO Brier +${leaveOneOutDeltaBrier.toFixed(5)}, BSS ${(brierSkillScoreVsMarket * 100).toFixed(1)}%).`;
    } else if (leaveOneOutDeltaBrier < -minUniqueContribution && brierSkillScoreVsMarket < -0.02) {
      verdict = "prune_quarantine";
      const penalty = Math.min(0.5, Math.abs(leaveOneOutDeltaBrier) * 30 + Math.abs(brierSkillScoreVsMarket) * 0.6);
      recommendedWeightMultiplier = round(Math.max(0.5, 1 - Math.max(0.15, penalty)), 3);
      reason = `Prejudica o ensemble e perde para o mercado (LOO Brier ${leaveOneOutDeltaBrier.toFixed(5)}, BSS ${(brierSkillScoreVsMarket * 100).toFixed(1)}%).`;
    }

    agents.push({
      agentId,
      n,
      brierScore,
      logLoss,
      marketBrierScore,
      brierSkillScoreVsMarket,
      ece,
      calibrationBins: bins,
      byLeague: buildSegments(leagueRows),
      byMarket: buildSegments(marketRows),
      leaveOneOutDeltaBrier,
      leaveOneOutDeltaLogLoss,
      recommendedWeightMultiplier,
      verdict,
      reason,
    });
  }

  agents.sort((a, b) => b.leaveOneOutDeltaBrier - a.leaveOneOutDeltaBrier || a.brierScore - b.brierScore);

  return {
    sampleSize: ensCount,
    fullEnsembleBrier,
    fullEnsembleLogLoss,
    marketBrier,
    agents,
  };
}
