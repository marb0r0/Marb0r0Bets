import test from "node:test";
import assert from "node:assert/strict";
import type { DailyAgentPredictionRecord } from "./agent-learning.ts";
import {
  METRIC_GLOSSARY,
  adaptDailyRecordsForAuditExport,
  buildEvidenceSnapshot,
} from "./evidence-summary.ts";
import { buildVersionedAuditExportCsv, buildVersionedAuditExportJson } from "./audit-export.ts";

function makeRecord(overrides: Partial<DailyAgentPredictionRecord> & { id: string }): DailyAgentPredictionRecord {
  return {
    date: "2026-12-10",
    phase: "pre",
    matchId: `m-${overrides.id}`,
    match: "Team A vs Team B",
    league: "Primeira Liga",
    leagueId: "por.1",
    kickoff: "2026-12-10T20:00:00Z",
    capturedAt: "2026-12-10T18:00:00Z",
    market: "Resultado 1X2",
    selection: "1",
    category: "1x2",
    probability: 0.62,
    fairMarketProb: 0.56,
    odds: 1.9,
    action: "apostar",
    reliabilityScore: 78,
    votes: [],
    status: "won",
    ...overrides,
  };
}

test("enables observation mode when rolling 30d sample is below 30 or closing line coverage is low", () => {
  const nowMs = Date.parse("2026-12-20T12:00:00Z");
  const records = Array.from({ length: 10 }, (_, idx) =>
    makeRecord({ id: `r-${idx}`, matchId: `m-${idx}`, status: idx % 2 === 0 ? "won" : "lost" })
  );
  const snap = buildEvidenceSnapshot(records, {}, { nowMs });
  assert.equal(snap.observationMode, true);
  assert.equal(snap.clvRolling.missingClosingCount, 10);
  assert.equal(snap.clvRolling.coveragePct, 0);
  assert.ok(snap.observationReasons.length >= 2);
});

test("clears observation mode only with n>=30, >=95% CLV coverage, and non-negative avg CLV", () => {
  const nowMs = Date.parse("2026-12-20T12:00:00Z");
  const records: DailyAgentPredictionRecord[] = [];
  const closingLines: Record<string, { home: number; draw: number; away: number }> = {};
  for (let i = 0; i < 32; i += 1) {
    const matchId = `ok-${i}`;
    records.push(
      makeRecord({
        id: matchId,
        matchId,
        odds: 2.0,
        probability: 0.6,
        status: i < 20 ? "won" : "lost",
      })
    );
    closingLines[matchId] = { home: 1.9, draw: 3.4, away: 4.1 };
  }
  const snap = buildEvidenceSnapshot(records, closingLines, { nowMs });
  assert.equal(snap.observationMode, false);
  assert.equal(snap.clvRolling.meetsTarget, true);
  assert.ok((snap.clvRolling.avgClv ?? 0) > 0);
  assert.equal(snap.overallHitRate, 0.625);
});

test("flags degraded league/market walk-forward slices for automatic suspension", () => {
  const nowMs = Date.parse("2026-12-20T12:00:00Z");
  const records = Array.from({ length: 24 }, (_, idx) =>
    makeRecord({
      id: `bad-${idx}`,
      matchId: `bad-${idx}`,
      league: "La Liga",
      market: "Ambas marcam",
      probability: 0.72,
      status: idx < 6 ? "won" : "lost",
    })
  );
  const snap = buildEvidenceSnapshot(records, {}, { nowMs });
  assert.equal(snap.suspendedSlicesCount, 1);
  assert.equal(snap.slices[0]?.suspended, true);
  assert.ok(snap.slices[0]?.suspendReason?.includes("Brier"));
});

test("adapts daily records into versioned JSON/CSV exports and provides glossary terms", () => {
  const adapted = adaptDailyRecordsForAuditExport([
    makeRecord({ id: "exp-1", match: "=FormulaHome vs Away", status: "won" }),
  ]);
  const json = buildVersionedAuditExportJson(adapted, {
    modelVersion: "marb0ro-v1",
    exportedAt: "2026-12-20T12:00:00Z",
  });
  assert.equal(json.schemaVersion, "1.0.0");
  assert.equal(json.recordCount, 1);
  assert.equal(json.settledCount, 1);

  const csv = buildVersionedAuditExportCsv(adapted);
  assert.ok(csv.includes("'=FormulaHome"));
  assert.ok(METRIC_GLOSSARY.some((g) => g.term === "CLV (Closing Line Value)"));
});
