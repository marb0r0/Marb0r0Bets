import { calibrateProbability } from "./agent-evolution.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";
import {
  buildScoreMatrix,
  evaluateSameMatchCombination,
  type CanonicalMarketKey,
} from "./market-dependency.ts";
import { computeStakePct, TIPSTER_STRICT, type TipsterConfig } from "./tipster-engine.ts";
import { MODEL_EVIDENCE } from "./model-evidence.ts";
import type { SlipPick } from "../types.ts";

export type CorrelationWarning = {
  type: "same-match" | "same-league";
  severity: "high" | "medium";
  label: string;
  count: number;
};

export type ResolvedSlipLeg = {
  pick: SlipPick;
  probability: number | null;
  fairOdds: number | null;
  impliedProb: number;
  singleEv: number | null;
};

export type ParlayEvaluation = {
  legCount: number;
  knownProbabilityCount: number;
  allProbabilitiesKnown: boolean;
  legs: ResolvedSlipLeg[];
  totalBookOdds: number;
  rawJointProb: number | null;
  adjustedJointProb: number | null;
  correlationScale: number;
  fairParlayOdds: number | null;
  parlayEv: number | null;
  parlayEdgePp: number | null;
  suggestedPct: number;
  suggestedEuro: number;
  kellyModeLabel: "¼-Kelly" | "⅛-Kelly (Múltipla)";
  warnings: CorrelationWarning[];
};

function extractSideKey(pick: SlipPick): "1" | "X" | "2" | null {
  const headToken = pick.market.trim().split(/[\s·]+/)[0]?.toUpperCase() ?? "";
  if (headToken === "1" || headToken === "X" || headToken === "2") return headToken;
  if (pick.id.endsWith(":1")) return "1";
  if (pick.id.endsWith(":X")) return "X";
  if (pick.id.endsWith(":2")) return "2";
  return null;
}

function extractMarketNameCandidate(pick: SlipPick): string {
  const raw = pick.market.trim();
  const sepIdx = raw.indexOf("·");
  const head = (sepIdx >= 0 ? raw.slice(0, sepIdx) : raw)
    .replace(/\s*\(ESPN\)\s*$/i, "")
    .trim();
  if (head) return head;
  const parts = pick.id.split(":");
  return parts[parts.length - 1] ?? "";
}

function toCanonicalMarket(pick: SlipPick): CanonicalMarketKey | null {
  const side = extractSideKey(pick);
  if (side) return side;
  const norm = `${extractMarketNameCandidate(pick)} ${pick.selection ?? ""}`
    .toLowerCase()
    .replace(",", ".");
  if (/\b1x\b/.test(norm)) return "1X";
  if (/\bx2\b/.test(norm)) return "X2";
  if (/\b12\b/.test(norm)) return "12";
  if (/(over|mais de)\s*1\.5/.test(norm)) return "O1.5";
  if (/(under|menos de)\s*1\.5/.test(norm)) return "U1.5";
  if (/(over|mais de)\s*2\.5/.test(norm)) return "O2.5";
  if (/(under|menos de)\s*2\.5/.test(norm)) return "U2.5";
  if (/(over|mais de)\s*3\.5/.test(norm)) return "O3.5";
  if (/(under|menos de)\s*3\.5/.test(norm)) return "U3.5";
  if (/btts.*(n[aã]o|no)|ambas.*n[aã]o/.test(norm)) return "BTTS_NO";
  if (/btts.*(sim|yes)|ambas.*(marcam|sim)/.test(norm)) return "BTTS_YES";
  return null;
}

export function evaluateParlaySlip(
  picks: SlipPick[],
  matches: MatchView[],
  options?: {
    bankroll?: number;
    dailyRemaining?: number;
    storage?: Storage | null;
    config?: TipsterConfig;
    /** Se falso, não é sugerida stake. */
    modelEdgeValidated?: boolean;
  }
): ParlayEvaluation {
  const cfg = options?.config ?? TIPSTER_STRICT;
  const bankroll = options?.bankroll ?? 0;
  const modelEdgeValidated = options?.modelEdgeValidated ?? MODEL_EVIDENCE.validated;
  const dailyRemaining = options?.dailyRemaining ?? bankroll;
  const storage = options?.storage ?? null;
  const matchById = new Map(matches.map((m) => [m.id, m]));

  const legs: ResolvedSlipLeg[] = picks.map((pick) => {
    const m = matchById.get(pick.matchId);
    const side = extractSideKey(pick);
    const marketName = extractMarketNameCandidate(pick);
    const cleanFullMarket = pick.market.replace(/\s*\(ESPN\)\s*$/i, "").trim().toLowerCase();
    const matchedMarket = m?.markets?.find(
      (mk) =>
        mk.name.toLowerCase() === marketName.toLowerCase() ||
        mk.name.toLowerCase() === cleanFullMarket
    );
    let prob: number | null = null;
    let fairOdds: number | null = null;

    if (m && side) {
      const forecast = forecastProbabilities(m);
      const raw = side === "1" ? forecast.home : side === "X" ? forecast.draw : forecast.away;
      prob = storage && !m.consensus
        ? calibrateProbability(storage, m.league, side, raw).probability
        : raw;
      const fairMarket = m.consensus?.fairMarket;
      if (fairMarket) {
        const fairP =
          side === "1" ? fairMarket.home : side === "X" ? fairMarket.draw : fairMarket.away;
        if (fairP > 0.01 && fairP < 0.99) fairOdds = +(1 / fairP).toFixed(2);
      }
    } else if (
      m &&
      matchedMarket &&
      Number.isFinite(matchedMarket.probability) &&
      matchedMarket.probability > 0.01 &&
      matchedMarket.probability < 0.99
    ) {
      prob = matchedMarket.probability;
      const fairMarket = m.consensus?.fairMarket;
      if (fairMarket) {
        const upper = matchedMarket.name.toUpperCase();
        const fairDc =
          upper === "1X"
            ? fairMarket.home + fairMarket.draw
            : upper === "X2"
              ? fairMarket.draw + fairMarket.away
              : upper === "12"
                ? fairMarket.home + fairMarket.away
                : null;
        if (fairDc !== null && fairDc > 0.01 && fairDc < 0.99) {
          fairOdds = +(1 / fairDc).toFixed(2);
        }
      }
    } else if (
      typeof pick.probability === "number" &&
      Number.isFinite(pick.probability) &&
      pick.probability > 0.01 &&
      pick.probability < 0.99
    ) {
      prob = pick.probability;
    }

    if (fairOdds === null && prob !== null) {
      fairOdds = +(1 / prob).toFixed(2);
    }

    const impliedProb = pick.odds > 1 ? 1 / pick.odds : 1;
    const singleEv = prob !== null ? prob * pick.odds - 1 : null;

    return {
      pick,
      probability: prob,
      fairOdds,
      impliedProb,
      singleEv,
    };
  });

  const warnings: CorrelationWarning[] = [];
  const matchCounts = new Map<string, { label: string; count: number }>();
  const leagueCounts = new Map<string, number>();

  for (const p of picks) {
    const prevMatch = matchCounts.get(p.matchId);
    matchCounts.set(p.matchId, {
      label: p.match,
      count: (prevMatch?.count ?? 0) + 1,
    });
    if (p.league) {
      leagueCounts.set(p.league, (leagueCounts.get(p.league) ?? 0) + 1);
    }
  }

  let correlationScale = 1;
  let mutuallyExclusiveDetected = false;
  const picksByMatch = new Map<string, SlipPick[]>();
  for (const p of picks) {
    const arr = picksByMatch.get(p.matchId) ?? [];
    arr.push(p);
    picksByMatch.set(p.matchId, arr);
  }

  for (const [matchId, entry] of matchCounts.entries()) {
    if (entry.count > 1) {
      const m = matchById.get(matchId);
      const groupPicks = picksByMatch.get(matchId) ?? [];
      const canonical = groupPicks
        .map((gp) => toCanonicalMarket(gp))
        .filter((k): k is CanonicalMarketKey => k !== null);

      if (m && canonical.length >= 2 && Number.isFinite(m.homeXg) && Number.isFinite(m.awayXg)) {
        const matrix = buildScoreMatrix(m.homeXg, m.awayXg);
        const combo = evaluateSameMatchCombination(matrix, canonical);
        if (combo.mutuallyExclusive) {
          mutuallyExclusiveDetected = true;
          correlationScale = 0;
          warnings.push({
            type: "same-match",
            severity: "high",
            label: `${entry.label} (combinação mutuamente exclusiva / impossível)`,
            count: entry.count,
          });
        } else {
          const boundedRatio = Math.min(1.85, Math.max(0.25, combo.correlationRatio));
          correlationScale *= boundedRatio;
          warnings.push({
            type: "same-match",
            severity: "high",
            label: combo.warning ? `${entry.label} · ${combo.warning}` : entry.label,
            count: entry.count,
          });
        }
      } else {
        warnings.push({
          type: "same-match",
          severity: "high",
          label: entry.label,
          count: entry.count,
        });
        correlationScale *= Math.pow(0.8, entry.count - 1);
      }
    }
  }

  for (const [league, count] of leagueCounts.entries()) {
    if (count > 1) {
      warnings.push({
        type: "same-league",
        severity: "medium",
        label: league,
        count,
      });
      correlationScale *= Math.pow(0.97, count - 1);
    }
  }

  const totalBookOdds = picks.reduce((acc, p) => acc * (p.odds > 1 ? p.odds : 1), 1);
  const knownLegs = legs.filter((l) => l.probability !== null);
  const allProbabilitiesKnown = picks.length > 0 && knownLegs.length === picks.length;

  let rawJointProb: number | null = null;
  let adjustedJointProb: number | null = null;
  let fairParlayOdds: number | null = null;
  let parlayEv: number | null = null;
  let parlayEdgePp: number | null = null;
  let suggestedPct = 0;

  if (allProbabilitiesKnown && totalBookOdds > 1) {
    rawJointProb = legs.reduce((acc, l) => acc * (l.probability ?? 1), 1);
    if (mutuallyExclusiveDetected) {
      adjustedJointProb = 0;
      fairParlayOdds = null;
      parlayEv = -1;
      parlayEdgePp = (-1 / totalBookOdds) * 100;
      suggestedPct = 0;
    } else {
      adjustedJointProb = Math.min(0.985, Math.max(0.002, rawJointProb * correlationScale));
      fairParlayOdds = +(1 / adjustedJointProb).toFixed(2);
      parlayEv = adjustedJointProb * totalBookOdds - 1;
      parlayEdgePp = (adjustedJointProb - 1 / totalBookOdds) * 100;

      const rawKellyPct = computeStakePct(adjustedJointProb, totalBookOdds, cfg, 1);
      suggestedPct =
        picks.length >= 2
          ? Math.min(cfg.maxStakePct * 0.65, rawKellyPct * 0.5)
          : rawKellyPct;
    }
  }

  if (!modelEdgeValidated) suggestedPct = 0;

  let suggestedEuro =
    bankroll > 0 && suggestedPct > 0 ? +(bankroll * suggestedPct).toFixed(2) : 0;
  if (dailyRemaining >= 0 && suggestedEuro > dailyRemaining) {
    suggestedEuro = +Math.max(0, dailyRemaining).toFixed(2);
  }

  return {
    legCount: picks.length,
    knownProbabilityCount: knownLegs.length,
    allProbabilitiesKnown,
    legs,
    totalBookOdds,
    rawJointProb,
    adjustedJointProb,
    correlationScale,
    fairParlayOdds,
    parlayEv,
    parlayEdgePp,
    suggestedPct,
    suggestedEuro,
    kellyModeLabel: picks.length >= 2 ? "⅛-Kelly (Múltipla)" : "¼-Kelly",
    warnings,
  };
}

export function formatSlipAuditText(evalResult: ParlayEvaluation, stake: number): string {
  if (!evalResult.legCount) return "";
  const lines = [
    `Marb0r0Bets · Auditoria do Boletim (${evalResult.legCount} ${evalResult.legCount === 1 ? "seleção" : "seleções"})`,
    ...evalResult.legs.map((l, idx) => {
      const pTxt = l.probability !== null ? ` · Mod ${(l.probability * 100).toFixed(1)}%` : "";
      return `${idx + 1}. ${l.pick.match} (${l.pick.league}) — ${l.pick.market} @ ${l.pick.odds.toFixed(2)}${pTxt}`;
    }),
    `Odd combinada: ${evalResult.totalBookOdds.toFixed(2)}${evalResult.fairParlayOdds ? ` (Justa modelo: @${evalResult.fairParlayOdds.toFixed(2)})` : ""}`,
  ];
  if (evalResult.adjustedJointProb !== null && evalResult.parlayEv !== null) {
    const evSign = evalResult.parlayEv >= 0 ? "+" : "";
    lines.push(
      `Prob. conjunta: ${(evalResult.adjustedJointProb * 100).toFixed(1)}% · EV: ${evSign}${(evalResult.parlayEv * 100).toFixed(1)}%`
    );
  }
  lines.push(
    `Stake definida: ${stake.toFixed(2)}€ -> Retorno potencial: ${(stake * evalResult.totalBookOdds).toFixed(2)}€`
  );
  if (evalResult.suggestedEuro > 0) {
    lines.push(`Sugestão ${evalResult.kellyModeLabel}: ${evalResult.suggestedEuro.toFixed(2)}€`);
  }
  return lines.join("\n");
}
