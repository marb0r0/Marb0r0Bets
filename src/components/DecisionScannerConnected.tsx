import { useEffect, useMemo, useState } from "react";
import type { Board, MatchView } from "../lib/football";
import { runAgentsForBoard, type MatchAgentContext } from "../lib/agent-engine";
import type { AgentLearningState } from "../lib/agent-learning";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import {
  calculateForecastMetrics,
  getMarketDegradationAlerts,
} from "../lib/calibration";
import { collectLineAlerts } from "../lib/line-alerts";
import type { ClosingLineItem } from "../lib/server-sync";
import DecisionScanner from "./DecisionScanner";
import type { ForecastRecord, SlipPick } from "../types";

type Props = {
  matches: MatchView[];
  records: ForecastRecord[];
  board: Board | null;
  agentContexts: Record<string, MatchAgentContext | null>;
  agentLearningState?: AgentLearningState | null;
  closingLines?: Record<string, ClosingLineItem>;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  onInspectMatch?: (matchId: string) => void;
};

/** Wrapper: family-weighted consensusMap (0–1) + calibration + lineAlerts + agentContexts → DecisionScanner */
export default function DecisionScannerConnected({
  matches,
  records,
  board,
  agentContexts,
  agentLearningState,
  closingLines,
  slip,
  togglePick,
  onInspectMatch,
}: Props) {
  const [stateTick, setStateTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setStateTick((t) => t + 1);
    window.addEventListener("marb0ro:state-updated", sync);
    window.addEventListener("marb0ro:hydrated", sync);
    return () => {
      window.removeEventListener("marb0ro:state-updated", sync);
      window.removeEventListener("marb0ro:hydrated", sync);
    };
  }, []);

  const familyReliability = useMemo(() => {
    if (typeof window === "undefined") return {} as Record<string, number>;
    return buildFamilyReliabilityMap(window.localStorage);
  }, [stateTick]);

  const calibrationSnapshot = useMemo(() => {
    const metrics = calculateForecastMetrics(records);
    const alerts = getMarketDegradationAlerts(records, { windowSize: 30, minimumSample: 20 });
    return {
      observations: metrics.observations,
      brier: metrics.brier,
      logLoss: metrics.logLoss,
      degradedMarkets: alerts
        .filter((a) => a.degraded)
        .map((a) => `${a.league} (${a.market})`),
    };
  }, [records]);

  const familyWeights = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(familyReliability).map(([k, v]) => [k, Number((0.6 + v * 0.8).toFixed(3))])
      ),
    [familyReliability]
  );

  const consensusMap = useMemo(() => {
    const reports = runAgentsForBoard(matches, agentContexts, calibrationSnapshot, {
      familyWeights,
      learningState: agentLearningState,
    });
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
  }, [matches, agentContexts, calibrationSnapshot, familyReliability, familyWeights, agentLearningState]);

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
      agentLearningState={agentLearningState}
      closingLines={closingLines}
      slip={slip}
      togglePick={togglePick}
      onInspectMatch={onInspectMatch}
    />
  );
}
