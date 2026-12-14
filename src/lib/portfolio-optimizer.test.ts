import test from "node:test";
import assert from "node:assert/strict";
import { optimizeSimultaneousPortfolio } from "./portfolio-optimizer.ts";

test("independent positive-EV bets match exact standalone quarter-Kelly when below cap", () => {
  const res = optimizeSimultaneousPortfolio([
    {
      id: "a",
      matchId: "m1",
      league: "Premier League",
      kickoff: "2026-12-14T15:00:00Z",
      probability: 0.56,
      odds: 2.0,
    },
    {
      id: "b",
      matchId: "m2",
      league: "La Liga",
      kickoff: "2026-12-14T21:00:00Z",
      probability: 0.54,
      odds: 2.0,
    },
  ]);

  assert.equal(res.allocations.length, 2);
  // 0.25 * (0.12 / 1) = 0.03 capped at maxSingleStakePct = 0.025, 0.25 * (0.08 / 1) = 0.02
  assert.ok(Math.abs(res.allocations[0].recommendedWeightPct - 0.025) < 1e-4);
  assert.ok(Math.abs(res.allocations[1].recommendedWeightPct - 0.02) < 1e-4);
  // N_eff = (0.025 + 0.02)^2 / (0.025^2 + 0.02^2) = 1.9756 -> 1.98
  assert.ok(Math.abs(res.effectiveIndependentBets - 1.98) < 0.02);
  assert.equal(res.correlationClusters.length, 0);
  assert.ok(res.sharpeRatio > 0);

  const equal = optimizeSimultaneousPortfolio([
    {
      id: "e1",
      matchId: "m3",
      league: "Premier League",
      kickoff: "2026-12-14T15:00:00Z",
      probability: 0.54,
      odds: 2.0,
    },
    {
      id: "e2",
      matchId: "m4",
      league: "La Liga",
      kickoff: "2026-12-14T21:00:00Z",
      probability: 0.54,
      odds: 2.0,
    },
  ]);
  assert.equal(equal.effectiveIndependentBets, 2);
});

test("same-league and same-match correlations shrink weights and reduce effective independent bets", () => {
  const sameLeague = optimizeSimultaneousPortfolio([
    {
      id: "l1",
      matchId: "m1",
      league: "Serie A",
      kickoff: "2026-12-14T18:00:00Z",
      probability: 0.54,
      odds: 2.0,
    },
    {
      id: "l2",
      matchId: "m2",
      league: "Serie A",
      kickoff: "2026-12-15T18:00:00Z",
      probability: 0.54,
      odds: 2.0,
    },
  ]);

  assert.ok(
    sameLeague.allocations[0].recommendedWeightPct <
      sameLeague.allocations[0].standaloneQuarterKellyPct,
    "Correlated same-league leg should receive a smaller weight than standalone ¼-Kelly"
  );
  assert.ok(sameLeague.effectiveIndependentBets < 1.85);
  assert.equal(sameLeague.correlationClusters[0]?.kind, "same-league");

  const sameMatch = optimizeSimultaneousPortfolio([
    {
      id: "sm1",
      matchId: "same-1",
      league: "Liga Portugal",
      probability: 0.55,
      odds: 2.0,
    },
    {
      id: "sm2",
      matchId: "same-1",
      league: "Liga Portugal",
      probability: 0.55,
      odds: 2.0,
    },
  ]);
  assert.ok(sameMatch.effectiveIndependentBets < sameLeague.effectiveIndependentBets);
  assert.equal(sameMatch.correlationClusters[0]?.kind, "same-match");
  assert.ok(sameMatch.concentrationWarning?.includes("Múltiplas pernas"));
});

test("total exposure never exceeds maxTotalExposurePct and rejects negative EV legs", () => {
  const candidates = Array.from({ length: 8 }, (_, idx) => ({
    id: `c-${idx}`,
    matchId: `match-${idx}`,
    league: `League ${idx}`,
    kickoff: new Date(Date.UTC(2026, 11, 14 + idx, 18, 0, 0)).toISOString(),
    probability: idx === 7 ? 0.4 : 0.62,
    odds: 2.0,
  }));

  const res = optimizeSimultaneousPortfolio(candidates, {
    maxSingleStakePct: 0.03,
    maxTotalExposurePct: 0.08,
  });

  assert.ok(res.totalStakePct <= 0.080001);
  assert.equal(res.allocations[7].recommendedWeightPct, 0);
  assert.ok(res.analyticalRiskOfRuin25Pct >= 0 && res.analyticalRiskOfRuin25Pct < 0.5);
});
