import { ProofPanel } from "./ProofPanel";
import { useMemo, useState } from "react";
import { AGENT_REGISTRY } from "../lib/agents";
import { type MatchAgentContext } from "../lib/agent-engine";
import { type LiveTelemetrySnapshot, type MatchDetail, type MatchView, type ValueRow } from "../lib/football";
import { type LiveForecastSnapshot } from "../lib/live-ledger";
import { PROGNOSTIC_INNOVATIONS } from "../lib/innovations";
import { type AgentLearningState, type DailyAgentPredictionRecord } from "../lib/agent-learning";
import EvidenceAndGlossaryPanel from "./EvidenceAndGlossaryPanel";
import type { ClosingLineLookupItem } from "../lib/evidence-summary";
import { type ForecastRecord, type SlipPick } from "../types";
import { AgentDecisionsView } from "./intelligence/AgentDecisionsView";
import { CalibrationView } from "./intelligence/CalibrationView";
import { HistoricalDatabaseView } from "./intelligence/HistoricalDatabaseView";
import { AgentCatalogView, InnovationsRoadmapView } from "./intelligence/CatalogViews";
import { DailyAgentReportView } from "./intelligence/DailyAgentReportView";

export type HubTab = "decisions" | "daily" | "evidence" | "calibration" | "history" | "catalog" | "innovations";

export default function IntelligenceHub({
  matches,
  slip,
  togglePick,
  opportunities,
  statusLabel,
  records,
  liveForecastRecords = [],
  agentAuditRecords = [],
  agentLearningState,
  activeTab,
  onTabChange,
  onRecalibrateLearning,
  contexts: externalContexts,
  liveDetails,
  livePrevTelemetry,
  degradedLiveCategories,
  loadingIds: externalLoadingIds,
  batchBusy: externalBatchBusy,
  onEnrichSingle,
  onEnrichBatch,
  closingLines = {},
}: {
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  matches: MatchView[];
  opportunities: ValueRow[];
  statusLabel: string;
  records: ForecastRecord[];
  liveForecastRecords?: LiveForecastSnapshot[];
  agentAuditRecords?: DailyAgentPredictionRecord[];
  agentLearningState?: AgentLearningState;
  activeTab?: HubTab;
  onTabChange?: (tab: HubTab) => void;
  onRecalibrateLearning?: () => void;
  contexts?: Record<string, MatchAgentContext | null>;
  liveDetails?: Record<string, MatchDetail>;
  livePrevTelemetry?: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories?: string[];
  loadingIds?: Record<string, boolean>;
  batchBusy?: boolean;
  onEnrichSingle?: (match: MatchView) => void;
  onEnrichBatch?: () => void;
  closingLines?: Record<string, ClosingLineLookupItem>;
}) {
  const [internalTab, setInternalTab] = useState<HubTab>("decisions");
  const tab = activeTab ?? internalTab;
  const setTab = (next: HubTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const settledAuditCount = useMemo(
    () => agentAuditRecords.filter((r) => r.status === "won" || r.status === "lost").length,
    [agentAuditRecords]
  );

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Supervisão · Calibração · Histórico</span>
          <p>
            Acompanha decisões dos agentes, resultados diários e calibração do modelo.
          </p>
        </div>
        <span className="status-text mono-num">{records.length} previsões</span>
      </div>

      <div className="segmented-tabs" role="tablist" aria-label="Secções de modelos e auditoria">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "decisions"}
          className={tab === "decisions" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("decisions")}
        >
          Agentes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "daily"}
          className={tab === "daily" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("daily")}
        >
          Relatório ({settledAuditCount}/{agentAuditRecords.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "evidence"}
          className={tab === "evidence" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("evidence")}
        >
          Prova
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calibration"}
          className={tab === "calibration" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("calibration")}
        >
          Calibração
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={tab === "history" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("history")}
        >
          Histórico
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "catalog"}
          className={tab === "catalog" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("catalog")}
        >
          Catálogo ({AGENT_REGISTRY.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "innovations"}
          className={tab === "innovations" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("innovations")}
        >
          Ideias ({PROGNOSTIC_INNOVATIONS.length})
        </button>
      </div>

      {tab === "decisions" && (
        <AgentDecisionsView
          matches={matches}
          records={records}
          agentLearningState={agentLearningState}
          externalContexts={externalContexts}
          liveDetails={liveDetails}
          livePrevTelemetry={livePrevTelemetry}
          degradedLiveCategories={degradedLiveCategories}
          externalLoadingIds={externalLoadingIds}
          externalBatchBusy={externalBatchBusy}
          onEnrichSingle={onEnrichSingle}
          onEnrichBatch={onEnrichBatch}
          slip={slip}
          togglePick={togglePick}
        />
      )}
      {tab === "daily" && (
        <DailyAgentReportView
          auditRecords={agentAuditRecords}
          learningState={agentLearningState}
          onRecalibrateLearning={onRecalibrateLearning}
        />
      )}
      {tab === "evidence" && (
        <>
          <ProofPanel />
          <EvidenceAndGlossaryPanel
            auditRecords={agentAuditRecords}
            closingLines={closingLines}
          />
        </>
      )}
      {tab === "calibration" && (
        <CalibrationView
          records={records}
          liveForecastRecords={liveForecastRecords}
          agentLearningState={agentLearningState}
        />
      )}
      {tab === "history" && <HistoricalDatabaseView />}
      {tab === "catalog" && (
        <AgentCatalogView
          matchesCount={matches.length}
          liveCount={matches.filter((m) => m.phase === "in").length}
          opportunitiesCount={opportunities.length}
          statusLabel={statusLabel}
        />
      )}
      {tab === "innovations" && <InnovationsRoadmapView />}
    </section>
  );
}
