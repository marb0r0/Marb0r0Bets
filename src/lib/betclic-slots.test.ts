import test from "node:test";
import assert from "node:assert/strict";
import {
  BETCLIC_PT_SLOTS,
  buildSlotSessionsCsv,
  computeCumulativeBonusProbability,
  computeRolloverAnalysis,
  computeSessionZScore,
  computeSlotBonusMetrics,
  formatDurationCompact,
  formatSlotProbabilityPct,
  getSlotRtpProfiles,
  mergeSlotSessions,
  rankSlotsForCurrentMoment,
  runSlotMonteCarlo,
  spinsForTargetProbability,
  type SlotSessionStats,
} from "./betclic-slots.ts";
import {
  buildMultiSlotSessionPlan,
  evaluateSlotAgentCouncil,
  SLOT_AGENT_DEFINITIONS,
} from "./slot-agents.ts";

test("BETCLIC_PT_SLOTS catalog has at least 33 unique entries with valid RTP/bonus ranges", () => {
  assert.ok(BETCLIC_PT_SLOTS.length >= 33);
  const seen = new Set<string>();
  for (const slot of BETCLIC_PT_SLOTS) {
    assert.ok(slot.id.length > 0);
    assert.equal(seen.has(slot.id), false, `duplicate id ${slot.id}`);
    seen.add(slot.id);
    assert.ok(slot.rtpDefault >= 90 && slot.rtpDefault <= 99, `${slot.id} RTP out of range`);
    assert.ok(slot.bonusFrequencySpins >= 10 && slot.bonusFrequencySpins <= 600);
    assert.ok(slot.maxWinMultiplier >= 100);
  }
});

test("computeCumulativeBonusProbability computes exact memoryless geometric distribution", () => {
  assert.equal(computeCumulativeBonusProbability(0.01, 0), 0);
  assert.equal(computeCumulativeBonusProbability(0, 100), 0);
  const p = 1 / 200;
  const p50 = computeCumulativeBonusProbability(p, 50);
  const expected50 = 1 - Math.pow(1 - p, 50);
  assert.ok(Math.abs(p50 - expected50) < 1e-12);
  const p200 = computeCumulativeBonusProbability(p, 200);
  assert.ok(p200 > 0.63 && p200 < 0.64);
});

test("spinsForTargetProbability returns accurate spin thresholds and scales monotonically", () => {
  const p = 1 / 200;
  const s50 = spinsForTargetProbability(p, 0.5);
  const s75 = spinsForTargetProbability(p, 0.75);
  const s90 = spinsForTargetProbability(p, 0.9);
  assert.ok(s50 < s75 && s75 < s90);
  assert.ok(computeCumulativeBonusProbability(p, s75) >= 0.75);
  assert.ok(computeCumulativeBonusProbability(p, s75 - 1) < 0.75);
});

test("computeSlotBonusMetrics doubles per-spin bonus odds when Ante Bet is active and supported", () => {
  const gates1000 = BETCLIC_PT_SLOTS.find((s) => s.id === "gates-of-olympus-1000");
  assert.ok(gates1000);

  const normal = computeSlotBonusMetrics(gates1000, {
    anteBetActive: false,
    betPerSpin: 0.4,
    sessionBudget: 40,
    elapsedSeconds: 90,
    spinCadenceSeconds: 3,
  });

  const ante = computeSlotBonusMetrics(gates1000, {
    anteBetActive: true,
    betPerSpin: 0.4,
    sessionBudget: 40,
    elapsedSeconds: 90,
    spinCadenceSeconds: 3,
  });

  assert.equal(normal.effectiveSpinCost, 0.4);
  assert.equal(ante.effectiveSpinCost, 0.5);
  assert.equal(normal.budgetSpins, 100);
  assert.equal(ante.budgetSpins, 80);
  assert.ok(Math.abs(ante.perSpinProbability - normal.perSpinProbability * 2) < 1e-9);
  assert.ok(normal.budgetBonusWithBaseProbability > normal.budgetBonusProbability);
  assert.equal(normal.liveCadenceSpins, 30);
  assert.ok(ante.liveElapsedBonusProbability > normal.liveElapsedBonusProbability);
});

test("runSlotMonteCarlo simulates deterministic distribution with reproducible bucket counts", () => {
  const blood = BETCLIC_PT_SLOTS.find((s) => s.id === "blood-suckers");
  assert.ok(blood);
  let seed = 42;
  const deterministicRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const res = runSlotMonteCarlo(blood, {
    betPerSpin: 0.4,
    sessionBudget: 30,
    trials: 400,
    rng: deterministicRng,
  });
  assert.equal(res.trials, 400);
  assert.ok(res.sessionsWithBonusPct > 0.5 && res.sessionsWithBonusPct <= 1);
  assert.equal(
    res.buckets.fast + res.buckets.medium + res.buckets.long + res.buckets.veryLongOrNone,
    400
  );
  assert.ok(res.medianSpinsToBonus !== null && res.medianSpinsToBonus > 0);
});

test("mergeSlotSessions prefers newer timestamps across local and remote", () => {
  const local: Record<string, SlotSessionStats> = {
    "blood-suckers": {
      slotId: "blood-suckers",
      spins: 30,
      bonuses: 1,
      spinsSinceLastBonus: 5,
      totalWagered: 12,
      totalBonusReturned: 18,
      lastUpdatedAt: "2026-12-11T10:00:00.000Z",
    },
  };
  const remote = {
    "blood-suckers": {
      slotId: "blood-suckers",
      spins: 10,
      bonuses: 0,
      spinsSinceLastBonus: 10,
      totalWagered: 4,
      totalBonusReturned: 0,
      lastUpdatedAt: "2026-12-11T09:00:00.000Z",
    },
    starburst: {
      slotId: "starburst",
      spins: 25,
      bonuses: 2,
      spinsSinceLastBonus: 3,
      totalWagered: 5,
      totalBonusReturned: 9,
      lastUpdatedAt: "2026-12-11T10:05:00.000Z",
    },
  };

  const merged = mergeSlotSessions(local, remote);
  assert.equal(merged["blood-suckers"].spins, 30);
  assert.equal(merged.starburst.spins, 25);
  assert.equal(merged.starburst.bonuses, 2);
});

test("getSlotRtpProfiles returns valid provider-configured RTP steps", () => {
  const pragmatic = BETCLIC_PT_SLOTS.find((s) => s.id === "gates-of-olympus-1000");
  const hacksaw = BETCLIC_PT_SLOTS.find((s) => s.provider === "Hacksaw Gaming");
  const amusnet = BETCLIC_PT_SLOTS.find((s) => s.provider === "Amusnet");
  assert.ok(pragmatic && hacksaw && amusnet);

  const pProf = getSlotRtpProfiles(pragmatic);
  const hProf = getSlotRtpProfiles(hacksaw);
  const aProf = getSlotRtpProfiles(amusnet);

  assert.equal(pProf.length, 3);
  assert.equal(pProf[0], Number(pragmatic.rtpDefault.toFixed(2)));
  assert.equal(hProf.length, 3);
  assert.ok(hProf[1] < hProf[0]);
  assert.equal(aProf.length, 1);
});

test("computeRolloverAnalysis computes wagering, theoretical loss, and EV accurately", () => {
  const blood = BETCLIC_PT_SLOTS.find((s) => s.id === "blood-suckers");
  assert.ok(blood);
  const ev = computeRolloverAnalysis(blood, {
    bonusAmount: 40,
    rolloverMultiplier: 25,
    contributionPct: 100,
    betPerSpin: 0.4,
    rtpOverride: 98,
  });

  assert.equal(ev.requiredWagering, 1000);
  assert.equal(ev.requiredSpins, 2500);
  assert.equal(ev.expectedLoss, 20);
  assert.equal(ev.expectedNetValue, 20);
  assert.ok(ev.expectedBonuses > 10);
});

test("computeSessionZScore and buildSlotSessionsCsv produce valid statistical output", () => {
  assert.equal(computeSessionZScore(0, 0, 0.01), null);
  const z = computeSessionZScore(4, 200, 0.01);
  assert.ok(z !== null && z > 1.3 && z < 1.5);

  const csv = buildSlotSessionsCsv(
    BETCLIC_PT_SLOTS,
    {
      "blood-suckers": {
        slotId: "blood-suckers",
        spins: 100,
        bonuses: 3,
        spinsSinceLastBonus: 12,
        totalWagered: 40,
        totalBonusReturned: 52.5,
        lastUpdatedAt: "2026-12-11T12:00:00.000Z",
      },
    },
    { "blood-suckers": 98 }
  );

  const lines = csv.split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes("Desvio_Sigma"));
  assert.ok(lines[1].includes("Blood Suckers"));
  assert.ok(lines[1].includes("12.50"));
});

test("rankSlotsForCurrentMoment ranks all slots cleanly and reflects strategy & live elapsed time", () => {
  const balancedAt10s = rankSlotsForCurrentMoment(BETCLIC_PT_SLOTS, {
    strategy: "balanced",
    betPerSpin: 0.4,
    sessionBudget: 20,
    elapsedSeconds: 10,
    spinCadenceSeconds: 3,
  });

  const fastBonusAt60s = rankSlotsForCurrentMoment(BETCLIC_PT_SLOTS, {
    strategy: "fast-bonus",
    betPerSpin: 0.4,
    sessionBudget: 20,
    elapsedSeconds: 60,
    spinCadenceSeconds: 3,
  });

  const highCeiling = rankSlotsForCurrentMoment(BETCLIC_PT_SLOTS, {
    strategy: "high-ceiling",
    betPerSpin: 0.2,
    sessionBudget: 100,
    elapsedSeconds: 30,
    spinCadenceSeconds: 3,
  });

  assert.equal(balancedAt10s.length, BETCLIC_PT_SLOTS.length);
  assert.equal(balancedAt10s[0].rank, 1);
  assert.ok(balancedAt10s[0].score >= balancedAt10s[1].score);
  assert.ok(fastBonusAt60s[0].metrics.liveElapsedBonusProbability > balancedAt10s[0].metrics.liveElapsedBonusProbability * 0.5);
  assert.ok(highCeiling[0].slot.maxWinMultiplier >= 5000);
});

test("evaluateSlotAgentCouncil executes 56 specialist agents (>50 active) across 7 families", () => {
  assert.equal(SLOT_AGENT_DEFINITIONS.length, 56);

  const baseline = evaluateSlotAgentCouncil(BETCLIC_PT_SLOTS, {
    strategy: "balanced",
    betPerSpin: 0.4,
    sessionBudget: 20,
    elapsedSeconds: 30,
    spinCadenceSeconds: 3,
  });

  assert.equal(baseline.totalAgents, 56);
  assert.ok(baseline.activeVotingAgents >= 51, `expected >50 active agents, got ${baseline.activeVotingAgents}`);
  assert.equal(baseline.familySummaries.length, 7);
  assert.ok(baseline.topPick !== null);
  assert.equal(baseline.ranking[0].rank, 1);

  const withEmpirical = evaluateSlotAgentCouncil(BETCLIC_PT_SLOTS, {
    strategy: "fast-bonus",
    anteBetActive: true,
    betPerSpin: 0.4,
    sessionBudget: 50,
    elapsedSeconds: 90,
    spinCadenceSeconds: 3,
    sessions: {
      "blood-suckers": {
        slotId: "blood-suckers",
        spins: 45,
        bonuses: 3,
        spinsSinceLastBonus: 5,
        totalWagered: 18,
        totalBonusReturned: 32,
        lastUpdatedAt: "2026-12-11T12:00:00.000Z",
      },
    },
  });

  assert.equal(withEmpirical.activeVotingAgents, 56);
  assert.equal(withEmpirical.abstainingAgents, 0);

  const plan = buildMultiSlotSessionPlan(withEmpirical.ranking, {
    sessionBudget: 100,
    betPerSpin: 0.4,
    anteBetActive: true,
    spinCadenceSeconds: 3,
  });
  assert.ok(plan);
  assert.equal(plan.stages.length, 3);
  const sumBudget = plan.stages.reduce((acc, s) => acc + s.allocatedBudget, 0);
  assert.equal(sumBudget, 100);
  assert.ok(plan.combinedBonusProbability > 0.7 && plan.combinedBonusProbability <= 0.999);
});

test("formatSlotProbabilityPct and formatDurationCompact format values cleanly", () => {
  assert.equal(formatSlotProbabilityPct(0.02326, 2), "2,33%");
  assert.equal(formatSlotProbabilityPct(0, 2), "0,00%");
  assert.equal(formatDurationCompact(65), "01:05");
  assert.equal(formatDurationCompact(3661), "1:01:01");
});




