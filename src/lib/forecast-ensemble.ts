/**
 * Advanced quantitative forecasting ensemble, exact Asian Handicap quarter-line
 * settlement EV calculator, Brier Skill Score (BSS), dutching optimizer, and
 * mathematical market coherence auditing.
 *
 * Pure deterministic math — zero external side effects, Node 22 strip-types compatible.
 */

import type { MarketProbability } from "./football.ts";

export type ProbTriple = { home: number; draw: number; away: number };

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

function normalizeTriple(t: ProbTriple): ProbTriple {
  const h = Math.max(1e-6, clamp01(t.home));
  const d = Math.max(1e-6, clamp01(t.draw));
  const a = Math.max(1e-6, clamp01(t.away));
  const s = h + d + a;
  return { home: h / s, draw: d / s, away: a / s };
}

/** Shannon entropy of a 1X2 probability triple normalized to [0, 1]. */
export function normalizedTripleEntropy(triple: ProbTriple): number {
  const p = normalizeTriple(triple);
  const raw = -(p.home * Math.log(p.home) + p.draw * Math.log(p.draw) + p.away * Math.log(p.away));
  return Math.max(0, Math.min(1, raw / Math.log(3)));
}

/** Total Variation Distance (0 = identical, 1 = completely disjoint). */
export function totalVariationDistance(a: ProbTriple, b: ProbTriple): number {
  const p = normalizeTriple(a);
  const q = normalizeTriple(b);
  return 0.5 * (Math.abs(p.home - q.home) + Math.abs(p.draw - q.draw) + Math.abs(p.away - q.away));
}

export type EnsembleSourceInput = {
  id: string;
  probabilities: ProbTriple;
  /** Weight prior (> 0), typically derived from reliability/effective sample size. */
  baseWeight: number;
  /** Optional historical Brier Skill Score vs market/baseline (-1..1). */
  brierSkillScore?: number | null;
  /** Effective sample size used for shrinkage (0..N). */
  sampleSize?: number | null;
};

export type AdaptiveEnsembleResult = {
  probabilities: ProbTriple;
  weights: Record<string, number>;
  entropy: number;
  disagreementTvd: number;
  maxSideSpread: number;
  dominantSource: string;
  vetoReason: string | null;
};

/**
 * Combines independent probability sources via precision-weighted logarithmic
 * opinion pooling with sample-size shrinkage and automatic divergence veto.
 */
export function computeAdaptiveEnsemble(
  sources: EnsembleSourceInput[],
  options: { maxDivergenceTvd?: number; maxSideSpread?: number } = {}
): AdaptiveEnsembleResult {
  const valid = sources.filter(
    (s) =>
      Number.isFinite(s.baseWeight) &&
      s.baseWeight > 0 &&
      Number.isFinite(s.probabilities.home) &&
      Number.isFinite(s.probabilities.draw) &&
      Number.isFinite(s.probabilities.away)
  );
  if (!valid.length) {
    throw new RangeError("computeAdaptiveEnsemble requer pelo menos uma fonte válida.");
  }

  const rawWeights = valid.map((s) => {
    const sampleFactor =
      typeof s.sampleSize === "number" && Number.isFinite(s.sampleSize) && s.sampleSize >= 0
        ? Math.max(0.2, Math.min(1, s.sampleSize / (s.sampleSize + 10)))
        : 1;
    const bssFactor =
      typeof s.brierSkillScore === "number" && Number.isFinite(s.brierSkillScore)
        ? Math.max(0.35, Math.min(1.6, 1 + s.brierSkillScore * 1.4))
        : 1;
    return s.baseWeight * sampleFactor * bssFactor;
  });

  const weightSum = rawWeights.reduce((acc, w) => acc + w, 0) || 1;
  const weights: Record<string, number> = {};
  let logH = 0,
    logD = 0,
    logA = 0;
  let dominantSource = valid[0].id;
  let bestWeight = -1;

  valid.forEach((s, idx) => {
    const w = rawWeights[idx] / weightSum;
    weights[s.id] = +w.toFixed(4);
    const p = normalizeTriple(s.probabilities);
    logH += w * Math.log(p.home);
    logD += w * Math.log(p.draw);
    logA += w * Math.log(p.away);
    if (w > bestWeight) {
      bestWeight = w;
      dominantSource = s.id;
    }
  });

  const eH = Math.exp(logH),
    eD = Math.exp(logD),
    eA = Math.exp(logA);
  const sum = eH + eD + eA;
  const probabilities: ProbTriple = {
    home: eH / sum,
    draw: eD / sum,
    away: eA / sum,
  };

  let maxTvd = 0;
  let maxSideSpread = 0;
  for (let i = 0; i < valid.length; i++) {
    const pi = normalizeTriple(valid[i].probabilities);
    for (let j = i + 1; j < valid.length; j++) {
      const pj = normalizeTriple(valid[j].probabilities);
      maxTvd = Math.max(maxTvd, totalVariationDistance(pi, pj));
      maxSideSpread = Math.max(
        maxSideSpread,
        Math.abs(pi.home - pj.home),
        Math.abs(pi.draw - pj.draw),
        Math.abs(pi.away - pj.away)
      );
    }
  }

  const maxAllowedTvd = options.maxDivergenceTvd ?? 0.14;
  const maxAllowedSpread = options.maxSideSpread ?? 0.15;
  const vetoReason =
    maxTvd > maxAllowedTvd
      ? `Divergência elevada entre fontes (TVD ${(maxTvd * 100).toFixed(1)}% > ${(maxAllowedTvd * 100).toFixed(0)}%) — verificar onzes/baixas.`
      : maxSideSpread > maxAllowedSpread
        ? `Desvio excessivo num resultado (${(maxSideSpread * 100).toFixed(1)} pp) — reduzir exposição.`
        : null;

  return {
    probabilities,
    weights,
    entropy: +normalizedTripleEntropy(probabilities).toFixed(4),
    disagreementTvd: +maxTvd.toFixed(4),
    maxSideSpread: +maxSideSpread.toFixed(4),
    dominantSource,
    vetoReason,
  };
}

export type QuarterAhSettlement = {
  side: "home" | "away";
  line: number;
  odds: number;
  winPct: number;
  halfWinPct: number;
  pushPct: number;
  halfLossPct: number;
  lossPct: number;
  /** Effective fair decimal odds ignoring push stake return. */
  fairOdds: number | null;
  /** Expected value per 1 unit staked (e.g., +0.04 = +4.0% EV). */
  expectedValue: number;
};

function settleSingleAhDiff(diff: number, line: number): "win" | "push" | "loss" {
  const adjusted = diff + line;
  if (adjusted > 1e-9) return "win";
  if (adjusted < -1e-9) return "loss";
  return "push";
}

/**
 * Computes exact Asian Handicap settlement probabilities & EV for integer, half,
 * and quarter lines (e.g. -1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0, +0.25, +0.5...).
 */
export function evaluateQuarterAsianHandicap(
  matrix: number[][],
  side: "home" | "away",
  line: number,
  decimalOdds: number
): QuarterAhSettlement {
  if (!Number.isFinite(line) || line < -5 || line > 5) {
    throw new RangeError("Linha de Handicap Asiático inválida.");
  }
  if (!Number.isFinite(decimalOdds) || decimalOdds <= 1) {
    throw new RangeError("Odd decimal inválida.");
  }
  // Quarter lines split stake 50/50 between nearest lower/upper half/integer lines
  const remainder = Math.abs(line * 4) % 2;
  const isQuarter = Math.abs(remainder - 1) < 1e-6;
  const lineA = isQuarter ? Math.floor(line * 2) / 2 : line;
  const lineB = isQuarter ? Math.ceil(line * 2) / 2 : line;

  let win = 0,
    halfWin = 0,
    push = 0,
    halfLoss = 0,
    loss = 0,
    total = 0;

  matrix.forEach((row, h) =>
    row.forEach((p, a) => {
      if (!Number.isFinite(p) || p <= 0) return;
      total += p;
      const diff = side === "home" ? h - a : a - h;
      const rA = settleSingleAhDiff(diff, lineA);
      const rB = settleSingleAhDiff(diff, lineB);
      if (rA === "win" && rB === "win") win += p;
      else if ((rA === "win" && rB === "push") || (rA === "push" && rB === "win")) halfWin += p;
      else if ((rA === "loss" && rB === "push") || (rA === "push" && rB === "loss")) halfLoss += p;
      else if (rA === "loss" && rB === "loss") loss += p;
      else push += p;
    })
  );

  const norm = total > 0 ? total : 1;
  const wP = win / norm,
    hwP = halfWin / norm,
    pP = push / norm,
    hlP = halfLoss / norm,
    lP = loss / norm;

  const profit = decimalOdds - 1;
  const ev =
    wP * profit +
    hwP * (0.5 * profit) +
    pP * 0 +
    hlP * -0.5 +
    lP * -1;

  // Break-even odd solving EV = 0: (wP + 0.5*hwP)*(O-1) = 0.5*hlP + lP
  const effWin = wP + 0.5 * hwP;
  const effLoss = lP + 0.5 * hlP;
  const fairOdds = effWin > 1e-6 ? +(1 + effLoss / effWin).toFixed(3) : null;

  return {
    side,
    line,
    odds: decimalOdds,
    winPct: +wP.toFixed(4),
    halfWinPct: +hwP.toFixed(4),
    pushPct: +pP.toFixed(4),
    halfLossPct: +hlP.toFixed(4),
    lossPct: +lP.toFixed(4),
    fairOdds,
    expectedValue: +ev.toFixed(4),
  };
}

/**
 * Exact multi-class Brier Skill Score (BSS) against a reference baseline.
 * BSS > 0 means the model improves over the reference; BSS < 0 means worse.
 */
export function computeBrierSkillScore(
  samples: Array<{ probabilities: ProbTriple; outcome: "home" | "draw" | "away" }>,
  referenceTriple: ProbTriple = { home: 0.45, draw: 0.27, away: 0.28 }
): { brier: number | null; referenceBrier: number | null; bss: number | null; count: number } {
  if (!samples.length) return { brier: null, referenceBrier: null, bss: null, count: 0 };
  const ref = normalizeTriple(referenceTriple);
  let bSum = 0,
    rSum = 0;

  for (const s of samples) {
    const p = normalizeTriple(s.probabilities);
    const tH = s.outcome === "home" ? 1 : 0;
    const tD = s.outcome === "draw" ? 1 : 0;
    const tA = s.outcome === "away" ? 1 : 0;
    bSum += (p.home - tH) ** 2 + (p.draw - tD) ** 2 + (p.away - tA) ** 2;
    rSum += (ref.home - tH) ** 2 + (ref.draw - tD) ** 2 + (ref.away - tA) ** 2;
  }

  const brier = bSum / samples.length;
  const referenceBrier = rSum / samples.length;
  const bss = referenceBrier > 1e-9 ? 1 - brier / referenceBrier : 0;
  return {
    brier: +brier.toFixed(4),
    referenceBrier: +referenceBrier.toFixed(4),
    bss: +bss.toFixed(4),
    count: samples.length,
  };
}

export type DutchingLeg = { id: string; label: string; odds: number; probability?: number };
export type DutchingPlan = {
  totalStake: number;
  combinedFairOdds: number;
  impliedCoverageSum: number;
  guaranteedReturn: number;
  guaranteedProfit: number;
  expectedValue: number | null;
  stakes: Array<{ id: string; label: string; odds: number; stake: number; potentialReturn: number }>;
};

/** Equal-profit dutching stake calculator for mutually exclusive selections. */
export function computeDutchingPlan(legs: DutchingLeg[], totalStake: number): DutchingPlan {
  if (!legs.length || !Number.isFinite(totalStake) || totalStake <= 0) {
    throw new RangeError("computeDutchingPlan requer seleções válidas e stake positiva.");
  }
  const valid = legs.filter((l) => Number.isFinite(l.odds) && l.odds > 1);
  if (!valid.length) {
    throw new RangeError("Todas as odds de dutching devem ser superiores a 1.00.");
  }
  const invSum = valid.reduce((acc, l) => acc + 1 / l.odds, 0);
  const guaranteedReturn = totalStake / invSum;
  const stakes = valid.map((l) => {
    const raw = (totalStake * (1 / l.odds)) / invSum;
    const stake = Math.round(raw * 100) / 100;
    return {
      id: l.id,
      label: l.label,
      odds: l.odds,
      stake,
      potentialReturn: +(stake * l.odds).toFixed(2),
    };
  });
  const allHaveProb = valid.every((l) => typeof l.probability === "number" && Number.isFinite(l.probability));
  const combinedProb = allHaveProb
    ? valid.reduce((acc, l) => acc + (l.probability ?? 0), 0)
    : null;
  const expectedValue =
    combinedProb !== null ? +(combinedProb * guaranteedReturn - totalStake).toFixed(2) : null;

  return {
    totalStake: +totalStake.toFixed(2),
    combinedFairOdds: +(1 / invSum).toFixed(3),
    impliedCoverageSum: +invSum.toFixed(4),
    guaranteedReturn: +guaranteedReturn.toFixed(2),
    guaranteedProfit: +(guaranteedReturn - totalStake).toFixed(2),
    expectedValue,
    stakes,
  };
}

export type MarketCoherenceReport = {
  coherent: boolean;
  checkedCount: number;
  violations: string[];
};

/** Validates mathematical coherence invariants across calculated football markets. */
export function auditMarketCoherence(markets: MarketProbability[], tolerance = 0.005): MarketCoherenceReport {
  const byName = new Map(markets.map((m) => [m.name, m.probability]));
  const violations: string[] = [];
  let checked = 0;

  const checkEq = (label: string, a: number | undefined, b: number | undefined) => {
    if (a === undefined || b === undefined) return;
    checked++;
    if (Math.abs(a - b) > tolerance) {
      violations.push(`${label}: ${a.toFixed(4)} vs ${b.toFixed(4)}`);
    }
  };

  const p1 = byName.get("1"),
    pX = byName.get("X"),
    p2 = byName.get("2");
  if (p1 !== undefined && pX !== undefined && p2 !== undefined) {
    checkEq("1+X+2=1", p1 + pX + p2, 1);
    checkEq("1X=1+X", byName.get("1X"), p1 + pX);
    checkEq("X2=X+2", byName.get("X2"), pX + p2);
    checkEq("12=1+2", byName.get("12"), p1 + p2);
    if (p1 + p2 > 1e-6) {
      checkEq("DNB Casa", byName.get("DNB Casa"), p1 / (p1 + p2));
      checkEq("DNB Fora", byName.get("DNB Fora"), p2 / (p1 + p2));
    }
  }

  for (const line of ["0,5", "1,5", "2,5", "3,5", "4,5", "5,5"]) {
    const o = byName.get(`Over ${line}`);
    const u = byName.get(`Under ${line}`);
    if (o !== undefined && u !== undefined) checkEq(`Over+Under ${line}`, o + u, 1);
  }

  const bSim = byName.get("BTTS — Sim"),
    bNao = byName.get("BTTS — Não");
  if (bSim !== undefined && bNao !== undefined) {
    checkEq("BTTS Sim+Não=1", bSim + bNao, 1);
    const o15 = byName.get("Over 1,5");
    if (o15 !== undefined) {
      checked++;
      if (bSim > o15 + tolerance) {
        violations.push(`BTTS (${bSim.toFixed(4)}) > Over 1,5 (${o15.toFixed(4)})`);
      }
    }
  }

  const odd = byName.get("Ímpar"),
    even = byName.get("Par");
  if (odd !== undefined && even !== undefined) checkEq("Ímpar+Par=1", odd + even, 1);

  return { coherent: violations.length === 0, checkedCount: checked, violations };
}

export type BetclicEdgeVerdict = {
  side: "home" | "draw" | "away";
  odds: number;
  modelProb: number;
  fairOdds: number;
  edge: number;
  expectedValue: number;
  recommendedLine: "1X2" | "DNB" | "AH -0.25" | "EVITAR";
  reason: string;
};

/**
 * Concise pro-tipster edge verdict recommending whether to take 1X2 straight,
 * protect against high draw probability via DNB / AH -0.25, or pass.
 */
export function computeBetclicEdgeSummary(
  model: ProbTriple,
  side: "home" | "draw" | "away",
  decimalOdds: number,
  options: { minEdge?: number; marketFairProb?: number } = {}
): BetclicEdgeVerdict {
  const m = normalizeTriple(model);
  const prob = m[side];
  const minEdge = options.minEdge ?? 0.03;
  const fairOdds = +(1 / Math.max(1e-6, prob)).toFixed(2);
  const implied = 1 / Math.max(1.01, decimalOdds);
  const edge = +(prob - (options.marketFairProb ?? implied)).toFixed(4);
  const ev = +(prob * decimalOdds - 1).toFixed(4);

  if (ev <= 0 || edge < minEdge) {
    return {
      side,
      odds: decimalOdds,
      modelProb: +prob.toFixed(4),
      fairOdds,
      edge,
      expectedValue: ev,
      recommendedLine: "EVITAR",
      reason: `Edge ${(edge * 100).toFixed(1)}% / EV ${(ev * 100).toFixed(1)}% abaixo do mínimo exigido.`,
    };
  }

  if (side !== "draw" && m.draw >= 0.29) {
    return {
      side,
      odds: decimalOdds,
      modelProb: +prob.toFixed(4),
      fairOdds,
      edge,
      expectedValue: ev,
      recommendedLine: m.draw >= 0.32 ? "DNB" : "AH -0.25",
      reason: `Valor positivo (+${(ev * 100).toFixed(1)}% EV) com risco de empate alto (${(m.draw * 100).toFixed(1)}%) — preferir proteção.`,
    };
  }

  return {
    side,
    odds: decimalOdds,
    modelProb: +prob.toFixed(4),
    fairOdds,
    edge,
    expectedValue: ev,
    recommendedLine: "1X2",
    reason: `Edge limpo (+${(edge * 100).toFixed(1)} pp) e EV positivo (+${(ev * 100).toFixed(1)}%) no mercado direto.`,
  };
}
