// Pure sport-specific experimental models (Tennis, NBA, CS2).
// ALL recommendations remain strictly LOCKED until walk-forward proof meets n>=100
// AND Brier/LogLoss outperform the margin-free market.

import { hasValidMultiSportEvidence, type WalkForwardEvidence } from "./multi-sport-gates.ts";

export interface ModelEstimate {
  sport: "tennis" | "basketball" | "esports";
  homeWinProb: number;
  eligibleForRecommendations: boolean;
  lockReason: string | null;
}

function clampProb(p: number): number {
  return Math.min(0.98, Math.max(0.02, p));
}

function logisticElo(eloDiff: number, scale = 400): number {
  return 1 / (1 + Math.pow(10, -eloDiff / scale));
}

function lockStatus(ev?: WalkForwardEvidence | null): { eligible: boolean; reason: string | null } {
  if (hasValidMultiSportEvidence(ev)) return { eligible: true, reason: null };
  return {
    eligible: false,
    reason: "Bloqueado (P0): requer validação walk-forward com n≥100 e Brier/LogLoss superiores ao mercado sem margem.",
  };
}

/** Tennis: surface Elo blended with hold/break serve efficiency, mapped to BO3 or BO5. */
export function estimateTennisMatch(input: {
  playerASurfaceElo: number;
  playerBSurfaceElo: number;
  playerAHoldPct?: number | null;
  playerBHoldPct?: number | null;
  playerAFatiguePenalty?: number | null;
  bestOf?: 3 | 5;
  walkForwardEvidence?: WalkForwardEvidence | null;
}): ModelEstimate {
  const eloProb = logisticElo(input.playerASurfaceElo - input.playerBSurfaceElo);
  let setProb = eloProb;
  if (
    typeof input.playerAHoldPct === "number" &&
    typeof input.playerBHoldPct === "number" &&
    Number.isFinite(input.playerAHoldPct) &&
    Number.isFinite(input.playerBHoldPct)
  ) {
    const holdDiff = input.playerAHoldPct - input.playerBHoldPct;
    const holdProb = 1 / (1 + Math.exp(-holdDiff * 9));
    setProb = 0.65 * eloProb + 0.35 * holdProb;
  }
  const fatigue = typeof input.playerAFatiguePenalty === "number" ? input.playerAFatiguePenalty : 0;
  const p = clampProb(setProb - Math.min(0.12, Math.max(-0.12, fatigue)));
  const q = 1 - p;
  const matchProb =
    input.bestOf === 5
      ? p * p * p * (1 + 3 * q + 6 * q * q)
      : p * p * (1 + 2 * q);
  const lock = lockStatus(input.walkForwardEvidence);
  return {
    sport: "tennis",
    homeWinProb: Number(clampProb(matchProb).toFixed(4)),
    eligibleForRecommendations: lock.eligible,
    lockReason: lock.reason,
  };
}

/** NBA: net offensive/defensive rating scaled by pace + home court + rest delta. */
export function estimateNbaMatch(input: {
  homeNetRating: number;
  awayNetRating: number;
  pace?: number;
  homeCourtPoints?: number;
  restAdvantageDays?: number;
  walkForwardEvidence?: WalkForwardEvidence | null;
}): ModelEstimate {
  const pace = typeof input.pace === "number" && input.pace > 70 ? input.pace : 100;
  const hca = input.homeCourtPoints ?? 2.6;
  const restAdj = Math.max(-2.5, Math.min(2.5, (input.restAdvantageDays ?? 0) * 0.7));
  const expectedMargin = ((input.homeNetRating - input.awayNetRating) * pace) / 100 + hca + restAdj;
  // Standard NBA margin sigma ~11.5 pts
  const z = expectedMargin / 11.5;
  const prob = 1 / (1 + Math.exp(-1.702 * z));
  const lock = lockStatus(input.walkForwardEvidence);
  return {
    sport: "basketball",
    homeWinProb: Number(clampProb(prob).toFixed(4)),
    eligibleForRecommendations: lock.eligible,
    lockReason: lock.reason,
  };
}

/** CS2: map-pool Elo ratings aggregated to BO1 / BO3 / BO5 series probability. */
export function estimateCs2Series(input: {
  mapEloDiffs: number[];
  bestOf: 1 | 3 | 5;
  walkForwardEvidence?: WalkForwardEvidence | null;
}): ModelEstimate {
  const maps = input.mapEloDiffs.length ? input.mapEloDiffs : [0];
  const avgDiff = maps.reduce((s, d) => s + (Number.isFinite(d) ? d : 0), 0) / maps.length;
  const p = clampProb(logisticElo(avgDiff));
  const q = 1 - p;
  let seriesProb = p;
  if (input.bestOf === 3) seriesProb = p * p * (1 + 2 * q);
  else if (input.bestOf === 5) seriesProb = p * p * p * (1 + 3 * q + 6 * q * q);
  const lock = lockStatus(input.walkForwardEvidence);
  return {
    sport: "esports",
    homeWinProb: Number(clampProb(seriesProb).toFixed(4)),
    eligibleForRecommendations: lock.eligible,
    lockReason: lock.reason,
  };
}
