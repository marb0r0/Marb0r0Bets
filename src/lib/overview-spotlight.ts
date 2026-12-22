import type { MatchView } from "./football";
import type {
  MatchAgentReport,
  RankedLiveOpportunityItem,
  RankedPreMatchOpportunityItem,
} from "./agent-engine";
import type { SupervisorResult } from "./supervisor";

export type OverviewSpotlight = {
  kind: "live" | "verdict" | "consensus" | "multimarket";
  tag: string;
  matchId: string;
  matchLabel: string;
  league: string;
  kickoffOrClock: string;
  headline: string;
  thesis: string;
  probability: number;
  odds: number | null;
  fairOdds: number | null;
  ev: number | null;
  reliabilityScore: number;
  slipCandidate: {
    id: string;
    matchId: string;
    match: string;
    league: string;
    market: string;
    selection: string;
    odds: number;
    probability: number;
  } | null;
};

export function selectOverviewSpotlight(params: {
  topLive: RankedLiveOpportunityItem[];
  actionableVerdicts: Array<{
    report: MatchAgentReport;
    supervisor: SupervisorResult;
    match?: MatchView;
  }>;
  consensus75: Array<{
    report: MatchAgentReport;
    supervisor: SupervisorResult;
    match?: MatchView;
  }>;
  topPreMultiMarket: RankedPreMatchOpportunityItem[];
}): OverviewSpotlight | null {
  const { topLive, actionableVerdicts, consensus75, topPreMultiMarket } = params;

  const bestBetVerdict = actionableVerdicts.find(
    (v) => v.report.recommendation.action === "apostar" && v.match
  );
  if (bestBetVerdict && bestBetVerdict.match) {
    const rec = bestBetVerdict.report.recommendation;
    const m = bestBetVerdict.match;
    const prob = rec.modelProbability ?? 0.5;
    const fairOdds = prob > 0.02 ? +(1 / prob).toFixed(2) : null;
    const canSlip = Boolean(
      rec.targetOutcome && rec.targetPick && rec.targetSelection && rec.targetOdds
    );
    return {
      kind: "verdict",
      tag: "Principal +EV Pré-Jogo",
      matchId: m.id,
      matchLabel: bestBetVerdict.report.match,
      league: bestBetVerdict.report.league,
      kickoffOrClock: new Date(bestBetVerdict.report.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
        hour: "2-digit",
        minute: "2-digit",
      }),
      headline: rec.headline,
      thesis: rec.reasons[0] ?? bestBetVerdict.report.agentConsensus.summary,
      probability: prob,
      odds: rec.targetOdds,
      fairOdds,
      ev: rec.expectedValue,
      reliabilityScore: bestBetVerdict.report.reliabilityScore,
      slipCandidate: canSlip
        ? {
            id: `${m.id}:${rec.targetOutcome}`,
            matchId: m.id,
            match: bestBetVerdict.report.match,
            league: bestBetVerdict.report.league,
            market: rec.targetPick!,
            selection: rec.targetSelection!,
            odds: rec.targetOdds!,
            probability: prob,
          }
        : null,
    };
  }

  const bestLive = topLive.find((item) => item.report.reliabilityScore >= 58) ?? topLive[0];
  if (bestLive) {
    const pick = bestLive.bestPick;
    return {
      kind: "live",
      tag: "Estudo Live Prioritário",
      matchId: bestLive.match.id,
      matchLabel: `${bestLive.match.home} ${bestLive.match.homeScore ?? 0}–${bestLive.match.awayScore ?? 0} ${bestLive.match.away}`,
      league: bestLive.match.league,
      kickoffOrClock: bestLive.match.detail || `Min ${bestLive.report.minute ?? "Live"}`,
      headline: `${pick.market} — ${pick.selection}`,
      thesis: pick.thesis,
      probability: pick.probability,
      odds: null,
      fairOdds: pick.fairOdds,
      ev: null,
      reliabilityScore: bestLive.report.reliabilityScore,
      slipCandidate: null,
    };
  }

  const bestPre = topPreMultiMarket[0];
  if (bestPre && bestPre.match) {
    const pick = bestPre.bestPick;
    return {
      kind: "multimarket",
      tag: `Top Multi-Mercado · ${pick.category}`,
      matchId: bestPre.match.id,
      matchLabel: bestPre.report.match,
      league: bestPre.report.league,
      kickoffOrClock: new Date(bestPre.report.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
        hour: "2-digit",
        minute: "2-digit",
      }),
      headline: `${pick.market} — ${pick.selection}`,
      thesis: pick.thesis,
      probability: pick.probability,
      odds: pick.bookOdds,
      fairOdds: pick.fairOdds,
      ev: pick.expectedValue,
      reliabilityScore: bestPre.report.reliabilityScore,
      slipCandidate:
        pick.bookOdds !== null
          ? {
              id: `${bestPre.match.id}:pre:${pick.id}`,
              matchId: bestPre.match.id,
              match: bestPre.report.match,
              league: bestPre.report.league,
              market: pick.market,
              selection: pick.selection,
              odds: pick.bookOdds,
              probability: pick.probability,
            }
          : null,
    };
  }

  const bestCons = consensus75[0];
  if (bestCons) {
    const ac = bestCons.report.agentConsensus;
    const key = ac.topOutcome === "1" ? "home" : ac.topOutcome === "X" ? "draw" : "away";
    const prob = bestCons.report.probabilities ? bestCons.report.probabilities[key] : ac.consensusPct / 100;
    const bookOdds = bestCons.match?.odds ? bestCons.match.odds[key] : null;
    const fairOdds = prob > 0.02 ? +(1 / prob).toFixed(2) : null;
    return {
      kind: "consensus",
      tag: `Consenso ${ac.consensusPct.toFixed(0)}% Agentes`,
      matchId: bestCons.report.matchId,
      matchLabel: bestCons.report.match,
      league: bestCons.report.league,
      kickoffOrClock: new Date(bestCons.report.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
        hour: "2-digit",
        minute: "2-digit",
      }),
      headline:
        ac.topOutcome === "X"
          ? "Empate (X)"
          : `${ac.topSelection ?? ac.topOutcome} (${ac.topOutcome})`,
      thesis: bestCons.report.recommendation.reasons[0] ?? ac.summary,
      probability: prob,
      odds: bookOdds,
      fairOdds,
      ev: bookOdds !== null ? prob * bookOdds - 1 : null,
      reliabilityScore: bestCons.report.reliabilityScore,
      slipCandidate:
        bestCons.match && bookOdds !== null && ac.topOutcome && ac.topSelection
          ? {
              id: `${bestCons.match.id}:${ac.topOutcome}`,
              matchId: bestCons.match.id,
              match: bestCons.report.match,
              league: bestCons.report.league,
              market: `${ac.topOutcome} · ${ac.topSelection}`,
              selection: ac.topSelection,
              odds: bookOdds,
              probability: prob,
            }
          : null,
    };
  }

  return null;
}
