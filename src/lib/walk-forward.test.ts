import assert from "node:assert/strict";
import test from "node:test";
import { computeWalkForwardValidation, type WalkForwardRecord } from "./calibration.ts";

function buildSeries(count: number, modelStrong: boolean): WalkForwardRecord[] {
  const rows: WalkForwardRecord[] = [];
  const start = Date.parse("2026-01-01T15:00:00Z");
  for (let i = 0; i < count; i++) {
    const kickoff = new Date(start + i * 86_400_000).toISOString();
    const outcome = i % 3 === 0 ? "home" : i % 3 === 1 ? "draw" : "away";
    const strongP = outcome === "home" ? 0.65 : outcome === "draw" ? 0.52 : 0.6;
    const marketP = 0.42;
    const modelProbs =
      outcome === "home"
        ? { home: modelStrong ? strongP : 0.34, draw: modelStrong ? 0.2 : 0.33, away: modelStrong ? 0.15 : 0.33 }
        : outcome === "draw"
          ? { home: modelStrong ? 0.25 : 0.35, draw: modelStrong ? strongP : 0.3, away: modelStrong ? 0.23 : 0.35 }
          : { home: modelStrong ? 0.2 : 0.35, draw: modelStrong ? 0.2 : 0.35, away: modelStrong ? strongP : 0.3 };
    rows.push({
      kickoff,
      ...modelProbs,
      marketHome: outcome === "home" ? marketP : 0.29,
      marketDraw: outcome === "draw" ? marketP : 0.29,
      marketAway: outcome === "away" ? marketP : 0.29,
      result: outcome,
    });
  }
  return rows;
}

test("computeWalkForwardValidation returns insufficient sample cleanly", () => {
  const rep = computeWalkForwardValidation(buildSeries(12, true));
  assert.equal(rep.verdict, "amostra_insuficiente");
  assert.equal(rep.folds.length, 0);
});

test("computeWalkForwardValidation preserves strict chronological order and computes positive BSS", () => {
  const rep = computeWalkForwardValidation(buildSeries(60, true), {
    folds: 3,
    minInitialTrain: 20,
    minFoldTest: 8,
  });
  assert.equal(rep.folds.length, 3);
  assert.equal(rep.verdict, "superior_mercado");
  assert.ok((rep.aggregateBssVsMarket ?? 0) > 0.1);
  for (const fold of rep.folds) {
    assert.ok(Date.parse(fold.trainEndKickoff) < Date.parse(fold.testStartKickoff));
  }
});

test("computeWalkForwardValidation flags temporal drift when later folds degrade", () => {
  const good = buildSeries(36, true);
  const bad = buildSeries(24, false).map((r, i) => ({
    ...r,
    kickoff: new Date(Date.parse("2026-03-01T15:00:00Z") + i * 86_400_000).toISOString(),
  }));
  const rep = computeWalkForwardValidation([...good, ...bad], {
    folds: 3,
    minInitialTrain: 20,
    minFoldTest: 8,
  });
  assert.equal(rep.driftDetected, true);
  assert.equal(rep.verdict, "degradacao_temporal");
});
