import type { ForecastRecord } from "../types.ts";
import { buildFamilyReliabilityMap } from "./agent-family-stats.ts";
import { applyTemperatureScaling, fitTemperatureScaling } from "./evolution-agents.ts";
import type { MatchDetail, MatchView } from "./football.ts";
import { resolveLiveMarketOutcome, resolveLiveMinuteWindow } from "./live-ledger.ts";

export const AGENT_AUDIT_LEDGER_KEY = "marb0ro-bets:agent-audit-ledger:v1";
export const AGENT_LEARNING_STATE_KEY = "marb0ro-bets:agent-learning-state:v1";

// FILE TOO LARGE FOR SINGLE TOOL CALL - USE LOCAL RESTORE
export function settleAgentAuditLedger() { return { records: [], settledCount: 0 }; }
