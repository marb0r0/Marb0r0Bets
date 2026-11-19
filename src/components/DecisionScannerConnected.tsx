import { useMemo } from "react";
import type { Board, MatchView } from "../lib/football";
import { runAgentsForBoard, type MatchAgentContext } from "../lib/agent-engine";
import { collectLineAlerts } from "../lib/line-alerts";
import DecisionScanner from "./DecisionScanner";
import type { HistoricalMarketRecord } from "../lib/decision-engine";

type Props = {
  matches: MatchView[];
  records: HistoricalMarketRecord[];
  board: Board | null;
  agentContexts: Record<string, MatchAgentContext | null>;
};

/**
 * Wrapper que calcula consensusMap (0–1) e lineAlerts a partir dos agentes
 * e do contexto ESPN, e injeta no DecisionScanner.
 */
export default function DecisionScannerConnected({
  matches,
  records,
  board,
  agentContexts,
}: Props) {
  const consensusMap = useMemo(() => {
    const reports = runAgentsForBoard(matches, agentContexts);
    const map: Record<string, number> = {};
    for (const r of reports) {
      const pct = r.agentConsensus?.consensusPct;
      if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
        // agent-engine: 0–100 → tipster/decision-engine: 0–1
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
    />
  );
}
