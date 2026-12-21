import test from "node:test";
import assert from "node:assert/strict";
import {
  BETCLIC_PT_SLOTS,
  buildSlotSessionsCsv,
  compareAnteBetEfficiency,
  computeBonusHuntBreakEven,
  computeCumulativeBonusProbability,
  computeOptimalSlotSessionPlan,
  computeRolloverAnalysis,
  computeSessionZScore,
  computeSlotBonusForecast,
  computeSlotBonusMetrics,
  computeSlotFidelityAudit,
  computeSlotSessionRiskMetrics,
  formatDurationCompact,
  formatSlotProbabilityPct,
  getSlotRtpProfiles,
  mergeSlotSessions,
  rankSlotsForCurrentMoment,
  reclockSlotBonusForecast,
  runSlotMonteCarlo,
  spinsForTargetProbability,
  type SlotSessionStats,
} from "./betclic-slots.ts";
import {
  buildMultiSlotSessionPlan,
  evaluateSlotAgentCouncil,
  SLOT_AGENT_DEFINITIONS,
} from "./slot-agents.ts";

test("BETCLIC_PT_SLOTS catalog has 110+ unique entries across 12 studios including 18+ Natal slots", () => {
  assert.ok(BETCLIC_PT_SLOTS.length >= 110, `expected >=110 slots, got ${BETCLIC_PT_SLOTS.length}`);
  const providers = new Set(BETCLIC_PT_SLOTS.map((s) => s.provider));
  assert.equal(providers.size, 12, `expected 12 studios, got ${providers.size}`);
  const natalSlots = BETCLIC_PT_SLOTS.filter((s) => s.seasonalTag === "Natal");
  assert.ok(natalSlots.length >= 18, `expected >=18 Natal slots, got ${natalSlots.length}`);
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
  if (!gates1000) throw new Error("Expected gates-of-olympus-1000 in catalog");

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
  assert.ok(normal.next60sProbability > 0 && normal.next5mProbability > normal.next60sProbability);
  assert.ok(ante.expectedBonusesPerHour > normal.expectedBonusesPerHour);
  assert.ok(ante.expectedHourlyLossEur > normal.expectedHourlyLossEur);

  const loweredRtp = computeSlotBonusMetrics(gates1000, {
    betPerSpin: 0.4,
    spinCadenceSeconds: 3,
    rtpOverride: 94.5,
  });
  assert.ok(loweredRtp.expectedHourlyLossEur > normal.expectedHourlyLossEur);

  assert.ok(normal.spinsFor25Pct < normal.spinsFor50Pct);
  assert.ok(normal.spinsFor90Pct < normal.spinsFor95Pct);
  assert.ok(normal.next15mProbability > normal.next5mProbability);
  assert.ok(normal.next200SpinsProbability > normal.next100SpinsProbability);
  assert.ok(
    normal.confidenceInterval95.lowerPct < normal.perSpinProbability * 100 &&
      normal.confidenceInterval95.upperPct > normal.perSpinProbability * 100
  );
  assert.ok(normal.certaintyScore >= 45 && normal.certaintyScore <= 98);

  const withEmpiricalSample = computeSlotBonusMetrics(gates1000, {
    betPerSpin: 0.4,
    session: {
      slotId: gates1000.id,
      spins: 240,
      bonuses: 3,
      spinsSinceLastBonus: 18,
      totalWagered: 96,
      totalBonusReturned: 60,
      lastUpdatedAt: "2026-12-11T12:00:00.000Z",
    },
  });
  assert.ok(withEmpiricalSample.posteriorPerSpinProbability > normal.perSpinProbability);
  assert.ok(withEmpiricalSample.certaintyScore > normal.certaintyScore);
});

test("runSlotMonteCarlo simulates deterministic distribution with reproducible bucket counts", () => {
  const blood = BETCLIC_PT_SLOTS.find((s) => s.id === "blood-suckers");
  if (!blood) throw new Error("Expected blood-suckers in catalog");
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
  if (!pragmatic || !hacksaw || !amusnet) throw new Error("Expected studio entries in catalog");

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
  if (!blood) throw new Error("Expected blood-suckers in catalog");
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

test("evaluateSlotAgentCouncil executes 128 specialist agents across 16 families with certainty metrics", () => {
  assert.equal(SLOT_AGENT_DEFINITIONS.length, 128);

  const baseline = evaluateSlotAgentCouncil(BETCLIC_PT_SLOTS, {
    strategy: "balanced",
    betPerSpin: 0.4,
    sessionBudget: 20,
    elapsedSeconds: 30,
    spinCadenceSeconds: 3,
    nowMs: Date.UTC(2026, 11, 14, 15, 0, 0),
  });

  assert.equal(baseline.totalAgents, 128);
  assert.ok(baseline.activeVotingAgents >= 122, `expected >=122 active agents, got ${baseline.activeVotingAgents}`);
  assert.equal(baseline.familySummaries.length, 16);
  assert.ok(baseline.certaintyIndexPct >= 50 && baseline.certaintyIndexPct <= 99);
  assert.ok(baseline.topPick !== null);
  assert.equal(baseline.ranking[0].rank, 1);
  assert.ok(baseline.ranking[0].familyMajorityCount >= 1);
  assert.ok(baseline.ranking[0].forecast.eta.bestWindowClockLabel.length >= 5);
  assert.ok(baseline.ranking[0].forecast.quantity.expectedBonusesInBudget > 0);

  const withEmpirical = evaluateSlotAgentCouncil(BETCLIC_PT_SLOTS, {
    strategy: "fast-bonus",
    anteBetActive: true,
    betPerSpin: 0.4,
    sessionBudget: 50,
    elapsedSeconds: 90,
    spinCadenceSeconds: 3,
    nowMs: Date.UTC(2026, 11, 14, 15, 0, 0),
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

  assert.equal(withEmpirical.activeVotingAgents, 128);
  assert.equal(withEmpirical.abstainingAgents, 0);

  const plan = buildMultiSlotSessionPlan(withEmpirical.ranking, {
    sessionBudget: 100,
    betPerSpin: 0.4,
    anteBetActive: true,
    spinCadenceSeconds: 3,
  });
  if (!plan) throw new Error("Expected non-null multi-slot session plan");
  assert.equal(plan.stages.length, 3);
  const sumBudget = plan.stages.reduce((acc, s) => acc + s.allocatedBudget, 0);
  assert.equal(sumBudget, 100);
  assert.ok(plan.combinedBonusProbability > 0.7 && plan.combinedBonusProbability <= 0.999);

  const natalOnly = BETCLIC_PT_SLOTS.filter((s) => s.seasonalTag === "Natal");
  const natalCouncil = evaluateSlotAgentCouncil(natalOnly, {
    strategy: "balanced",
    betPerSpin: 0.4,
    sessionBudget: 30,
    elapsedSeconds: 45,
    spinCadenceSeconds: 3,
  });
  assert.equal(natalCouncil.ranking.length, natalOnly.length);
  assert.ok(natalCouncil.topPick?.slot.seasonalTag === "Natal");
});

test("formatSlotProbabilityPct and formatDurationCompact format values cleanly", () => {
  assert.equal(formatSlotProbabilityPct(0.02326, 2), "2,33%");
  assert.equal(formatSlotProbabilityPct(0, 2), "0,00%");
  assert.equal(formatDurationCompact(65), "01:05");
  assert.equal(formatDurationCompact(3661), "1:01:01");
});

test("computeSlotSessionRiskMetrics evaluates risk of ruin, safe bet presets, and stop/target levels", () => {
  const highVolSlot = BETCLIC_PT_SLOTS.find((s) => s.volatility === "Extrema") ?? BETCLIC_PT_SLOTS[0];

  const smallBank = computeSlotSessionRiskMetrics(highVolSlot, {
    betPerSpin: 1.5,
    sessionBudget: 15,
  });
  const deepBank = computeSlotSessionRiskMetrics(highVolSlot, {
    betPerSpin: 0.2,
    sessionBudget: 120,
  });

  assert.equal(smallBank.slotId, highVolSlot.id);
  assert.ok(smallBank.riskOfRuinSessionPct > deepBank.riskOfRuinSessionPct);
  assert.ok(smallBank.riskOfRuin20SpinsPct > 0);
  assert.equal(deepBank.riskOfRuin20SpinsPct, 0);
  assert.ok(deepBank.maxSafeBetPerSpinEur >= smallBank.maxSafeBetPerSpinEur);
  assert.ok(smallBank.maxSafeBetPerSpinEur >= 0.1);
  assert.ok(deepBank.maxSafeBetPerSpinEur <= 120 * 0.02 + 1e-9);
  for (const slot of BETCLIC_PT_SLOTS) {
    assert.ok(computeSlotSessionRiskMetrics(slot, { sessionBudget: 20 }).maxSafeBetPerSpinEur <= 0.4 + 1e-9);
  }
  assert.ok(deepBank.recommendedStopLossEur > 0 && deepBank.recommendedStopLossEur <= 120);
  assert.ok(deepBank.recommendedTakeProfitEur > 120);
  assert.equal(deepBank.bankrollHealthLabel, "Confortável");
});

test("computeSlotBonusForecast computes monotonic clock ETAs, cycle status, and Poisson bonus counts", () => {
  const gates = BETCLIC_PT_SLOTS.find((s) => s.id === "gates-of-olympus-1000") ?? BETCLIC_PT_SLOTS[0];
  const baseNow = Date.UTC(2026, 11, 14, 15, 0, 0);

  const initial = computeSlotBonusForecast(gates, {
    betPerSpin: 0.4,
    sessionBudget: 50,
    elapsedSeconds: 0,
    spinCadenceSeconds: 3,
    nowMs: baseNow,
  });

  assert.ok(initial.eta.medianEtaSeconds <= initial.eta.meanEtaSeconds);
  assert.ok(initial.eta.meanEtaSeconds <= initial.eta.likelyWindowEndSeconds);
  assert.ok(initial.eta.likelyWindowEndSeconds <= initial.eta.p90EtaSeconds);
  assert.match(initial.eta.medianEtaClock, /^\d{2}:\d{2}$/);
  assert.match(initial.eta.p90EtaClock, /^\d{2}:\d{2}$/);
  assert.ok(initial.eta.next30mProbability > initial.eta.next10mProbability);

  assert.equal(initial.cycle.cycleProgressPct, 0);
  assert.equal(initial.cycle.statusTone, "neutral");

  assert.ok(initial.quantity.expectedBonusesInBudget > 0);
  assert.ok(
    Math.abs(initial.quantity.probZeroBonuses + initial.quantity.probAtLeast1Bonus - 1) <= 0.001
  );
  assert.ok(initial.quantity.probAtLeast1Bonus >= initial.quantity.probAtLeast2Bonuses);
  assert.ok(initial.quantity.probAtLeast2Bonuses >= initial.quantity.probAtLeast3Bonuses);
  assert.ok(initial.quantity.estimatedBonusAvgMult >= 12);
  assert.ok(initial.quantity.estimatedBonusTotalEur > 0);

  const shifted = reclockSlotBonusForecast(initial, baseNow + 60 * 60 * 1000);
  assert.notEqual(shifted.eta.medianEtaClock, initial.eta.medianEtaClock);

  const midCycleSpins = Math.ceil(gates.bonusFrequencySpins * 0.65);
  const activeCycle = computeSlotBonusForecast(gates, {
    betPerSpin: 0.4,
    sessionBudget: 50,
    spinCadenceSeconds: 3,
    nowMs: baseNow,
    session: {
      slotId: gates.id,
      spins: midCycleSpins,
      bonuses: 0,
      spinsSinceLastBonus: midCycleSpins,
      totalWagered: Number((midCycleSpins * 0.4).toFixed(2)),
      totalBonusReturned: 0,
      lastUpdatedAt: "2026-12-14T15:00:00.000Z",
    },
  });
  assert.ok(activeCycle.cycle.cycleProgressPct >= 50);
  assert.equal(activeCycle.cycle.statusTone, "positive");
  assert.equal(activeCycle.cycle.cycleSource, "sessão real");
  assert.ok(activeCycle.cycle.spinsRemainingToMean < initial.cycle.spinsRemainingToMean);

  const droughtSpins = Math.ceil(gates.bonusFrequencySpins * 0.95);
  const droughtCycle = computeSlotBonusForecast(gates, {
    betPerSpin: 0.4,
    sessionBudget: 50,
    spinCadenceSeconds: 3,
    nowMs: baseNow,
    session: {
      slotId: gates.id,
      spins: droughtSpins,
      bonuses: 0,
      spinsSinceLastBonus: droughtSpins,
      totalWagered: Number((droughtSpins * 0.4).toFixed(2)),
      totalBonusReturned: 0,
      lastUpdatedAt: "2026-12-14T15:00:00.000Z",
    },
  });
  assert.ok(droughtCycle.cycle.cycleProgressPct >= 90);
  assert.equal(droughtCycle.cycle.statusTone, "warning");
});

test("runSlotMonteCarlo conserves target RTP across high-RTP and frequent-respin slots", () => {
  const blood = BETCLIC_PT_SLOTS.find((s) => s.id === "blood-suckers");
  const starburst = BETCLIC_PT_SLOTS.find((s) => s.id === "starburst");
  if (!blood || !starburst) throw new Error("Expected blood-suckers and starburst in catalog");

  const makeRng = (initial: number) => {
    let s = initial >>> 0;
    return () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  };

  const bloodMc = runSlotMonteCarlo(blood, {
    betPerSpin: 0.4,
    sessionBudget: 40,
    trials: 3000,
    rng: makeRng(1337),
  });
  const starburstMc = runSlotMonteCarlo(starburst, {
    betPerSpin: 0.4,
    sessionBudget: 40,
    trials: 3000,
    rng: makeRng(4242),
  });

  assert.ok(
    Math.abs(bloodMc.simulatedRtpPct - blood.rtpDefault) < 3.5,
    `blood-suckers simulatedRtpPct ${bloodMc.simulatedRtpPct} drifted from ${blood.rtpDefault}`
  );
  assert.ok(
    Math.abs(starburstMc.simulatedRtpPct - starburst.rtpDefault) < 3.5,
    `starburst simulatedRtpPct ${starburstMc.simulatedRtpPct} drifted from ${starburst.rtpDefault}`
  );
});

test("computeSlotFidelityAudit quantifies source basis, (i) RTP confirmation, and 95% spin bounds", () => {
  const gates = BETCLIC_PT_SLOTS.find((s) => s.id === "gates-of-olympus-1000");
  const amusnet = BETCLIC_PT_SLOTS.find((s) => s.provider === "Amusnet");
  const trackerSlot = BETCLIC_PT_SLOTS.find(
    (s) => s.dataBasis === "Amostra agregada de trackers"
  );
  if (!gates || !amusnet || !trackerSlot) throw new Error("Expected fidelity audit fixture slots");

  const singleRtpAudit = computeSlotFidelityAudit(amusnet, {
    betPerSpin: 0.4,
    spinCadenceSeconds: 3,
  });
  assert.equal(singleRtpAudit.isSingleRtpStudio, true);
  assert.equal(singleRtpAudit.rtpStatusLabel, "RTP fixo (perfil único)");

  const unconfirmed = computeSlotFidelityAudit(gates, {
    betPerSpin: 0.4,
    spinCadenceSeconds: 3,
  });
  assert.equal(unconfirmed.isSingleRtpStudio, false);
  assert.equal(unconfirmed.rtpConfirmed, false);
  assert.equal(unconfirmed.frequencyUncertaintyPct, 6);
  assert.ok(unconfirmed.minPossibleRtp < unconfirmed.maxPossibleRtp);
  assert.ok(unconfirmed.worstCaseHourlyLossEur > 0);
  assert.ok(
    unconfirmed.meanSpinsConfidenceLow <= gates.bonusFrequencySpins &&
      unconfirmed.meanSpinsConfidenceHigh >= gates.bonusFrequencySpins
  );

  const confirmedWithSample = computeSlotFidelityAudit(gates, {
    betPerSpin: 0.4,
    spinCadenceSeconds: 3,
    rtpOverride: 96.5,
    session: {
      slotId: gates.id,
      spins: 120,
      bonuses: 1,
      spinsSinceLastBonus: 20,
      totalWagered: 48,
      totalBonusReturned: 30,
      lastUpdatedAt: "2026-12-14T15:00:00.000Z",
    },
  });
  assert.equal(confirmedWithSample.rtpConfirmed, true);
  assert.ok(confirmedWithSample.fidelityScore > unconfirmed.fidelityScore);
  assert.ok(confirmedWithSample.frequencyUncertaintyPct < unconfirmed.frequencyUncertaintyPct);

  const trackerAudit = computeSlotFidelityAudit(trackerSlot, {
    betPerSpin: 0.4,
    spinCadenceSeconds: 3,
  });
  assert.equal(trackerAudit.dataSourceLabel, "Amostra agregada de trackers");
  assert.equal(trackerAudit.frequencyUncertaintyPct, 18);
  assert.ok(trackerAudit.fidelityScore < confirmedWithSample.fidelityScore);
});

test("expanded catalog has 130+ unique slots and exact Ante / Bonus Hunt / Session Plan math", () => {
  assert.ok(BETCLIC_PT_SLOTS.length >= 130, `expected >= 130 slots, got ${BETCLIC_PT_SLOTS.length}`);
  const ids = new Set(BETCLIC_PT_SLOTS.map((s) => s.id));
  assert.equal(ids.size, BETCLIC_PT_SLOTS.length);

  const anteSlot = BETCLIC_PT_SLOTS.find((s) => s.id === "big-bass-mission-fishin")!;
  const noAnteSlot = BETCLIC_PT_SLOTS.find((s) => s.id === "barber-shop-uncut")!;

  const cmp = compareAnteBetEfficiency(anteSlot, { betPerSpin: 0.4, sessionBudget: 20 });
  assert.equal(cmp.supported, true);
  assert.equal(cmp.verdict, "vantajosa");
  assert.ok(cmp.hourlyLossDeltaEur > 0);

  const noCmp = compareAnteBetEfficiency(noAnteSlot);
  assert.equal(noCmp.supported, false);
  assert.equal(noCmp.verdict, "indisponivel");

  const hunt = computeBonusHuntBreakEven(
    [{ betPerSpinEur: 0.4 }, { betPerSpinEur: 0.6 }, { betPerSpinEur: 1.0 }],
    180,
    40
  );
  assert.equal(hunt.remainingNeededEur, 140);
  assert.equal(hunt.totalRemainingStakeEur, 2);
  assert.equal(hunt.requiredAverageMultiplierX, 70);
  assert.equal(hunt.status, "exequivel");

  const cleared = computeBonusHuntBreakEven([{ betPerSpinEur: 0.4 }], 50, 60);
  assert.equal(cleared.status, "lucro_garantido");

  const plan = computeOptimalSlotSessionPlan(noAnteSlot, { sessionBudgetEur: 30 });
  assert.ok(plan.stopLossEur > 0 && plan.stopLossEur <= 30);
  assert.ok(plan.takeProfitEur > 30);
  assert.ok(plan.expectedLossPerHourEur > 0);
  assert.ok(Math.abs(plan.probBonusBeforeBustPct + plan.riskOfZeroBonusPct - 100) <= 0.2);
});

