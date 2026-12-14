import test from "node:test";
import assert from "node:assert/strict";
import {
  buildClvReport,
  buildPerformanceExportRows,
  computeClvCoverage,
  enrichBetsWithLocalClv,
  summarizeLedger,
} from "./bet-ledger-clv.ts";
import { captureClosingOdds } from "./closing-line.ts";
import type { BetRecord } from "./bet-ledger.ts";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
}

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
  assert.equal(report.coverage.coverageRate, 1);
  assert.equal(report.coverage.missingClv, 0);
});

test("computeClvCoverage reports missing rate", () => {
  const mixed: BetRecord[] = [
    ...sample,
    {
      id: "3",
      matchId: "m3",
      match: "E vs F",
      league: "Liga",
      market: "2",
      selection: "F",
      capturedAt: "2026-01-03T10:00:00Z",
      kickoff: "2026-01-03T18:00:00Z",
      probability: 0.4,
      odds: 2.5,
      stake: 5,
      status: "pending",
      grade: "B",
    },
  ];
  const cov = computeClvCoverage(mixed);
  assert.equal(cov.totalBets, 3);
  assert.equal(cov.withClv, 2);
  assert.equal(cov.missingClv, 1);
  assert.ok(Math.abs(cov.coverageRate - 2 / 3) < 1e-9);
  assert.ok(cov.missingMatchIds.includes("m3"));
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
  assert.equal(summary.clv.coverage.coverageRate, 1);
});

test("enrichBetsWithLocalClv fills missing clv from local closing", () => {
  const s = new MemoryStorage();
  captureClosingOdds(s, "m3", { home: 2.0, draw: 3.3, away: 3.8 });
  const pending: BetRecord = {
    id: "3",
    matchId: "m3",
    match: "E vs F",
    league: "Liga",
    market: "1",
    selection: "E",
    capturedAt: "2026-01-03T10:00:00Z",
    kickoff: "2026-01-03T18:00:00Z",
    probability: 0.55,
    odds: 2.2,
    stake: 8,
    status: "pending",
    grade: "A",
  };
  const [enriched] = enrichBetsWithLocalClv(s, [pending]);
  assert.equal(enriched.closingOdds, 2.0);
  assert.ok(typeof enriched.clv === "number" && enriched.clv > 0);
});

test("enrichBetsWithLocalClv keeps existing clv", () => {
  const s = new MemoryStorage();
  captureClosingOdds(s, "m1", { home: 1.5, draw: 3.3, away: 3.8 });
  const [enriched] = enrichBetsWithLocalClv(s, [sample[0]]);
  assert.equal(enriched.clv, sample[0].clv);
  assert.equal(enriched.closingOdds, sample[0].closingOdds);
});
