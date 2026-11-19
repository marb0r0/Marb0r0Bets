import { useMemo } from "react";
import type { Board, MatchView } from "../lib/football";
import { runAgentsForBoard, type MatchAgentContext } from "../lib/agent-engine";
import { collectLineAlerts } from "../lib/line-alerts";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import DecisionScanner from "./DecisionScanner";
import type { HistoricalMarketRecord } from "../lib/decision-engine";

type Props = {
  matches: MatchView[];
  records: HistoricalMarketRecord[];
  board: Board | null;
  agentContexts: Record<string, MatchAgentContext | null>;
};

/** Wrapper: consensusMap 0–1 via agent-quality v2 + fiabilidade histórica + lineAlerts */
export default function DecisionScannerConnected({
  matches,
  records,
  board,
  agentContexts,
}: Props) {
  const consensusMap = useMemo(() => {
    const familyReliability =
      typeof window !== "undefined" ? buildFamilyReliabilityMap(window.localStorage) : {};
    const reports = runAgentsForBoard(matches, agentContexts);
    const map: Record<string, number> = {};
    for (const r of reports) {
      const votes = r.agentConsensus?.votes ?? [];
      if (votes.length >= 3) {
        const refined = refineEngineConsensusPct(votes, familyReliability);
        if (refined.side && refined.consensusPct > 0) {
          map[r.matchId] = refined.consensusPct;
          continue;
        }
      }
      const pct = r.agentConsensus?.consensusPct;
      if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
        map[r.matchId] = pct > 1 ? pct / 100 : pct;
      }
    }
    return map;
  }, [matches, agentContexts]);

  const lineAlerts = useMemo(() => {
    const inputs = matches
      .filter((m) => m.phase === "pre")
      .map((m) => {
        const lm = agentContexts[m.id]?.lineMovement;
        return {
          matchId: m.id,
          match: `${m.home} vs ${m.away}`,
          openHomeOdds: lm?.openHomeOdds ?? null,
          closeHomeOdds: lm?.closeHomeOdds ?? m.odds?.home ?? null,
          openDrawOdds: lm?.openDrawOdds ?? null,
          closeDrawOdds: lm?.closeDrawOdds ?? m.odds?.draw ?? null,
          openAwayOdds: lm?.openAwayOdds ?? null,
          closeAwayOdds: lm?.closeAwayOdds ?? m.odds?.away ?? null,
        };
      });
    return collectLineAlerts(inputs);
  }, [matches, agentContexts]);

  return (
    <DecisionScanner
      matches={matches}
      records={records}
      board={board}
      consensusMap={consensusMap}
      lineAlerts={lineAlerts}
      agentContexts={agentContexts}
    />
  );
}
