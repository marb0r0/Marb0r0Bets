import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTONOMOUS_RUNTIME_SPECS,
  evaluatePrecisionMetaConsensus,
} from "./autonomous-agents.ts";
import { RUNTIME_AGENT_REGISTRY, auditRuntimeAgents } from "./agents.ts";
import { runLiveMatchAgents, runMatchAgents, type MatchAgentContext } from "./agent-engine.ts";
import { calculateMarketProbabilities, computeMarketConsensus, scoreMatrix, type MatchDetail, type MatchView } from "./football.ts";

const makeMatch = (over: Partial<MatchView> = {}): MatchView => {
  const m: MatchView = {
    id: over.id ?? "auto-1",
    league: over.league ?? "Liga",
    leagueId: over.leagueId ?? "por.1",
    home: over.home ?? "Casa",
    away: over.away ?? "Fora",
    kickoff: over.kickoff ?? "2099-01-01T18:00:00Z",
    phase: over.phase ?? "pre",
    detail: over.detail ?? "",
    homeScore: over.homeScore ?? null,
    awayScore: over.awayScore ?? null,
    formHome: over.formHome ?? "WWWDW",
    formAway: over.formAway ?? "LDDWL",
    model: over.model ?? { home: 0.72, draw: 0.17, away: 0.11, over25: 0.58, btts: 0.44 },
    modelRaw: over.modelRaw ?? { home: 0.72, draw: 0.17, away: 0.11 },
    markets: over.markets ?? [
      { name: "1", probability: 0.72, group: "Resultado" },
      { name: "X", probability: 0.17, group: "Resultado" },
      { name: "2", probability: 0.11, group: "Resultado" },
      { name: "1X", probability: 0.89, group: "Dupla hipótese" },
      { name: "12", probability: 0.83, group: "Dupla hipótese" },
      { name: "X2", probability: 0.28, group: "Dupla hipótese" },
      { name: "Over 2,5", probability: 0.58, group: "Total de golos" },
      { name: "Casa over 0,5", probability: 0.88, group: "Golos por equipa" },
      { name: "Fora over 0,5", probability: 0.52, group: "Golos por equipa" },
    ],
    homeXg: over.homeXg ?? 2.1,
    awayXg: over.awayXg ?? 0.7,
    odds: over.odds === undefined ? { home: 1.65, draw: 4.1, away: 5.4 } : over.odds,
    book: over.book ?? "Book",
    modelSource: over.modelSource ?? "historical-strength",
    historicalMatches: over.historicalMatches ?? 40,
    historicalHomeMatches: over.historicalHomeMatches ?? 20,
    historicalAwayMatches: over.historicalAwayMatches ?? 20,
  };
  return { ...m, consensus: over.consensus ?? computeMarketConsensus(m) };
};

test("autonomous specialists add 158 unique conditional runtime agents with 1:1 registry parity", () => {
  assert.ok(AUTONOMOUS_RUNTIME_SPECS.length >= 158);
  assert.equal(AUTONOMOUS_RUNTIME_SPECS.length, 158);
  const preCount = AUTONOMOUS_RUNTIME_SPECS.filter((s) => s.phase === "pregame").length;
  const liveCount = AUTONOMOUS_RUNTIME_SPECS.filter((s) => s.phase === "live").length;
  assert.equal(preCount, 100);
  assert.equal(liveCount, 58);

  const audit = auditRuntimeAgents();
  assert.equal(audit.total, 195);
  assert.deepEqual(audit.duplicateIds, []);
  assert.equal(audit.conditionalExecution, true);

  const regIds = new Set(RUNTIME_AGENT_REGISTRY.map((r) => r.id));
  for (const spec of AUTONOMOUS_RUNTIME_SPECS) {
    assert.ok(regIds.has(spec.id), `Missing ${spec.id} in RUNTIME_AGENT_REGISTRY`);
  }
});

test("runtime pre-match and live votes match the registry and honor evidence statuses", () => {
  const preMatch = runMatchAgents(makeMatch()).agentConsensus.votes;
  const liveMatch = runLiveMatchAgents(
    makeMatch({
      phase: "in",
      kickoff: "2025-01-01T18:00:00Z",
      detail: "35'",
      homeScore: 0,
      awayScore: 0,
    }),
  ).votes;

  for (const [phase, votes] of [["pregame", preMatch], ["live", liveMatch]] as const) {
    const expectedIds = new Set(
      RUNTIME_AGENT_REGISTRY.filter((agent) => agent.phase === phase).map((agent) => agent.id),
    );
    assert.equal(new Set(votes.map((vote) => vote.id)).size, votes.length);
    assert.deepEqual(new Set(votes.map((vote) => vote.id)), expectedIds);
    for (const vote of votes) {
      if (vote.status === "waiting") {
        assert.equal(vote.vote, "neutro", vote.id);
        assert.equal(vote.confidence, 0, vote.id);
      } else {
        assert.ok(Number.isFinite(vote.confidence) && vote.confidence >= 0 && vote.confidence <= 1, vote.id);
      }
    }
  }
});

test("autonomous pre-match agents stay waiting without fabricated context and execute cleanly with real ESPN context", () => {
  const match = makeMatch();
  const bareReport = runMatchAgents(match, null);
  assert.equal(bareReport.agentConsensus.totalAgents, 125);

  const standingsVoteBare = bareReport.agentConsensus.votes.find((v) => v.id === "auto-ppg-pace-gap");
  const lineupVoteBare = bareReport.agentConsensus.votes.find((v) => v.id === "auto-formation-tempo-bias");
  const injVoteBare = bareReport.agentConsensus.votes.find((v) => v.id === "auto-injury-severity-ratio");
  assert.equal(standingsVoteBare?.status, "waiting");
  assert.equal(lineupVoteBare?.status, "waiting");
  assert.equal(injVoteBare?.status, "waiting");

  const fullContext: MatchAgentContext = {
    eventId: match.id,
    leagueId: match.leagueId,
    fetchedAt: "2099-01-01T12:00:00Z",
    standings: {
      homeRank: 1,
      homePoints: 50,
      homePlayed: 20,
      homeDiff: "+30",
      awayRank: 14,
      awayPoints: 18,
      awayPlayed: 20,
      awayDiff: "-16",
    },
    lastFive: {
      homeGames: 5,
      homeGoalsFor: 13,
      homeGoalsAgainst: 2,
      awayGames: 5,
      awayGoalsFor: 3,
      awayGoalsAgainst: 10,
    },
    lineMovement: {
      provider: "ESPN",
      openHomeOdds: 1.8,
      closeHomeOdds: 1.65,
      openDrawOdds: 3.9,
      closeDrawOdds: 4.1,
      openAwayOdds: 4.8,
      closeAwayOdds: 5.4,
      overUnderLine: 2.5,
      overOdds: 1.9,
      underOdds: 1.92,
      spreadLine: "-1.0",
    },
    availability: {
      homeRosterCount: 22,
      awayRosterCount: 20,
      homeInjuries: 0,
      awayInjuries: 3,
      injuryNames: ["Avançado A (Out)", "Central B (Out)"],
    },
    lineups: {
      home: {
        team: "Casa",
        formation: "4-3-3",
        starters: [
          { id: "1", name: "GK", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "9", name: "ST1", jersey: "9", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "11", name: "LW1", jersey: "11", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [
          { id: "19", name: "SUB1", jersey: "19", position: "FW", starter: false, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "20", name: "SUB2", jersey: "20", position: "MF", starter: false, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
      },
      away: {
        team: "Fora",
        formation: "5-4-1",
        starters: [
          { id: "30", name: "GK", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "39", name: "ST", jersey: "9", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
    },
    seasonStats: { homeGoals: "44", homeConceded: "14", awayGoals: "16", awayConceded: "32" },
    weather: { tempC: 17, windKmh: 10, condition: "Clear", isRainOrWind: false },
  };

  const richReport = runMatchAgents(match, fullContext);
  assert.equal(richReport.agentConsensus.totalAgents, 125);
  assert.ok(richReport.agentConsensus.executedAgents >= 88);
  assert.equal(richReport.agentConsensus.topOutcome, "1");
  assert.ok(richReport.agentConsensus.meetsThreshold75);
  assert.ok(richReport.probabilities);
  const sumProbs = richReport.probabilities.home + richReport.probabilities.draw + richReport.probabilities.away;
  assert.ok(Math.abs(sumProbs - 1) < 1e-6);
  // Bounded Bayesian refinement shifts probabilities softly relative to baseline consensus without corrupting rawModelProbabilities
  assert.ok(Math.abs(richReport.probabilities.home - (match.consensus?.home ?? 0)) <= 0.045);
  assert.ok(richReport.rawModelProbabilities);
  assert.ok(Math.abs(richReport.rawModelProbabilities.home - 0.72) < 1e-9);

  const meta = evaluatePrecisionMetaConsensus({
    votes: richReport.agentConsensus.votes,
    decorrelatedConsensus: {
      topOutcome: richReport.agentConsensus.topOutcome,
      weightedConsensusPct: richReport.agentConsensus.consensusPct,
      decisiveFamiliesCount: 6,
    },
    reliabilityTotal: richReport.reliabilityScore,
    marketGapWarning: false,
  });
  assert.ok(meta.agreeingFamilies >= 5);
  assert.equal(meta.trapVetoes, 0);
  assert.ok(meta.tier === "Máxima Precisão" || meta.tier === "Alta Precisão");
  assert.ok(richReport.precisionMeta && richReport.precisionMeta.agreeingFamilies >= 5);
});

test("autonomous live agents run conditionally across 70 votes and obey VAR freeze abstention", () => {
  const liveMatch = makeMatch({
    id: "auto-live-1",
    phase: "in",
    detail: "68'",
    homeScore: 1,
    awayScore: 0,
    kickoff: "2025-01-01T15:00:00Z",
  });

  const detail: MatchDetail = {
    statistics: [
      { name: "Expected Goals", home: "2.15", away: "0.42", category: "Golos esperados (xG)" },
      { name: "Total Shots", home: "15", away: "4", category: "Remates" },
      { name: "Shots on Target", home: "7", away: "1", category: "Remates" },
      { name: "Corner Kicks", home: "8", away: "2", category: "Cantos" },
      { name: "Possession", home: "63%", away: "37%", category: "Posse" },
      { name: "Fouls", home: "8", away: "14", category: "Disciplina" },
      { name: "Yellow Cards", home: "1", away: "3", category: "Disciplina" },
    ],
    timeline: [
      { id: "g1", clock: "31'", minuteNum: 31, text: "Goal! Casa", team: "Casa", side: "home", type: "goal" },
    ],
    lineups: {
      home: {
        team: "Casa",
        formation: "4-3-3",
        starters: [{ id: "h1", name: "A1", jersey: "9", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 1 }],
        substitutes: [{ id: "h2", name: "A2", jersey: "18", position: "FW", starter: false, subbedIn: true, subbedOut: false, yellowCard: false, redCard: false, goals: 0 }],
      },
      away: {
        team: "Fora",
        formation: "4-4-2",
        starters: [{ id: "a1", name: "B1", jersey: "5", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: true, redCard: false, goals: 0 }],
        substitutes: [],
      },
    },
    status: "available",
    updatedAt: "2025-01-01T16:15:00Z",
  };

  const liveReport = runLiveMatchAgents(liveMatch, detail);
  assert.equal(liveReport.totalAgents, 70);
  assert.equal(liveReport.votes.length, 70);
  assert.ok(liveReport.executedAgents >= 54);
  assert.equal(liveReport.consensus.topOutcome, "1");
  assert.ok(liveReport.forecast);
  const s = liveReport.forecast.probabilities.home + liveReport.forecast.probabilities.draw + liveReport.forecast.probabilities.away;
  assert.ok(Math.abs(s - 1) < 1e-6);

  // Verify VAR freeze neutralizes autonomous directional votes across all live agents
  const varDetail: MatchDetail = {
    ...detail,
    timeline: [
      ...detail.timeline,
      { id: "v1", clock: "67'", minuteNum: 67, text: "VAR Check", team: "Casa", side: "home", type: "var" },
    ],
  };
  const frozenReport = runLiveMatchAgents(liveMatch, varDetail);
  assert.equal(frozenReport.supervisor.decision, "abster");
  for (const id of [
    "auto-live-xg-residual",
    "auto-live-xg-per-shot",
    "auto-live-poisson-remaining-win",
    "auto-live-minute-maturity-gate",
    "auto-live-clock-desync-shield",
  ]) {
    const v = frozenReport.votes.find((item) => item.id === id);
    assert.ok(v, `missing live vote ${id}`);
    assert.equal(v.vote, "neutro", `${id} must abstain under VAR freeze`);
  }
});

test("16 new multi-market & agent-stats specialists stay waiting without props/learning telemetry and execute cleanly when present", async () => {
  const { emptyAgentLearningState } = await import("./agent-learning.ts");
  const match = makeMatch({
    id: "auto-multi-1",
    markets: calculateMarketProbabilities(scoreMatrix(2.1, 0.7)),
  });
  const barePre = runMatchAgents(match, null);
  for (const id of [
    "auto-corners-setpiece-pace",
    "auto-sot-finishing-volume",
    "auto-cards-discipline-tension",
    "auto-goalscorer-xg-concentration",
    "auto-agent-stats-family-router",
    "auto-specialist-brier-selector",
    "auto-corners-line-over-under",
    "auto-sot-efficiency-edge",
    "auto-cards-foul-aggression-pre",
    "auto-scorer-anytime-value",
    "auto-espn-total-line-ev",
  ]) {
    const v = barePre.agentConsensus.votes.find((item) => item.id === id);
    assert.equal(v?.status, "waiting", `${id} must wait when telemetry is absent`);
  }

  const learningState = emptyAgentLearningState();
  learningState.preSettledCount = 12;
  learningState.liveSettledCount = 8;
  learningState.agentStats["pre:auto-ppg-pace-gap"] = {
    key: "pre:auto-ppg-pace-gap",
    id: "auto-ppg-pace-gap",
    agent: "PPG",
    family: "Forma e tabela",
    phase: "pre",
    resolved: 30,
    wins: 22,
    losses: 8,
    hitRate: 22 / 30,
    avgConfidence: 0.72,
    brier: 0.15,
    calibrationGapPp: 1.2,
    learnedWeight: 1.15,
    status: "reforçado",
  };
  learningState.agentStats["pre:auto-line-movement-clv"] = {
    key: "pre:auto-line-movement-clv",
    id: "auto-line-movement-clv",
    agent: "CLV",
    family: "Mercado e liquidez",
    phase: "pre",
    resolved: 28,
    wins: 20,
    losses: 8,
    hitRate: 20 / 28,
    avgConfidence: 0.7,
    brier: 0.16,
    calibrationGapPp: 1.4,
    learnedWeight: 1.12,
    status: "reforçado",
  };
  learningState.agentStats["pre:poisson-core"] = {
    key: "pre:poisson-core",
    id: "poisson-core",
    agent: "Poisson",
    family: "Modelo de golos",
    phase: "pre",
    resolved: 28,
    wins: 21,
    losses: 7,
    hitRate: 0.75,
    avgConfidence: 0.73,
    brier: 0.15,
    calibrationGapPp: 2.0,
    learnedWeight: 1.15,
    status: "reforçado",
  };
  learningState.marketSpecialistStats["pre:Liga:Esp:1"] = {
    key: "pre:Liga:Esp:1",
    specialist: "Esp",
    league: "Liga",
    market: "1",
    phase: "pre",
    resolved: 32,
    wins: 24,
    hitRate: 0.75,
    avgProbability: 0.7,
    brier: 0.16,
    learnedWeight: 1.12,
    status: "validada",
  };

  const richContext: MatchAgentContext = {
    eventId: match.id,
    leagueId: match.leagueId,
    fetchedAt: "2099-01-01T12:00:00Z",
    standings: { homeRank: 1, homePoints: 50, homePlayed: 20, homeDiff: "+28", awayRank: 15, awayPoints: 16, awayPlayed: 20, awayDiff: "-18" },
    lastFive: { homeGames: 5, homeGoalsFor: 12, homeGoalsAgainst: 3, awayGames: 5, awayGoalsFor: 3, awayGoalsAgainst: 11 },
    lineMovement: {
      provider: "ESPN",
      openHomeOdds: 1.82,
      closeHomeOdds: 1.65,
      openDrawOdds: 3.8,
      closeDrawOdds: 4.1,
      openAwayOdds: 4.7,
      closeAwayOdds: 5.4,
      overUnderLine: 2.5,
      overOdds: 1.88,
      underOdds: 1.94,
      spreadLine: "-1.0",
    },
    availability: { homeRosterCount: 22, awayRosterCount: 20, homeInjuries: 0, awayInjuries: 2, injuryNames: [] },
    lineups: {
      home: {
        team: "Casa",
        formation: "4-3-3",
        starters: [
          { id: "h1", name: "GK", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "h9", name: "Ponta A", jersey: "9", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "h11", name: "Extremo B", jersey: "11", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "h10", name: "Médio C", jersey: "10", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
      away: {
        team: "Fora",
        formation: "4-4-2",
        starters: [
          { id: "a1", name: "GK", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a9", name: "Avançado X", jersey: "9", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
    },
    seasonStats: { homeGoals: "44", homeConceded: "14", awayGoals: "16", awayConceded: "32" },
    scorerLeaders: [
      { side: "home", name: "Ponta A", goals: 12, appearances: 18 },
      { side: "home", name: "Extremo B", goals: 7, appearances: 18 },
      { side: "away", name: "Avançado X", goals: 4, appearances: 18 },
    ],
  };

  const historicalResults = [
    { id: "hr1", leagueId: "por.1", kickoff: "2098-12-01T18:00:00Z", home: "Casa", away: "Outro1", homeGoals: 3, awayGoals: 0, homeCorners: 8, awayCorners: 3, homeShotsOnTarget: 7, awayShotsOnTarget: 2, homeYellowCards: 1, awayYellowCards: 3 },
    { id: "hr2", leagueId: "por.1", kickoff: "2098-12-08T18:00:00Z", home: "Casa", away: "Outro2", homeGoals: 2, awayGoals: 1, homeCorners: 7, awayCorners: 2, homeShotsOnTarget: 6, awayShotsOnTarget: 2, homeYellowCards: 2, awayYellowCards: 2 },
    { id: "hr3", leagueId: "por.1", kickoff: "2098-12-15T18:00:00Z", home: "Casa", away: "Outro3", homeGoals: 2, awayGoals: 0, homeCorners: 8, awayCorners: 4, homeShotsOnTarget: 7, awayShotsOnTarget: 3, homeYellowCards: 1, awayYellowCards: 3 },
    { id: "hr4", leagueId: "por.1", kickoff: "2098-12-02T18:00:00Z", home: "Outro4", away: "Fora", homeGoals: 2, awayGoals: 1, homeCorners: 6, awayCorners: 3, homeShotsOnTarget: 5, awayShotsOnTarget: 2, homeYellowCards: 2, awayYellowCards: 3 },
    { id: "hr5", leagueId: "por.1", kickoff: "2098-12-09T18:00:00Z", home: "Outro5", away: "Fora", homeGoals: 1, awayGoals: 0, homeCorners: 5, awayCorners: 3, homeShotsOnTarget: 4, awayShotsOnTarget: 2, homeYellowCards: 2, awayYellowCards: 2 },
    { id: "hr6", leagueId: "por.1", kickoff: "2098-12-16T18:00:00Z", home: "Outro6", away: "Fora", homeGoals: 3, awayGoals: 1, homeCorners: 7, awayCorners: 2, homeShotsOnTarget: 6, awayShotsOnTarget: 2, homeYellowCards: 1, awayYellowCards: 3 },
  ];

  const richPre = runMatchAgents(match, richContext, null, { learningState, historicalResults });
  for (const id of [
    "auto-corners-setpiece-pace",
    "auto-sot-finishing-volume",
    "auto-corner-differential-pressure",
    "auto-double-chance-draw-shield",
    "auto-handicap-spread-value",
    "auto-cards-discipline-tension",
    "auto-card-referee-derby-multiplier",
    "auto-goalscorer-xg-concentration",
    "auto-agent-stats-family-router",
    "auto-specialist-brier-selector",
    "auto-asian-ah-quarter-split",
    "auto-european-handicap-ceiling",
    "auto-team-total-over15-edge",
    "auto-win-to-nil-specialist",
    "auto-btts-symmetry-profile",
    "auto-espn-total-line-ev",
    "auto-corners-line-over-under",
    "auto-sot-efficiency-edge",
    "auto-cards-foul-aggression-pre",
    "auto-scorer-anytime-value",
  ]) {
    const v = richPre.agentConsensus.votes.find((item) => item.id === id);
    assert.equal(v?.status, "executed", `${id} should execute with real props & learning telemetry`);
  }

  const liveMatch = makeMatch({
    id: "auto-multi-live-1",
    phase: "in",
    detail: "65'",
    homeScore: 1,
    awayScore: 0,
    kickoff: "2025-01-01T15:00:00Z",
  });
  const liveDetail: MatchDetail = {
    statistics: [
      { name: "Expected Goals", home: "2.05", away: "0.48", category: "Golos esperados (xG)" },
      { name: "Total Shots", home: "14", away: "4", category: "Remates" },
      { name: "Shots on Target", home: "6", away: "1", category: "Remates" },
      { name: "Corner Kicks", home: "7", away: "2", category: "Cantos" },
      { name: "Possession", home: "61%", away: "39%", category: "Posse" },
      { name: "Fouls", home: "9", away: "13", category: "Disciplina" },
      { name: "Yellow Cards", home: "1", away: "3", category: "Disciplina" },
    ],
    timeline: [
      { id: "g1", clock: "28'", minuteNum: 28, text: "Goal! Ponta A", team: "Casa", side: "home", type: "goal" },
    ],
    lineups: richContext.lineups!,
    status: "available",
    updatedAt: "2025-01-01T16:10:00Z",
  };
  learningState.agentStats["live:auto-live-xg-residual"] = {
    key: "live:auto-live-xg-residual",
    id: "auto-live-xg-residual",
    agent: "Live xG",
    family: "xG e oportunidades",
    phase: "live",
    resolved: 24,
    wins: 18,
    losses: 6,
    hitRate: 0.75,
    avgConfidence: 0.72,
    brier: 0.14,
    calibrationGapPp: 3.0,
    learnedWeight: 1.15,
    status: "reforçado",
  };
  const richLive = runLiveMatchAgents(liveMatch, liveDetail, richContext, undefined, { learningState });
  for (const id of [
    "auto-live-corners-velocity",
    "auto-live-sot-conversion-gap",
    "auto-live-handicap-margin-hold",
    "auto-live-cards-escalation",
    "auto-live-scorer-threat-active",
    "auto-live-agent-stats-gate",
    "auto-live-btts-remaining-window",
    "auto-live-asian-handicap-cover",
    "auto-live-corners-race-advantage",
    "auto-live-cards-over-threshold",
  ]) {
    const v = richLive.votes.find((item) => item.id === id);
    assert.equal(v?.status, "executed", `${id} should execute in live report with props & agent stats`);
  }
});
