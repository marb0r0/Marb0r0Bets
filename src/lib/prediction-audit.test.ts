import assert from "node:assert/strict";
import test from "node:test";
import {
  appendAuditRecord,
  createPredictionAuditRecord,
  settlePredictionAuditRecord,
  summarizePredictionAuditArchive,
  verifyAuditRecordHash,
} from "./prediction-audit.ts";

test("createPredictionAuditRecord gera hash SHA-256 válido e verifica anti-leakage", () => {
  const rec = createPredictionAuditRecord({
    pickId: "pre:m1:1:chat1",
    matchId: "m1",
    leagueId: "por.1",
    league: "Primeira Liga",
    home: "Benfica",
    away: "Porto",
    phase: "pre",
    market: "1",
    selection: "Benfica (1)",
    odds: 1.95,
    fairOddsProb: 0.5,
    modelProb: 0.58,
    calibratedProb: 0.57,
    edge: 0.07,
    ev: 0.11,
    historicalMatches: 45,
    emittedAt: "2026-12-20T18:00:00.000Z",
    kickoff: "2026-12-20T20:30:00.000Z",
    agentSnapshot: { mercado: 0.52, forca_xg: 0.64, dixon_coles: 0.59, contexto: 0.55 },
  });

  assert.equal(rec.antiLeakageOk, true);
  assert.equal(verifyAuditRecordHash(rec), true);
  assert.equal(rec.dataIntegrityFlags.length, 0);

  // Deteta adulteração pós-emissão
  const tampered = { ...rec, modelProb: 0.91 };
  assert.equal(verifyAuditRecordHash(tampered), false);
});

test("createPredictionAuditRecord assinala violação anti-leakage, equipas iguais e odd inválida", () => {
  const rec = createPredictionAuditRecord({
    pickId: "bad:1",
    matchId: "m2",
    leagueId: "eng.1",
    league: "Premier League",
    home: "Arsenal",
    away: "Arsenal",
    phase: "pre",
    market: "1",
    selection: "Arsenal (1)",
    odds: 0.9,
    modelProb: 1.2,
    historicalMatches: 5,
    emittedAt: "2026-12-20T21:00:00.000Z",
    kickoff: "2026-12-20T20:00:00.000Z",
  });

  assert.equal(rec.antiLeakageOk, false);
  assert.ok(rec.dataIntegrityFlags.includes("anti_leakage_violation"));
  assert.ok(rec.dataIntegrityFlags.includes("same_team_names"));
  assert.ok(rec.dataIntegrityFlags.includes("invalid_odds"));
  assert.ok(rec.dataIntegrityFlags.includes("invalid_probability"));
  assert.ok(rec.dataIntegrityFlags.includes("low_history_sample"));
  assert.ok(rec.dataIntegrityFlags.includes("missing_agent_snapshot"));
});

test("settlePredictionAuditRecord identifica pior família em RED e mantém imutabilidade", () => {
  const rec = createPredictionAuditRecord({
    pickId: "pre:m3:1:c1",
    matchId: "m3",
    leagueId: "esp.1",
    league: "La Liga",
    home: "Sevilla",
    away: "Betis",
    phase: "pre",
    market: "1",
    selection: "Sevilla (1)",
    odds: 2.1,
    modelProb: 0.56,
    historicalMatches: 40,
    emittedAt: "2026-12-20T15:00:00.000Z",
    kickoff: "2026-12-20T18:00:00.000Z",
    agentSnapshot: { mercado: 0.46, forca_xg: 0.72, dixon_coles: 0.54, contexto: 0.51 },
  });

  const settled = settlePredictionAuditRecord(rec, {
    outcome: "RED",
    settledAt: "2026-12-20T20:00:00.000Z",
    homeScore: 1,
    awayScore: 1,
    errorRootCause: "draw_trap",
  });

  assert.ok(settled.settlement);
  assert.equal(settled.settlement.errorRootCause, "draw_trap");
  assert.equal(settled.settlement.familyDiffs[0].family, "forca_xg");
  assert.equal(settled.settlement.familyDiffs[0].wasWorstOffender, true);

  // Imutabilidade: tentar liquidar de novo não altera outcome
  const resettled = settlePredictionAuditRecord(settled, {
    outcome: "GREEN",
    homeScore: 2,
    awayScore: 1,
  });
  assert.equal(resettled.settlement?.outcome, "RED");

  // Sumário do arquivo
  const archive = appendAuditRecord([], settled);
  const summary = summarizePredictionAuditArchive(archive);
  assert.equal(summary.totalRecords, 1);
  assert.equal(summary.settledRecords, 1);
  assert.equal(summary.tamperedRecords, 0);
  assert.equal(summary.integrityScore, 100);
});
