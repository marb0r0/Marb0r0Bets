import assert from "node:assert/strict";
import test from "node:test";
import { evaluateQuant50Suite } from "./quant-innovations.ts";

test("evaluateQuant50Suite returns all 50 unique signals across 7 families", () => {
  const res = evaluateQuant50Suite({
    phase: "pre",
    league: "Liga Portugal",
    market: "1",
    odds: 1.9,
    fairOddsProb: 0.51,
    odds1x2: { home: 1.9, draw: 3.4, away: 4.3 },
    modelProb: 0.58,
    modelTriple: { home: 0.58, draw: 0.24, away: 0.18 },
    marketTriple: { home: 0.51, draw: 0.28, away: 0.21 },
    historicalMatches: 60,
    historicalHomeMatches: 25,
    historicalAwayMatches: 25,
    homeXg: 1.85,
    awayXg: 0.92,
    over15Prob: 0.78,
    over25Prob: 0.54,
    over35Prob: 0.31,
    bttsProb: 0.48,
    modalScoreProb: 0.13,
    homeFormPoints: 12,
    awayFormPoints: 6,
    homeRank: 2,
    awayRank: 11,
    openOdds: 2.05,
    leagueClvAvg: 0.025,
    multiBookCount: 4,
    multiBookAvgOdds: 1.84,
  });

  assert.equal(res.signalCount, 50);
  const uniqueIds = new Set(res.signals.map((s) => s.id));
  assert.equal(uniqueIds.size, 50);
  assert.equal(res.blocked, false);
  assert.ok(res.innovationScore >= 50 && res.innovationScore <= 100);
  assert.ok(Math.abs(res.probDeltaApplied) <= 0.08);
  assert.ok(res.recommendedKellyStakePct > 0 && res.recommendedKellyStakePct <= 0.025);
});

test("evaluateQuant50Suite blocks on VAR freeze, feed desync, or incoherent goal ladder", () => {
  const varBlocked = evaluateQuant50Suite({
    phase: "in",
    league: "Premier League",
    market: "Over 2.5",
    odds: 1.95,
    fairOddsProb: 0.5,
    modelProb: 0.58,
    historicalMatches: 40,
    homeXg: 1.6,
    awayXg: 1.4,
    minute: 62,
    homeScore: 1,
    awayScore: 1,
    varFreezeActive: true,
  });
  assert.equal(varBlocked.blocked, true);
  assert.equal(varBlocked.grade, "BLOQUEADO");
  assert.equal(varBlocked.recommendedKellyStakePct, 0);

  const badLadder = evaluateQuant50Suite({
    phase: "pre",
    league: "Serie A",
    market: "1",
    odds: 1.8,
    fairOddsProb: 0.52,
    modelProb: 0.57,
    historicalMatches: 50,
    homeXg: 1.5,
    awayXg: 1.0,
    over15Prob: 0.5,
    over25Prob: 0.65,
    over35Prob: 0.3,
  });
  assert.equal(badLadder.blocked, true);
  assert.ok(badLadder.blockReasons.some((r) => r.includes("#18")));
});

test("evaluateQuant50Suite enforces losing-streak cooldown, stop-loss, draw shield, and +/-0.08 cap", () => {
  const normal = evaluateQuant50Suite({
    phase: "pre",
    league: "La Liga",
    market: "1",
    odds: 2.0,
    fairOddsProb: 0.48,
    modelProb: 0.56,
    modelTriple: { home: 0.56, draw: 0.29, away: 0.15 },
    historicalMatches: 55,
    homeXg: 1.5,
    awayXg: 0.9,
  });
  assert.equal(normal.recommendedProtection, "1X / DNB");

  const cooldown = evaluateQuant50Suite({
    phase: "pre",
    league: "La Liga",
    market: "1",
    odds: 2.0,
    fairOddsProb: 0.48,
    modelProb: 0.56,
    modelTriple: { home: 0.56, draw: 0.29, away: 0.15 },
    historicalMatches: 55,
    homeXg: 1.5,
    awayXg: 0.9,
    currentLosingStreak: 5,
    dailyDrawdownPct: 0.07,
  });
  assert.equal(cooldown.cooldownActive, true);
  assert.ok(cooldown.recommendedKellyStakePct <= normal.recommendedKellyStakePct * 0.6);

  const stopLoss = evaluateQuant50Suite({
    phase: "pre",
    league: "La Liga",
    market: "1",
    odds: 2.0,
    fairOddsProb: 0.48,
    modelProb: 0.6,
    historicalMatches: 55,
    homeXg: 1.8,
    awayXg: 0.8,
    dailyDrawdownPct: 0.11,
  });
  assert.equal(stopLoss.blocked, true);
  assert.equal(stopLoss.recommendedKellyStakePct, 0);
});
