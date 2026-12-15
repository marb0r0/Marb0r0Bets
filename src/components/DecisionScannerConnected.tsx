import { useEffect, useMemo, useRef, useState } from "react";
import type { Board, MatchView } from "../lib/football";
import { runAgentsForBoard, type MatchAgentContext } from "../lib/agent-engine";
import type { PrecisionMetaConsensus } from "../lib/autonomous-agents";
import type { AgentLearningState } from "../lib/agent-learning";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { buildCalibrationSnapshot } from "../lib/calibration";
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

function useStableByJson<T>(value: T): T {
  const serialized = useMemo(() => JSON.stringify(value), [value]);
  const ref = useRef<{ sig: string; val: T }>({ sig: serialized, val: value });
  if (ref.current.sig !== serialized) {
    ref.current = { sig: serialized, val: value };
  }
  return ref.current.val;
}

/** Wrapper: family-weighted consensusMap (0–1) + precisionMeta + calibration + lineAlerts + agentContexts → DecisionScanner */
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

  const rawFamilyReliability = useMemo(() => {
    if (typeof window === "undefined") return {} as Record<string, number>;
    return buildFamilyReliabilityMap(window.localStorage);
  }, [stateTick]);
  const familyReliability = useStableByJson(rawFamilyReliability);

  const calibrationSnapshot = useMemo(
    () => buildCalibrationSnapshot(records),
    [records]
  );

  const familyWeights = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(familyReliability).map(([k, v]) => [k, Number((0.6 + v * 0.8).toFixed(3))])
      ),
    [familyReliability]
  );

  const { consensusMap: rawConsensusMap, precisionMetaMap: rawPrecisionMetaMap } = useMemo(() => {
    const reports = runAgentsForBoard(matches, agentContexts, calibrationSnapshot, {
      familyWeights,
      learningState: agentLearningState,
    });
    const map: Record<string, number> = {};
    const precision: Record<string, PrecisionMetaConsensus> = {};
    for (const r of reports) {
      if (r.precisionMeta) {
        precision[r.matchId] = r.precisionMeta;
      }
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
    return { consensusMap: map, precisionMetaMap: precision };
  }, [matches, agentContexts, calibrationSnapshot, familyReliability, familyWeights, agentLearningState]);

  const consensusMap = useStableByJson(rawConsensusMap);
  const precisionMetaMap = useStableByJson(rawPrecisionMetaMap);

  const rawLineAlerts = useMemo(() => {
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

  const lineAlerts = useStableByJson(rawLineAlerts);

  return (
    <DecisionScanner
      matches={matches}
      records={records}
      board={board}
      consensusMap={consensusMap}
      precisionMetaByMatch={precisionMetaMap}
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
