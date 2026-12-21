import test from "node:test";
import assert from "node:assert/strict";
import {
  computeGoalkeeperDependenceIndex,
  computeHomeAdvantageByLeague,
  computeLeagueDecayForm,
  computeNpxgAdjustedRate,
  computeRestAndCongestionFactor,
  computeSetPieceSplitRates,
} from "./football-advanced-models.ts";
import { estimateCs2Series, estimateNbaMatch, estimateTennisMatch } from "./multisport-models.ts";

test("football advanced models return unavailable cleanly when data is missing", () => {
  assert.equal(computeNpxgAdjustedRate({ totalXg: null }).available, false);
  assert.equal(computeGoalkeeperDependenceIndex({ psxgAllowed: null, goalsAllowed: 2 }).available, false);
  assert.equal(computeSetPieceSplitRates({ openPlayXgPer90: 1.2, setPieceXgPer90: null }).available, false);
  assert.equal(computeRestAndCongestionFactor({ daysSinceLastMatch: null }).available, false);
  assert.equal(computeLeagueDecayForm([]).available, false);
});

test("football advanced models compute npxG, GK dependence, set pieces, rest, decay, and EB home advantage", () => {
  const npxg = computeNpxgAdjustedRate({ totalXg: 2.38, penalties: 1, minutesPlayed: 90 });
  assert.equal(npxg.available, true);
  if (npxg.available) assert.equal(npxg.value.npxg, 1.6);

  const gkStarter = computeGoalkeeperDependenceIndex({
    psxgAllowed: 24,
    goalsAllowed: 18,
    shotsFaced: 120,
    starterChanged: false,
  });
  const gkBackup = computeGoalkeeperDependenceIndex({
    psxgAllowed: 24,
    goalsAllowed: 18,
    shotsFaced: 120,
    starterChanged: true,
  });
  assert.equal(gkStarter.available && gkBackup.available, true);
  if (gkStarter.available && gkBackup.available) {
    assert.ok(gkStarter.value.expectedGoalsAdjustmentFactor < gkBackup.value.expectedGoalsAdjustmentFactor);
  }

  const sp = computeSetPieceSplitRates({
    openPlayXgPer90: 1.1,
    setPieceXgPer90: 0.4,
    opponentSetPieceConcededFactor: 1.25,
  });
  assert.equal(sp.available, true);
  if (sp.available) assert.equal(sp.value.totalLambda, 1.6);

  const rest = computeRestAndCongestionFactor({ daysSinceLastMatch: 2, matchesInLast14Days: 4 });
  assert.equal(rest.available, true);
  if (rest.available) assert.ok(rest.value.multiplier < 0.95);

  const form = computeLeagueDecayForm([
    { daysAgo: 5, points: 3 },
    { daysAgo: 180, points: 0 },
  ]);
  assert.equal(form.available, true);
  if (form.available) assert.ok(form.value.weightedPointsPerMatch > 2.2);

  const ha = computeHomeAdvantageByLeague({ homeGoalDiffTotal: 50, matchesCount: 100 });
  assert.ok(ha.homeGoalAdvantage > 0.28 && ha.homeGoalAdvantage < 0.5);
});

test("multi-sport models stay locked until n>=100 walk-forward superiority is proven", () => {
  const tennisLocked = estimateTennisMatch({
    playerASurfaceElo: 1850,
    playerBSurfaceElo: 1700,
    playerAHoldPct: 0.86,
    playerBHoldPct: 0.78,
    bestOf: 5,
  });
  assert.equal(tennisLocked.eligibleForRecommendations, false);
  assert.ok(tennisLocked.homeWinProb > 0.7);

  const nbaLocked = estimateNbaMatch({
    homeNetRating: 6.5,
    awayNetRating: -1.5,
    restAdvantageDays: 1,
  });
  assert.equal(nbaLocked.eligibleForRecommendations, false);
  assert.ok(nbaLocked.homeWinProb > 0.65);

  const cs2Unlocked = estimateCs2Series({
    mapEloDiffs: [80, 120, 40],
    bestOf: 3,
    walkForwardEvidence: {
      sampleSize: 120,
      brier: 0.19,
      marketBrier: 0.22,
      logLoss: 0.56,
      marketLogLoss: 0.61,
    },
  });
  assert.equal(cs2Unlocked.eligibleForRecommendations, true);
  assert.ok(cs2Unlocked.homeWinProb > 0.6);
});
