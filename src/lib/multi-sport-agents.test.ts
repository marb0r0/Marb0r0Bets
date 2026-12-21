import test from "node:test";
import assert from "node:assert/strict";
import {
  MULTI_SPORT_AGENT_SPECS,
  analyzeMultiSportTelemetry,
  computeMultiSportAgentWeights,
  computePythagoreanWinPct,
  decorrelateMultiSportVotes,
  evaluateMultiSportPrecisionShield,
  pythagoreanExponentForSport,
} from "./multi-sport-agents.ts";
import { evaluateMultiSportEvent, type MultiSportAgentVote } from "./multi-sport.ts";
import { applySportQualityGate } from "./multi-sport-gates.ts";
import { computeMultiSportConfidenceBuckets } from "./multi-sport-calibration.ts";
import { createMultiSportForecastSnapshot } from "./multi-sport-ledger.ts";

test("MULTI_SPORT_AGENT_SPECS registers 70 autonomous agents (6 core + 64 specialized) across 6 families", () => {
  assert.equal(MULTI_SPORT_AGENT_SPECS.length, 70);
  const core = MULTI_SPORT_AGENT_SPECS.filter((a) => a.kind === "core");
  const specialized = MULTI_SPORT_AGENT_SPECS.filter((a) => a.kind === "specialized");
  assert.equal(core.length, 6);
  assert.equal(specialized.length, 64);
  const families = new Set(MULTI_SPORT_AGENT_SPECS.map((a) => a.family));
  assert.equal(families.size, 6);
  const ids = new Set(MULTI_SPORT_AGENT_SPECS.map((a) => a.id));
  assert.equal(ids.size, 70);
});

test("computes sport-calibrated Pythagorean expectations", () => {
  assert.equal(pythagoreanExponentForSport("basketball"), 13.91);
  assert.equal(pythagoreanExponentForSport("hockey"), 2.15);
  assert.equal(pythagoreanExponentForSport("baseball"), 1.83);
  assert.equal(pythagoreanExponentForSport("american-football"), 2.37);

  const nbaPct = computePythagoreanWinPct(118.4, 107.1, "basketball");
  const nhlPct = computePythagoreanWinPct(3.6, 2.5, "hockey");
  assert.ok(nbaPct !== null && nbaPct > 0.75);
  assert.ok(nhlPct !== null && nhlPct > 0.65 && nhlPct < 0.75);
  assert.equal(computePythagoreanWinPct(null, 100, "basketball"), null);
});

test("decorrelates agent votes across families with 1/sqrt(k) and learned weights", () => {
  const votes = [
    { id: "a1", agent: "A1", family: "Força estrutural" as const, status: "executed" as const, vote: "home" as const, confidence: 0.72, reason: "r1" },
    { id: "a2", agent: "A2", family: "Força estrutural" as const, status: "executed" as const, vote: "home" as const, confidence: 0.70, reason: "r2" },
    { id: "a3", agent: "A3", family: "Força estrutural" as const, status: "executed" as const, vote: "home" as const, confidence: 0.68, reason: "r3" },
    { id: "a4", agent: "A4", family: "Forma e contexto" as const, status: "executed" as const, vote: "home" as const, confidence: 0.74, reason: "r4" },
    { id: "m1", agent: "M1", family: "Mercados e preços" as const, status: "executed" as const, vote: "away" as const, confidence: 0.62, reason: "r5" },
    { id: "w1", agent: "W1", family: "Ritmo live & risco" as const, status: "waiting" as const, vote: "neutro" as const, confidence: 0, reason: "wait" },
  ];
  const cons = decorrelateMultiSportVotes(votes);
  assert.equal(cons.executedAgents, 5);
  assert.equal(cons.waitingVotes, 1);
  assert.equal(cons.homeVotes, 4);
  assert.equal(cons.awayVotes, 1);
  assert.equal(cons.decisiveFamiliesCount, 3);
  assert.equal(cons.topSide, "home");
  assert.ok(cons.weightedConsensusPct >= 70 && cons.meetsThreshold70);

  // If market family had boosted learned weight and force family penalized, consensus shifts cleanly
  const shifted = decorrelateMultiSportVotes(votes, { "mercados e preços": 1.35, "força estrutural": 0.65 });
  assert.ok(shifted.weightedConsensusPct < cons.weightedConsensusPct);
});

test("closed-loop computeMultiSportAgentWeights reinforces winning agents and penalizes poor agents", () => {
  const records = Array.from({ length: 10 }, (_, idx) => {
    const snap = createMultiSportForecastSnapshot({
      id: `snap-nba-${idx}`,
      event: {
        id: `nba-${idx}`,
        sport: "basketball",
        competition: "NBA",
        start: "2026-11-20T02:00:00Z",
        phase: "pre",
        detail: "Agendado",
        home: "Team H",
        away: "Team A",
        homeScore: null,
        awayScore: null,
        odds: {
          provider: "DraftKings",
          homeOdds: 1.72,
          awayOdds: 2.38,
          details: null,
          overUnder: null,
          fairHome: 0.58,
          fairAway: 0.42,
          overround: 1.00,
        },
      },
      modelVersion: "ms-v3",
      probabilityHome: 0.65,
      probabilityAway: 0.35,
      forecastAt: "2026-11-19T22:00:00Z",
      agentVotesSummary: [
        { id: "ms-strength", family: "Força estrutural", vote: "home", confidence: 0.78 },
        { id: "ms-ml-steam", family: "Mercados e preços", vote: "away", confidence: 0.76 },
      ],
    });
    assert.ok(snap);
    return {
      ...snap,
      status: "settled" as const,
      result: "home" as const,
      settledAt: "2026-11-20T05:00:00Z",
    };
  });

  const learned = computeMultiSportAgentWeights(records, "basketball");
  assert.ok(learned.agentWeights["ms-strength"] > 1.08);
  assert.ok(learned.agentWeights["ms-ml-steam"] < 0.92);
  const strengthStat = learned.stats.find((s) => s.id === "ms-strength");
  const steamStat = learned.stats.find((s) => s.id === "ms-ml-steam");
  assert.equal(strengthStat?.status, "reforçado");
  assert.equal(steamStat?.status, "penalizado");
  assert.equal(strengthStat?.hits, 10);
  assert.equal(steamStat?.hits, 0);

  const buckets = computeMultiSportConfidenceBuckets(records, "basketball");
  assert.equal(buckets.find((b) => b.label === "58%–66%")?.count, 10);
  assert.equal(buckets.find((b) => b.label === "58%–66%")?.realizedRate, 1);
});

test("applies expanded sport quality gates for hockey, nfl, mlb, and mma", () => {
  const validEvidence = {
    sampleSize: 120,
    brier: 0.2,
    marketBrier: 0.22,
    logLoss: 0.58,
    marketLogLoss: 0.61,
  };
  const nhlPass = applySportQualityGate({
    sport: "hockey",
    edge: 0.045,
    probability: 0.61,
    historicalMatches: 18,
    consensusPct: 0.76,
    walkForwardEvidence: validEvidence,
  });
  assert.equal(nhlPass.pass, true);
  assert.equal(nhlPass.cautions.length, 0);
  assert.equal(nhlPass.config.label, "Hóquei no Gelo");

  const nflBlocked = applySportQualityGate({
    sport: "american-football",
    edge: 0.02,
    probability: 0.55,
    historicalMatches: 6,
    consensusPct: 0.6,
  });
  assert.equal(nflBlocked.pass, false);
  assert.equal(nflBlocked.lockedMultiSport, true);
  assert.ok(nflBlocked.cautions.length >= 1);

  const nflWithCautions = applySportQualityGate({
    sport: "american-football",
    edge: 0.04,
    probability: 0.5,
    historicalMatches: 5,
    consensusPct: 0.5,
    walkForwardEvidence: validEvidence,
  });
  assert.equal(nflWithCautions.pass, false);
  assert.ok(nflWithCautions.cautions.length >= 3);
});

test("analyzes ESPN boxscore telemetry and populates 70-agent fullCouncil with Grand Slam BO5 Markov", () => {
  const tele = analyzeMultiSportTelemetry({
    status: "available",
    eventId: "nhl-t1",
    teamStats: [
      { name: "Shots on Goal", home: "36", away: "24" },
      { name: "Faceoff %", home: "56.0%", away: "44.0%" },
    ],
    injuries: [],
    predictor: null,
    seasonSeriesSummary: null,
    lineMovement: null,
  });
  assert.equal(tele.comparisonsCount, 2);
  assert.ok(tele.netHomeEdge > 0.03);

  const gsAnalysis = evaluateMultiSportEvent({
    id: "gs-1",
    sport: "tennis",
    competition: "Wimbledon",
    espnSport: "tennis",
    espnSlug: "atp",
    start: "2026-11-26T14:00:00Z",
    phase: "pre",
    detail: "Agendado",
    home: "Carlos Alcaraz",
    away: "Jannik Sinner",
    homeScore: null,
    awayScore: null,
    homeRecord: "42-6",
    awayRecord: "38-9",
    odds: { provider: "DraftKings", homeOdds: 1.68, awayOdds: 2.28, details: null, overUnder: null, fairHome: 0.57, fairAway: 0.43, overround: 1.03 },
  });
  assert.ok(gsAnalysis);
  assert.equal(gsAnalysis.agentCouncil?.length, 6);
  assert.equal(gsAnalysis.specializedCouncil?.length, 64);
  assert.equal(gsAnalysis.fullCouncil?.length, 70);
  // Pre-match live & spread agents remain waiting when spread/live inputs are absent
  assert.equal(gsAnalysis.specializedCouncil?.find((a) => a.id === "ms-live-totals-pace-projection")?.status, "waiting");
  assert.equal(gsAnalysis.specializedCouncil?.find((a) => a.id === "ms-underdog-plus-spread-shield")?.status, "waiting");
  assert.equal(gsAnalysis.specializedCouncil?.find((a) => a.id === "ms-home-away-split-pressure")?.status, "executed");
  assert.ok(gsAnalysis.markovSets && gsAnalysis.markovSets.expectedSets > 3.2);
  assert.ok(gsAnalysis.reliabilityBreakdown && ["A+", "A", "B", "C"].includes(gsAnalysis.reliabilityBreakdown.grade));
  assert.equal(gsAnalysis.validationStatus, "unvalidated");
  assert.equal(gsAnalysis.bestPlay, null);
  assert.equal(gsAnalysis.kellyFraction, 0);

  const shield = evaluateMultiSportPrecisionShield({
    votes: gsAnalysis.fullCouncil!,
    consensus: gsAnalysis.decorrelatedConsensus!,
    qualityGatePass: gsAnalysis.qualityGate?.pass ?? false,
  });
  assert.ok(["Máxima Precisão", "Alta Precisão", "Padrão", "Retido"].includes(shield.tier));
});

test("unlocks validated recommendation only when validationReport.eligible is true", () => {
  const validated = evaluateMultiSportEvent(
    {
      id: "nba-val-1",
      sport: "basketball",
      competition: "NBA",
      espnSport: "basketball",
      espnSlug: "nba",
      start: "2026-11-26T23:00:00Z",
      phase: "pre",
      detail: "Agendado",
      home: "Boston Celtics",
      away: "Miami Heat",
      homeScore: null,
      awayScore: null,
      homeRecord: "18-3",
      awayRecord: "9-11",
      odds: { provider: "DraftKings", homeOdds: 1.65, awayOdds: 2.35, overUnder: 221.5, details: "BOS -4.5", fairHome: 0.585, fairAway: 0.415, overround: 1.03 },
    },
    {
      validationReport: {
        sport: "basketball",
        competition: null,
        model: { observations: 120, brier: 0.19, logLoss: 0.57, accuracy: 0.72 },
        market: { observations: 120, brier: 0.22, logLoss: 0.62, accuracy: 0.65 },
        eligible: true,
        reason: "120 jogos resolvidos fora da amostra.",
      },
    }
  );
  assert.ok(validated);
  assert.equal(validated.validationStatus, "validated");
  assert.equal(validated.recommendationStatus, "validated_ready");
  assert.ok(validated.bestPlay && validated.bestPlay.includes("Boston Celtics"));
  assert.ok(validated.kellyFraction > 0 && validated.kellyFraction <= 0.05);
  assert.equal(validated.supervisor?.decision, "Prosseguir (Validado)");
});

test("multi-sport agents avoid home underdog bias, audit-agent double counting, and live blowout false signals", () => {
  // 1) Home underdog vs strong away favorite -> ms-home-court, ms-sample-reliability, ms-vig-audit stay neutro
  const roadFav = evaluateMultiSportEvent({
    id: "nba-road-fav",
    sport: "basketball",
    competition: "NBA",
    espnSport: "basketball",
    espnSlug: "nba",
    start: "2026-11-26T23:00:00Z",
    phase: "pre",
    detail: "Agendado",
    home: "Detroit Pistons",
    away: "Boston Celtics",
    homeScore: null,
    awayScore: null,
    homeRecord: "5-16",
    awayRecord: "18-3",
    odds: { provider: "DraftKings", homeOdds: 3.1, awayOdds: 1.38, details: null, overUnder: null, fairHome: 0.31, fairAway: 0.69, overround: 1.05 },
  });
  const specializedCouncil = roadFav?.specializedCouncil;
  if (!specializedCouncil) throw new Error("Expected specializedCouncil");
  for (const id of ["ms-home-court", "ms-sample-reliability", "ms-vig-audit"]) {
    const voteEntry: MultiSportAgentVote | undefined = specializedCouncil.find((a) => a.id === id);
    if (!voteEntry) throw new Error(`missing ${id}`);
    assert.equal(voteEntry.vote, "neutro", `${id} must vote neutro on road favorite / audit`);
  }

  // 2) Live blowout (-24 pts in Q4) where trailing home wins Q4 32-24 in garbage time
  const blowoutNba = evaluateMultiSportEvent(
    {
      id: "nba-blowout",
      sport: "basketball",
      competition: "NBA",
      espnSport: "basketball",
      espnSlug: "nba",
      start: "2026-11-26T23:00:00Z",
      phase: "in",
      detail: "Q4 02:10",
      home: "Charlotte Hornets",
      away: "Boston Celtics",
      homeScore: "92",
      awayScore: "116",
      homeRecord: "6-14",
      awayRecord: "17-3",
      linescores: { home: ["18", "20", "22", "32"], away: ["30", "32", "30", "24"] },
    },
    {
      summary: {
        status: "available",
        eventId: "nba-blowout",
        teamStats: [{ name: "FG%", home: "51.0%", away: "46.0%" }],
        injuries: [],
        predictor: null,
        seasonSeriesSummary: null,
        lineMovement: null,
      },
    }
  );
  assert.ok(blowoutNba?.specializedCouncil);
  assert.equal(blowoutNba.specializedCouncil.find((a) => a.id === "ms-live-momentum")?.vote, "neutro");
  assert.equal(blowoutNba.specializedCouncil.find((a) => a.id === "ms-live-boxscore-edge")?.vote, "neutro");
  assert.equal(blowoutNba.specializedCouncil.find((a) => a.id === "ms-boxscore-shooting-efficiency")?.vote, "neutro");
  assert.equal(blowoutNba.specializedCouncil.find((a) => a.id === "ms-live-comeback-trap-guard")?.vote, "away");
  assert.equal(blowoutNba.specializedCouncil.find((a) => a.id === "ms-quarter-period-consistency")?.status, "executed");
  assert.equal(blowoutNba.specializedCouncil.find((a) => a.id === "ms-live-totals-pace-projection")?.status, "executed");
  assert.notEqual(blowoutNba.specializedCouncil.find((a) => a.id === "ms-live-totals-pace-projection")?.vote, "home");
});

