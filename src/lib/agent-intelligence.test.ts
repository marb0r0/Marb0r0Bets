import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  synthesizeLiveCouncil,
  synthesizePreMatchCouncil,
} from "./agent-intelligence.ts";
import type {
  AgentConsensusVote,
  LiveMatchAgentReport,
  MatchAgentReport,
} from "./agent-engine.ts";
import type { MatchView } from "./football.ts";

function makeMatch(overrides: Partial<MatchView> = {}): MatchView {
  return {
    id: "m-test-1",
    leagueId: "por.1",
    league: "Primeira Liga",
    kickoff: "2026-11-28T20:00:00Z",
    phase: "pre",
    detail: "20:00",
    home: "Benfica",
    away: "Arouca",
    homeScore: null,
    awayScore: null,
    formHome: "WWWWW",
    formAway: "WLDLL",
    homeXg: 2.18,
    awayXg: 0.72,
    modelSource: "historical-strength",
    historicalMatches: 68,
    model: { home: 0.68, draw: 0.2, away: 0.12, over25: 0.56, btts: 0.44 },
    modelRaw: { home: 0.68, draw: 0.2, away: 0.12 },
    markets: [],
    odds: { home: 1.44, draw: 4.6, away: 7.2 },
    book: "Pinnacle",
    consensus: {
      home: 0.67,
      draw: 0.21,
      away: 0.12,
      fairMarket: { home: 0.66, draw: 0.21, away: 0.13 },
      overround: 1.05,
      topOutcome: "1",
      topSelection: "Benfica",
      topProbability: 0.67,
      sameFavorite: true,
      modelWeight: 0.65,
      marketAgreement: 0.94,
      highConfluence: true,
    },
    ...overrides,
  };
}

function makeVote(
  id: string,
  agent: string,
  family: string,
  vote: AgentConsensusVote["vote"],
  confidence = 82,
  reason = "Sinal convergente"
): AgentConsensusVote {
  return {
    id,
    agent,
    family,
    status: "executed",
    vote,
    confidence,
    reason,
  };
}

function makePreReport(votes: AgentConsensusVote[], overrides: Partial<MatchAgentReport> = {}): MatchAgentReport {
  const c1 = votes.filter((v) => v.vote === "1").length;
  const cx = votes.filter((v) => v.vote === "X").length;
  const c2 = votes.filter((v) => v.vote === "2").length;
  const cn = votes.length - c1 - cx - c2;
  const decisive = c1 + cx + c2;
  const topCount = Math.max(c1, cx, c2);
  const topOutcome: "1" | "X" | "2" | null =
    topCount === 0 ? null : topCount === c1 ? "1" : topCount === cx ? "X" : "2";
  const consensusPct = decisive > 0 ? (topCount / decisive) * 100 : 0;

  return {
    matchId: "m-test-1",
    match: "Benfica vs Arouca",
    league: "Primeira Liga",
    kickoff: "2026-11-28T20:00:00Z",
    modelSource: "historical-strength",
    historicalMatches: 68,
    forecastAvailable: true,
    probabilities: { home: 0.68, draw: 0.2, away: 0.12 },
    rawModelProbabilities: { home: 0.69, draw: 0.19, away: 0.12 },
    topPick: { label: "1", probability: 0.68 },
    confidence: "moderada",
    reliabilityScore: 84,
    reliabilityBreakdown: {
      sampleScore: 26,
      agreementScore: 22,
      calibrationScore: 18,
      contextScore: 18,
      total: 84,
      grade: "Elevada",
    },
    entropyRatio: 0.58,
    overround: 0.032,
    kellyFraction: 0.04,
    formAnalysis: {
      home: { games: 5, wins: 4, draws: 1, losses: 0, ppg: 2.6, weightedFormScore: 0.78, streak: "VVE" },
      away: { games: 5, wins: 1, draws: 1, losses: 3, ppg: 0.8, weightedFormScore: 0.34, streak: "DDE" },
    },
    goalProfile: {
      expectedTotal: 2.9,
      xgDiff: 1.46,
      over25Prob: 0.61,
      bttsProb: 0.43,
    },
    dataQuality: ["Histórico robusto"],
    blockingFlags: [],
    agentConsensus: {
      votes,
      executedAgents: votes.length,
      totalAgents: votes.length,
      decisiveVotes: decisive,
      breakdown: { "1": c1, X: cx, "2": c2, neutro: cn },
      topOutcome,
      topSelection: topOutcome === "1" ? "Benfica" : "Arouca",
      votesForTop: topCount,
      consensusPct,
      meetsThreshold75: consensusPct >= 75,
      summary: "Consenso sólido",
    },
    recommendation: {
      action: "apostar",
      headline: "Benfica para vencer",
      targetOutcome: topOutcome,
      targetPick: "1",
      targetSelection: "Benfica",
      targetOdds: 1.44,
      modelProbability: 0.68,
      consensusProbability: 0.68,
      edge: 0.035,
      expectedValue: 0.055,
      stakePct: 2.5,
      reasons: ["xG superior e acordo elevado"],
      caution: null,
    },
    findings: [],
    marketSpecialists: [],
    coordinator: {
      activeFamilies: 6,
      dominantFamily: "Estrutural",
      conflictLevel: "baixo",
      notes: [],
    },
    valueBets: [],
    marketAudit: { status: "coherent", checks: 12, issues: [] },
    market: {
      fairHome: 1.47,
      fairDraw: 4.8,
      fairAway: 8.3,
      bestEdge: 0.035,
      bestSelection: "Benfica",
      expectedReturn: 0.055,
    },
    decision: "valor potencial",
    activeModules: 14,
    enriched: true,
    trustDiagnostics: {
      overallTrustScore: 86,
      trustGrade: "Elevada",
      crossModelAgreementPct: 93,
      avgModelTvd: 0.02,
      decisiveFamiliesCount: 6,
      consensusFractured: false,
      targetMarketDegraded: false,
      calibrationHealth: "validada",
      contextFreshness: "fresco",
      activeRisks: [],
      protectiveAdjustments: [],
    },
    ...overrides,
  } as MatchAgentReport;
}

describe("agent-intelligence", () => {
  it("produces high conviction A+/A, low entropy, zero polarization, and narrow band on clean consensus", () => {
    const votes = [
      makeVote("1", "Dixon-Coles xG", "Estrutural", "1", 88),
      makeVote("2", "Elo Dinâmico", "Estrutural", "1", 84),
      makeVote("3", "Forma Momentum", "Forma", "1", 82),
      makeVote("4", "Shin De-Vig", "Mercado", "1", 86),
      makeVote("5", "Golos Over/Under", "Golos", "1", 79),
      makeVote("6", "Onzes & Baixas", "Contexto", "1", 81),
      makeVote("7", "Supervisor Risco", "Risco", "1", 85),
    ];

    const res = synthesizePreMatchCouncil(makeMatch(), makePreReport(votes), {
      eventId: "m-test-1",
      leagueId: "por.1",
      fetchedAt: "2026-11-28T12:00:00Z",
      standings: {
        homeRank: 1,
        homePoints: 30,
        homePlayed: 11,
        homeDiff: "+20",
        awayRank: 14,
        awayPoints: 9,
        awayPlayed: 11,
        awayDiff: "-10",
      },
      lastFive: null,
      lineMovement: null,
      availability: null,
      seasonStats: null,
    });
    assert.ok(res.convictionTier === "A+" || res.convictionTier === "A");
    assert.ok(res.convictionScore >= 75);
    assert.equal(res.polarizationIndex, 0);
    assert.equal(res.shannonEntropy, 0);
    assert.equal(res.pillars.length, 6);
    assert.ok(res.credibilityInterval.halfWidthPp <= 8);
    assert.ok(res.credibilityInterval.lowProb < res.credibilityInterval.centerProb);
    assert.ok(res.credibilityInterval.highProb > res.credibilityInterval.centerProb);
    assert.equal(res.certaintyGatesTotal, 6);
    assert.equal(res.certaintyGatesPassed, 6);
    assert.equal(res.certaintyVerdict, "Alta Certeza");
    assert.equal(res.certaintyFloorProb, res.credibilityInterval.lowProb);
  });

  it("detects high polarization, widens credibility interval, and surfaces Devil's Advocate on split camps", () => {
    const cleanVotes = [
      makeVote("1", "Dixon-Coles", "Estrutural", "1", 84),
      makeVote("2", "Elo", "Estrutural", "1", 84),
      makeVote("3", "Shin", "Mercado", "1", 84),
      makeVote("4", "Forma", "Forma", "1", 84),
    ];
    const splitVotes = [
      makeVote("1", "Dixon-Coles", "Estrutural", "1", 72),
      makeVote("2", "Elo", "Estrutural", "1", 70),
      makeVote("3", "Mercado CLV", "Mercado", "2", 79, "Dinheiro forte no visitante"),
      makeVote("4", "Lesões & Fadiga", "Contexto", "2", 76, "3 baixas na defesa da casa"),
    ];

    const clean = synthesizePreMatchCouncil(makeMatch(), makePreReport(cleanVotes));
    const split = synthesizePreMatchCouncil(
      makeMatch({ historicalMatches: 12 }),
      makePreReport(splitVotes, { historicalMatches: 12, reliabilityScore: 54 })
    );

    assert.ok(split.polarizationIndex >= 90);
    assert.ok(split.shannonEntropy > 0.5);
    assert.ok(split.convictionScore < clean.convictionScore);
    assert.ok(split.credibilityInterval.halfWidthPp > clean.credibilityInterval.halfWidthPp);
    assert.match(split.devilsAdvocate, /Mercado CLV|divergem/i);
    assert.notEqual(split.certaintyVerdict, "Alta Certeza");
  });

  it("forces D (Abster) tier when blocking flags exist", () => {
    const votes = [makeVote("1", "Dixon-Coles", "Estrutural", "1", 85)];
    const blocked = synthesizePreMatchCouncil(
      makeMatch(),
      makePreReport(votes, { blockingFlags: ["Mercado degradado na calibração"] })
    );

    assert.equal(blocked.convictionTier, "D");
    assert.equal(blocked.convictionLabel, "Abster");
    assert.equal(blocked.certaintyVerdict, "Certeza Insuficiente");
    assert.match(blocked.devilsAdvocate, /Bloqueios ativos/i);
  });

  it("synthesizes live council with VAR freeze handling", () => {
    const liveMatch = makeMatch({
      phase: "in",
      detail: "67'",
      homeScore: 1,
      awayScore: 1,
    });
    const liveReport: LiveMatchAgentReport = {
      matchId: "m-test-1",
      match: "Benfica vs Arouca",
      league: "Primeira Liga",
      detail: "67'",
      minute: 67,
      phaseId: "live-segunda-parte" as LiveMatchAgentReport["phaseId"],
      forecast: {
        minute: 67,
        elapsedFraction: 0.74,
        probabilities: { home: 0.56, draw: 0.31, away: 0.13 },
        projectedFinal: { home: 1.9, away: 1.15 },
        addedMinutesEstimate: 4,
        bestMarket: { name: "Próximo golo Casa", probability: 0.52 },
        varFreezeAlert: true,
        scoreReconciled: true,
        momentumNote: "Pressão intensa",
      } as unknown as LiveMatchAgentReport["forecast"],
      modelSource: "historical-strength",
      historicalMatches: 68,
      votes: [
        makeVote("l1", "Ritmo Live", "Golos & Ritmo", "1", 81),
        makeVote("l2", "Telemetria Remates", "Telemetria", "1", 78),
        makeVote("l3", "VAR Auditor", "Risco", "X", 70, "Lance em revisão VAR"),
      ],
      executedAgents: 3,
      totalAgents: 3,
      consensus: {
        weightedConsensusPct: 68,
        effectiveIndependentSignals: 2.4,
        summary: "Vantagem casa com cautela VAR",
      } as unknown as LiveMatchAgentReport["consensus"],
      reliabilityBreakdown: {
        telemetryScore: 24,
        priorScore: 17,
        maturityScore: 16,
        syncScore: 13,
        integrityScore: 10,
        total: 80,
        grade: "Elevada",
      },
      reliabilityScore: 80,
      supervisor: {
        decision: "cautela",
        headline: "Pressão da casa aos 67'",
        reason: "Superioridade nos remates na área",
        recommendedAction: "Aguardar desfecho do VAR",
        cautions: ["Lance em revisão VAR pode anular momento"],
      } as unknown as LiveMatchAgentReport["supervisor"],
      liveStudy: {
        status: "ativo",
        blockedReason: null,
        tacticalState: "Domínio territorial",
        paceLabel: "Aberto",
        paceRatio: 1.24,
        bestPick: null,
        topOpportunities: [],
        studySummary: "Ritmo aberto",
        keyDrivers: [],
      },
      fairLiveMarkets: [],
    };

    const res = synthesizeLiveCouncil(liveMatch, liveReport);
    assert.equal(res.mode, "live");
    assert.equal(res.convictionTier, "D"); // VAR active forces Abster
    assert.match(res.devilsAdvocate, /VAR/i);
    assert.equal(res.pillars.length, 6);
  });
});
