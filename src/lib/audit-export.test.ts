import test from "node:test";
import assert from "node:assert/strict";
import { AUDIT_EXPORT_SCHEMA_VERSION, buildVersionedAuditExportCsv, buildVersionedAuditExportJson } from "./audit-export.ts";
import { createPredictionAuditRecord } from "./prediction-audit.ts";

test("buildVersionedAuditExportJson includes schema version and deterministic checksum", () => {
  const rec = createPredictionAuditRecord({
    pickId: "exp:1",
    matchId: "m1",
    leagueId: "por.1",
    league: "Primeira Liga",
    home: "=SUM(A1)",
    away: "Porto",
    phase: "pre",
    market: "1",
    selection: "Benfica",
    odds: 1.9,
    modelProb: 0.58,
    historicalMatches: 40,
    emittedAt: "2026-12-20T12:00:00Z",
    kickoff: "2026-12-20T18:00:00Z",
    modelVersion: "v4.2.0",
    configHash: "abc123",
    agentSnapshot: { mercado: 0.54, forca_xg: 0.6, dixon_coles: 0.59 },
  });
  const j1 = buildVersionedAuditExportJson([rec], { modelVersion: "v4.2.0", exportedAt: "2026-12-20T19:00:00Z" });
  const j2 = buildVersionedAuditExportJson([rec], { modelVersion: "v4.2.0", exportedAt: "2026-12-20T19:00:00Z" });
  assert.equal(j1.schemaVersion, AUDIT_EXPORT_SCHEMA_VERSION);
  assert.equal(j1.recordCount, 1);
  assert.equal(j1.integrityChecksum, j2.integrityChecksum);

  const csv = buildVersionedAuditExportCsv([rec]);
  assert.ok(csv.includes("schema_version"));
  // Spreadsheet formula injection neutralized with leading single quote
  assert.ok(csv.includes("'=SUM(A1)"));
});
