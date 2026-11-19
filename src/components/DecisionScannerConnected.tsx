import { useMemo } from "react";
import type { Board, MatchView } from "../lib/football";
import { runAgentsForBoard, type MatchAgentContext } from "../lib/agent-engine";
import { collectLineAlerts } from "../lib/line-alerts";
import type { ClosingLineItem } from "../lib/server-sync";
import DecisionScanner from "./DecisionScanner";
import type { HistoricalMarketRecord } from "../lib/decision-engine";

type Props = {
  matches: MatchView[];
  records: HistoricalMarketRecord[];
  board: Board | null;
  agentContexts: Record<string, MatchAgentContext | null>;
  closingLines?: Record<string, ClosingLineItem>;
  onInspectMatch?: (matchId: string) => void;
};

/** Wrapper: consensusMap (0–1) + lineAlerts + agentContexts → DecisionScanner */
export default function DecisionScannerConnected({
  matches,
  records,
  board,
  agentContexts,
  closingLines,
  onInspectMatch,
}: Props) {
  const consensusMap = useMemo(() => {
    const reports = runAgentsForBoard(matches, agentContexts);
    const map: Record<string, number> = {};
    for (const r of reports) {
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
        const cl = closingLines?.[m.id];
        return {
          matchId: m.id,
          match: `${m.home} vs ${m.away}`,
          openHomeOdds: lm?.openHomeOdds ?? cl?.openOdds?.home ?? null,
          closeHomeOdds: lm?.closeHomeOdds ?? cl?.closingOdds?.home ?? m.odds?.home ?? null,
          openDrawOdds: lm?.openDrawOdds ?? cl?.openOdds?.draw ?? null,
          closeDrawOdds: lm?.closeDrawOdds ?? cl?.closingOdds?.draw ?? m.odds?.draw ?? null,
          openAwayOdds: lm?.openAwayOdds ?? cl?.openOdds?.away ?? null,
          closeAwayOdds: lm?.closeAwayOdds ?? cl?.closingOdds?.away ?? m.odds?.away ?? null,
        };
      });
    return collectLineAlerts(inputs);
  }, [matches, agentContexts, closingLines]);

  return (
    <DecisionScanner
      matches={matches}
      records={records}
      board={board}
      consensusMap={consensusMap}
      lineAlerts={lineAlerts}
      agentContexts={agentContexts}
      closingLines={closingLines}
      onInspectMatch={onInspectMatch}
    />
  );
}
