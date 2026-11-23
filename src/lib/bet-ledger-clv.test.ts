import test from "node:test";
import assert from "node:assert/strict";
import { buildClvReport, buildPerformanceExportRows, summarizeLedger } from "./bet-ledger-clv.ts";
import type { BetRecord } from "./bet-ledger.ts";

const sample: BetRecord[] = [
  {
    id: "1",
    matchId: "m1",
    match: "A vs B",
    league: "Liga",
    market: "1",
    selection: "A",
    capturedAt: "2026-01-01T10:00:00Z",
    kickoff: "2026-01-01T18:00:00Z",
    probability: 0.6,
    odds: 2.1,
    stake: 10,
    status: "won",
    settledAt: "2026-01-01T20:00:00Z",
    grade: "A",
    closingOdds: 1.9,
    clv: 2.1 / 1.9 - 1,
  },
  {
    id: "2",
    matchId: "m2",
    match: "C vs D",
    league: "Liga",
    market: "X",
    selection: "Empate",
    capturedAt: "2026-01-02T10:00:00Z",
    kickoff: "2026-01-02T18:00:00Z",
    probability: 0.35,
    odds: 3.4,
    stake: 5,
    status: "lost",
    settledAt: "2026-01-02T20:00:00Z",
    grade: "B",
    closingOdds: 3.6,
    clv: 3.4 / 3.6 - 1,
  },
];

test("buildClvReport computes average and positive rate", () => {
  const report = buildClvReport(sample);
  assert.equal(report.totalWithClv, 2);
  assert.ok(report.averageClv !== null);
  assert.ok(report.positiveClvRate !== null);
  assert.ok(report.byGrade.length >= 1);
  assert.equal(report.recent20.count, 2);
});

test("buildPerformanceExportRows includes pnl", () => {
  const rows = buildPerformanceExportRows(sample);
  assert.equal(rows.length, 2);
  assert.ok(rows[0].pnl !== null && rows[0].pnl! > 0);
  assert.ok(rows[1].pnl !== null && rows[1].pnl! < 0);
});

test("summarizeLedger returns metrics + clv + rows", () => {
  const summary = summarizeLedger(sample);
  assert.equal(summary.metrics.won, 1);
  assert.equal(summary.metrics.lost, 1);
  assert.equal(summary.clv.totalWithClv, 2);
  assert.equal(summary.exportRows.length, 2);
});
