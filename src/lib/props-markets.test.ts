import test from "node:test";
import assert from "node:assert/strict";
import { buildMatchPropsForecast, evaluatePropMarketOutcome } from "./props-markets.ts";
import type { MatchDetail, MatchView } from "./football.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

function makeMatch(overrides: Partial<MatchView> = {}): MatchView {
  return {
    id: "m-props-1",
    leagueId: "por.1",
    league: "Liga Portugal",
    kickoff: "2026-12-03T20:15:00Z",
    phase: "pre",
    detail: "20:15",
    home: "Benfica",
    away: "Braga",
    homeScore: null,
    awayScore: null,
    formHome: "WWWDW",
    formAway: "WLDWW",
    homeXg: 1.85,
    awayXg: 1.05,
    modelSource: "historical-strength",
    historicalMatches: 12,
    model: { home: 0.56, draw: 0.24, away: 0.20, over25: 0.54, btts: 0.50 },
    modelRaw: { home: 0.56, draw: 0.24, away: 0.20 },
    markets: [],
    odds: { home: 1.72, draw: 3.7, away: 4.9 },
    book: "ESPN",
    consensus: null,
    ...overrides,
  };
}

function makeHistoricalTelemetry(): HistoricalMatchResult[] {
  return [
    {
      leagueId: "por.1",
      kickoff: "2026-11-10T20:00:00Z",
      home: "Benfica",
      away: "Farense",
      homeGoals: 3,
      awayGoals: 1,
      homeCorners: 8,
      awayCorners: 3,
      homeShotsOnTarget: 7,
      awayShotsOnTarget: 2,
      homeYellowCards: 1,
      awayYellowCards: 3,
    },
    {
      leagueId: "por.1",
      kickoff: "2026-11-18T20:00:00Z",
      home: "Benfica",
      away: "Rio Ave",
      homeGoals: 2,
      awayGoals: 0,
      homeCorners: 7,
      awayCorners: 2,
      homeShotsOnTarget: 6,
      awayShotsOnTarget: 2,
      homeYellowCards: 2,
      awayYellowCards: 2,
    },
    {
      leagueId: "por.1",
      kickoff: "2026-11-12T20:00:00Z",
      home: "Estoril",
      away: "Braga",
      homeGoals: 1,
      awayGoals: 2,
      homeCorners: 4,
      awayCorners: 6,
      homeShotsOnTarget: 3,
      awayShotsOnTarget: 5,
      homeYellowCards: 2,
      awayYellowCards: 3,
    },
    {
      leagueId: "por.1",
      kickoff: "2026-11-22T20:00:00Z",
      home: "Guimaraes",
      away: "Braga",
      homeGoals: 1,
      awayGoals: 1,
      homeCorners: 5,
      awayCorners: 5,
      homeShotsOnTarget: 4,
      awayShotsOnTarget: 4,
      homeYellowCards: 3,
      awayYellowCards: 2,
    },
  ];
}

test("buildMatchPropsForecast computes corners, shots on target, cards, and goalscorers from real ESPN inputs", () => {
  const match = makeMatch();
  const forecast = buildMatchPropsForecast({
    match,
    historicalResults: makeHistoricalTelemetry(),
    adjustedXg: { home: 1.9, away: 1.0 },
    lineups: {
      home: {
        team: "Benfica",
        formation: "4-3-3",
        starters: [
          { id: "p1", name: "Vangelis Pavlidis", jersey: "14", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p2", name: "Ángel Di María", jersey: "11", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p3", name: "Orkun Kökçü", jersey: "10", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p4", name: "Fredrik Aursnes", jersey: "8", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p5", name: "António Silva", jersey: "4", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p6", name: "Nicolás Otamendi", jersey: "30", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p7", name: "Anatoliy Trubin", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
      away: {
        team: "Braga",
        formation: "4-2-3-1",
        starters: [
          { id: "a1", name: "Bruma", jersey: "7", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a2", name: "Ricardo Horta", jersey: "21", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a3", name: "Rodrigo Zalazar", jersey: "16", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a4", name: "João Moutinho", jersey: "8", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a5", name: "Paulo Oliveira", jersey: "15", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a6", name: "Sikou Niakaté", jersey: "4", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "a7", name: "Matheus", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
    },
    evidence: {
      homeTeamId: "1929",
      awayTeamId: "2994",
      homeScorers: [
        { id: "p1", name: "Vangelis Pavlidis", position: "FW", seasonGoals: 11, seasonApps: 14 },
        { id: "p2", name: "Ángel Di María", position: "FW", seasonGoals: 7, seasonApps: 13 },
      ],
      awayScorers: [
        { id: "a1", name: "Bruma", position: "FW", seasonGoals: 6, seasonApps: 14 },
        { id: "a2", name: "Ricardo Horta", position: "FW", seasonGoals: 5, seasonApps: 14 },
      ],
      homeTelemetry: null,
      awayTelemetry: null,
      fetchedAt: "2026-12-02T12:00:00Z",
    },
  });

  assert.equal(forecast.status, "completo");
  assert.equal(forecast.corners.available, true);
  assert.equal(forecast.shotsOnTarget.available, true);
  assert.equal(forecast.cards.available, true);
  assert.equal(forecast.goalscorers.available, true);

  // Over probabilities should strictly decrease as line increases
  const corner75 = forecast.corners.lines.find((l) => l.market.includes("Over 7,5"));
  const corner95 = forecast.corners.lines.find((l) => l.market.includes("Over 9,5"));
  assert.ok(corner75 && corner95);
  assert.ok(corner75.probability > corner95.probability);
  assert.ok(corner75.fairOdds >= 1.01);

  // Leading striker in higher-xG home side should top the goalscorers list
  const topScorer = forecast.goalscorers.players[0];
  assert.ok(topScorer);
  assert.ok(topScorer.market.startsWith("Jogador a marcar: "));
  assert.ok(topScorer.probability > 0.1 && topScorer.probability < 0.85);
});

test("buildMatchPropsForecast stays honestly unavailable when historical telemetry and lineups are missing", () => {
  const forecast = buildMatchPropsForecast({
    match: makeMatch(),
    historicalResults: [],
  });

  assert.equal(forecast.status, "indisponivel");
  assert.equal(forecast.corners.available, false);
  assert.equal(forecast.shotsOnTarget.available, false);
  assert.equal(forecast.cards.available, false);
  assert.equal(forecast.goalscorers.available, false);
  assert.equal(forecast.corners.lines.length, 0);
  assert.equal(forecast.goalscorers.players.length, 0);
});

test("buildMatchPropsForecast adapts live corners, shots on target, cards, and scored players in real time", () => {
  const liveMatch = makeMatch({
    phase: "in",
    detail: "60'",
    homeScore: 1,
    awayScore: 0,
  });
  const liveDetail: MatchDetail = {
    status: "available",
    updatedAt: "2026-12-03T21:15:00Z",
    statistics: [
      { category: "Geral", name: "Cantos", home: "6", away: "3" },
      { category: "Remates", name: "Remates enquadrados", home: "5", away: "2" },
      { category: "Disciplina", name: "Cartões amarelos", home: "1", away: "2" },
    ],
    timeline: [
      { id: "g1", clock: "34'", minuteNum: 34, type: "goal", team: "Benfica", side: "home", text: "Golo! Vangelis Pavlidis (Benfica)" },
    ],
    lineups: {
      home: {
        team: "Benfica",
        formation: "4-3-3",
        starters: [
          { id: "p1", name: "Vangelis Pavlidis", jersey: "14", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 1 },
          { id: "p2", name: "Ángel Di María", jersey: "11", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p3", name: "Orkun Kökçü", jersey: "10", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p4", name: "Fredrik Aursnes", jersey: "8", position: "MF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p5", name: "António Silva", jersey: "4", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p6", name: "Nicolás Otamendi", jersey: "30", position: "DF", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
          { id: "p7", name: "Anatoliy Trubin", jersey: "1", position: "GK", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
      away: null,
    },
  };

  const forecast = buildMatchPropsForecast({
    match: liveMatch,
    historicalResults: makeHistoricalTelemetry(),
    liveDetail,
  });

  assert.equal(forecast.corners.currentHome, 6);
  assert.equal(forecast.corners.currentAway, 3);
  // 9 corners already at 60': Over 7.5 and Over 8.5 are already landed, so open lines exclude them
  assert.equal(forecast.corners.lines.some((l) => l.market.includes("Over 7,5")), false);
  const pavlidis = forecast.goalscorers.players.find((p) => p.market.includes("Pavlidis"));
  assert.ok(pavlidis);
  assert.equal(pavlidis.settledLive, true);
  assert.equal(pavlidis.probability, 1);
});

test("evaluatePropMarketOutcome evaluates finished corners, shots on target, cards, and goalscorers accurately", () => {
  const detail: MatchDetail = {
    status: "available",
    updatedAt: "2026-12-03T22:15:00Z",
    statistics: [
      { category: "Geral", name: "Cantos", home: "7", away: "3" },
      { category: "Remates", name: "Remates enquadrados", home: "6", away: "3" },
      { category: "Disciplina", name: "Cartões amarelos", home: "2", away: "3" },
    ],
    timeline: [
      { id: "g1", clock: "22'", minuteNum: 22, type: "goal", team: "Benfica", side: "home", text: "Golo! Vangelis Pavlidis (Benfica)" },
    ],
    lineups: {
      home: {
        team: "Benfica",
        formation: "4-3-3",
        starters: [
          { id: "p1", name: "Vangelis Pavlidis", jersey: "14", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 1 },
          { id: "p2", name: "Ángel Di María", jersey: "11", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCard: false, redCard: false, goals: 0 },
        ],
        substitutes: [],
      },
      away: null,
    },
  };

  assert.equal(evaluatePropMarketOutcome("Cantos Over 9,5", { detail }), "won");
  assert.equal(evaluatePropMarketOutcome("Cantos Over 10,5", { detail }), "lost");
  assert.equal(evaluatePropMarketOutcome("Casa Cantos +4,5", { detail }), "won");
  assert.equal(evaluatePropMarketOutcome("Fora Cantos +3,5", { detail }), "lost");
  assert.equal(evaluatePropMarketOutcome("Remates enq. Over 8,5", { detail }), "won");
  assert.equal(evaluatePropMarketOutcome("Remates enq. Under 7,5", { detail }), "lost");
  assert.equal(evaluatePropMarketOutcome("Cartões Over 4,5", { detail }), "won");
  assert.equal(evaluatePropMarketOutcome("Cartões Under 3,5", { detail }), "lost");
  assert.equal(evaluatePropMarketOutcome("Jogador a marcar: Vangelis Pavlidis", { detail }), "won");
  assert.equal(evaluatePropMarketOutcome("Jogador a marcar: Ángel Di María", { detail }), "lost");
  assert.equal(evaluatePropMarketOutcome("Jogador a marcar: Vangelis Pavlidis", { detail: null }), null);
});
