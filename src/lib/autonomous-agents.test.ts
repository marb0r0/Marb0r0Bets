import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTONOMOUS_RUNTIME_SPECS,
  evaluatePrecisionMetaConsensus,
} from "./autonomous-agents.ts";
import { RUNTIME_AGENT_REGISTRY, auditRuntimeAgents } from "./agents.ts";
import { runLiveMatchAgents, runMatchAgents, type MatchAgentContext } from "./agent-engine.ts";
import { computeMarketConsensus, type MatchDetail, type MatchView } from "./football.ts";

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

test("autonomous specialists add 128 unique conditional runtime agents with 1:1 registry parity", () => {
  assert.ok(AUTONOMOUS_RUNTIME_SPECS.length >= 120);
  assert.equal(AUTONOMOUS_RUNTIME_SPECS.length, 128);
  const preCount = AUTONOMOUS_RUNTIME_SPECS.filter((s) => s.phase === "pregame").length;
  const liveCount = AUTONOMOUS_RUNTIME_SPECS.filter((s) => s.phase === "live").length;
  assert.equal(preCount, 80);
  assert.equal(liveCount, 48);

  const audit = auditRuntimeAgents();
  assert.equal(audit.total, 165);
  assert.deepEqual(audit.duplicateIds, []);
  assert.equal(audit.conditionalExecution, true);

  const regIds = new Set(RUNTIME_AGENT_REGISTRY.map((r) => r.id));
  for (const spec of AUTONOMOUS_RUNTIME_SPECS) {
    assert.ok(regIds.has(spec.id), `Missing ${spec.id} in RUNTIME_AGENT_REGISTRY`);
  }
});

test("autonomous pre-match agents stay waiting without fabricated context and execute cleanly with real ESPN context", () => {
  const match = makeMatch();
  const bareReport = runMatchAgents(match, null);
  assert.equal(bareReport.agentConsensus.totalAgents, 105);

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
  assert.equal(richReport.agentConsensus.totalAgents, 105);
  assert.ok(richReport.agentConsensus.executedAgents >= 78);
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

test("autonomous live agents run conditionally across 60 votes and obey VAR freeze abstention", () => {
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
  assert.equal(liveReport.totalAgents, 60);
  assert.equal(liveReport.votes.length, 60);
  assert.ok(liveReport.executedAgents >= 46);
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
