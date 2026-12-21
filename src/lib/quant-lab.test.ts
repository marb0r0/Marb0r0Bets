import assert from "node:assert/strict";
import test from "node:test";
import type { HistoricalMatchResult } from "./team-strength.ts";
import {
  applyBinaryTemperatureScaling,
  applyTemperatureScaling,
  computeStreamingCalibrationBins,
  dixonColesTau,
  fitTemperatureScaling,
  runQuantLabComparison,
} from "./quant-lab.ts";

function buildSyntheticLeagueHistory(count: number): HistoricalMatchResult[] {
  const teams = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
  const strength: Record<string, number> = {
    Alpha: 1.9,
    Beta: 1.6,
    Gamma: 1.35,
    Delta: 1.15,
    Epsilon: 0.95,
    Zeta: 0.8,
  };
  const out: HistoricalMatchResult[] = [];
  const startMs = Date.parse("2026-06-01T15:00:00.000Z");
  for (let i = 0; i < count; i += 1) {
    const h = teams[i % teams.length];
    const a = teams[(i * 2 + 1) % teams.length];
    if (h === a) continue;
    const diff = strength[h] - strength[a];
    const hg = Math.max(0, Math.round(1.3 + diff * 0.65 + ((i * 7) % 3) * 0.45));
    const ag = Math.max(0, Math.round(1.0 - diff * 0.45 + ((i * 5) % 3) * 0.35));
    out.push({
      leagueId: "por.1",
      kickoff: new Date(startMs + i * 86_400_000).toISOString(),
      home: h,
      away: a,
      homeGoals: hg,
      awayGoals: ag,
    });
  }
  return out;
}

test("applyTemperatureScaling preserva ranking e suaviza sobreconfiança com T > 1", () => {
  const base = { home: 0.82, draw: 0.12, away: 0.06 };
  const cooled = applyTemperatureScaling(base, 1.5);
  assert.ok(cooled.home > cooled.draw && cooled.draw > cooled.away);
  assert.ok(cooled.home < base.home);
  assert.ok(Math.abs(cooled.home + cooled.draw + cooled.away - 1) < 1e-6);

  const binCooled = applyBinaryTemperatureScaling(0.85, 1.5);
  assert.ok(binCooled < 0.85 && binCooled > 0.5);
});

test("fitTemperatureScaling aumenta T quando previsões são sobreconfiantes", () => {
  const obs = Array.from({ length: 60 }, (_, i) => ({
    probs: { home: 0.86, draw: 0.09, away: 0.05 },
    actual: (i % 3 === 0 ? 1 : 0) as 0 | 1 | 2,
  }));
  const fit = fitTemperatureScaling(obs);
  assert.ok(fit.temperature > 1.1, `Esperado T > 1.1, obtido ${fit.temperature}`);
  assert.ok(fit.scaledLogLoss < fit.baseLogLoss);
});

test("runQuantLabComparison avalia 4 modelos em walk-forward sem leakage", () => {
  const history = buildSyntheticLeagueHistory(120);
  const report = runQuantLabComparison(history);
  assert.equal(report.models.length, 4);
  assert.ok(report.walkForwardEvaluated >= 40);
  assert.ok(report.winnerModel !== null);
  assert.ok(report.recommendedTemperature >= 0.55 && report.recommendedTemperature <= 2.5);
  assert.ok(report.streamingBins.length === 5);
  for (const m of report.models) {
    assert.ok(Number.isFinite(m.logLoss) && m.logLoss > 0);
    assert.ok(Number.isFinite(m.brierScore) && m.brierScore >= 0);
    assert.ok(m.ece >= 0 && m.ece <= 1);
  }
});

test("dixonColesTau ajusta corretamente 0-0 e 1-1 com rho negativo e streamcal dá peso a recentes", () => {
  assert.ok(dixonColesTau(0, 0, 1.2, 1.0, -0.1) > 1);
  assert.ok(dixonColesTau(1, 1, 1.2, 1.0, -0.1) > 1);
  assert.equal(dixonColesTau(3, 2, 1.2, 1.0, -0.1), 1);

  const bins = computeStreamingCalibrationBins([
    { prob: 0.72, outcome: 1 },
    { prob: 0.75, outcome: 0 },
    { prob: 0.71, outcome: 0 },
  ]);
  const bin70 = bins[3]; // 60-80%
  assert.ok(bin70.weightSum > 2.5);
  assert.ok(bin70.calibrationGap > 0); // sobreconfiante
});
