import test from "node:test";
import assert from "node:assert/strict";
import { autoSettleTipsFromMatches, resolveFinishedMatchesWithHistory } from "./auto-settle.ts";
import { TIP_JOURNAL_KEY, type TipJournalEntry } from "./tip-journal.ts";

function mem() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
  };
}

test("autoSettle liquida tip won home", () => {
  const storage = mem();
  const tip: TipJournalEntry = {
    id: "t1",
    matchId: "m1",
    match: "A vs B",
    league: "Test",
    market: "1",
    selection: "A",
    grade: "A",
    probability: 0.55,
    odds: 1.9,
    edge: 0.05,
    expectedValue: 0.04,
    stakePct: 0.01,
    reasons: [],
    cautions: [],
    capturedAt: new Date().toISOString(),
    kickoff: new Date().toISOString(),
    outcome: "pending",
  };
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify([tip]));
  const report = autoSettleTipsFromMatches(storage, [
    {
      id: "m1",
      phase: "post",
      homeScore: 2,
      awayScore: 0,
      home: "A",
      away: "B",
      league: "Test",
      kickoff: tip.kickoff,
      odds: { home: 1.85, draw: 3.4, away: 4.2 },
    } as any,
  ]);
  assert.equal(report.settled, 1);
  assert.equal(report.won, 1);
  const saved = JSON.parse(storage.getItem(TIP_JOURNAL_KEY)!);
  assert.equal(saved[0].outcome, "won");
});

test("autoSettle liquida tips de dias anteriores via histórico e mercados binários (Over 2,5 / BTTS / 1X)", () => {
  const storage = mem();
  const tips: TipJournalEntry[] = [
    {
      id: "t-over",
      matchId: "espn-yesterday-1",
      match: "Benfica vs Braga",
      league: "Liga Portugal",
      market: "Over 2,5",
      selection: "Mais de 2.5 golos",
      grade: "A",
      probability: 0.62,
      odds: 1.85,
      edge: 0.08,
      expectedValue: 0.14,
      stakePct: 0.02,
      reasons: [],
      cautions: [],
      capturedAt: "2026-11-24T12:00:00Z",
      kickoff: "2026-11-24T20:30:00Z",
      outcome: "pending",
    },
    {
      id: "t-dc",
      matchId: "espn-yesterday-1",
      match: "Benfica vs Braga",
      league: "Liga Portugal",
      market: "1X",
      selection: "Benfica ou Empate",
      grade: "A+",
      probability: 0.78,
      odds: 1.38,
      edge: 0.06,
      expectedValue: 0.08,
      stakePct: 0.02,
      reasons: [],
      cautions: [],
      capturedAt: "2026-11-24T12:00:00Z",
      kickoff: "2026-11-24T20:30:00Z",
      outcome: "pending",
    },
  ];
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify(tips));

  const historicalResults = [
    {
      id: "por.1::2026-11-24t20:30:00.000z::benfica::braga",
      leagueId: "por.1",
      kickoff: "2026-11-24T20:30:00Z",
      home: "Benfica",
      away: "Braga",
      homeGoals: 2,
      awayGoals: 1,
    },
  ];

  const resolved = resolveFinishedMatchesWithHistory([], historicalResults, [
    {
      matchId: "espn-yesterday-1",
      league: "Liga Portugal",
      match: "Benfica vs Braga",
      kickoff: "2026-11-24T20:30:00Z",
    },
  ]);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].phase, "post");
  assert.equal(resolved[0].homeScore, 2);
  assert.equal(resolved[0].awayScore, 1);

  // Empty live board on the next day settles yesterday's tips using historicalResults
  const report = autoSettleTipsFromMatches(storage, [], historicalResults);
  assert.equal(report.settled, 2);
  assert.equal(report.won, 2);
  const saved = JSON.parse(storage.getItem(TIP_JOURNAL_KEY)!);
  assert.equal(saved[0].outcome, "won");
  assert.equal(saved[1].outcome, "won");
});

test("autoSettle liquida mercados de cantos, remates enquadrados, cartões e jogador a marcar quando há telemetria", () => {
  const storage = mem();
  const tips: TipJournalEntry[] = [
    {
      id: "t-corners",
      matchId: "m-prop-post",
      match: "Arsenal vs Chelsea",
      league: "Premier League",
      market: "Cantos Over 9,5",
      selection: "Mais de 9,5 cantos",
      grade: "A",
      probability: 0.64,
      odds: 1.80,
      edge: 0.08,
      expectedValue: 0.15,
      stakePct: 0.015,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T12:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
    {
      id: "t-sot",
      matchId: "m-prop-post",
      match: "Arsenal vs Chelsea",
      league: "Premier League",
      market: "Remates enq. Over 8,5",
      selection: "Mais de 8,5 remates enquadrados",
      grade: "A",
      probability: 0.61,
      odds: 1.85,
      edge: 0.07,
      expectedValue: 0.13,
      stakePct: 0.015,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T12:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
    {
      id: "t-cards",
      matchId: "m-prop-post",
      match: "Arsenal vs Chelsea",
      league: "Premier League",
      market: "Cartões Under 3,5",
      selection: "Menos de 3,5 cartões amarelos",
      grade: "B",
      probability: 0.59,
      odds: 1.90,
      edge: 0.06,
      expectedValue: 0.12,
      stakePct: 0.01,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T12:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
    {
      id: "t-scorer",
      matchId: "m-prop-post",
      match: "Arsenal vs Chelsea",
      league: "Premier League",
      market: "Jogador a marcar: Bukayo Saka",
      selection: "Bukayo Saka marca (Arsenal)",
      grade: "A",
      probability: 0.44,
      odds: 2.40,
      edge: 0.03,
      expectedValue: 0.06,
      stakePct: 0.01,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T12:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
  ];
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify(tips));

  const finishedMatch = {
    id: "m-prop-post",
    phase: "post",
    homeScore: 2,
    awayScore: 1,
    home: "Arsenal",
    away: "Chelsea",
    league: "Premier League",
    leagueId: "eng.1",
    kickoff: "2026-12-01T20:00:00Z",
  } as any;

  // Without liveDetails or historical stats, props must stay safely pending
  const rEmpty = autoSettleTipsFromMatches(storage, [finishedMatch]);
  assert.equal(rEmpty.settled, 0);

  const liveDetails = {
    "m-prop-post": {
      matchId: "m-prop-post",
      status: "ok",
      updatedAt: "2026-12-01T22:00:00Z",
      statistics: [
        { category: "Geral", name: "Cantos", home: "6", away: "5" },
        { category: "Remates", name: "Remates enquadrados", home: "5", away: "4" },
        { category: "Disciplina", name: "Cartões amarelos", home: "2", away: "3" },
      ],
      timeline: [
        { id: "g1", clock: "40'", type: "goal", team: "Arsenal", text: "Golo! Bukayo Saka (Arsenal)" },
      ],
      lineups: {
        home: {
          team: "Arsenal",
          formation: "4-3-3",
          starters: [
            { id: "s1", name: "Bukayo Saka", jersey: "7", position: "FW", starter: true, subbedIn: false, subbedOut: false, yellowCards: 0, redCards: 0, goals: 1 },
          ],
          substitutes: [],
        },
        away: null,
      },
    },
  } as any;

  const rSettled = autoSettleTipsFromMatches(storage, [finishedMatch], [], liveDetails);
  assert.equal(rSettled.settled, 4);
  assert.equal(rSettled.won, 3);
  assert.equal(rSettled.lost, 1);
});

test("autoSettle liquida sufixos (ESPN), DNB/AH com void e Jogador a marcar via selection", () => {
  const storage = mem();
  const tips: TipJournalEntry[] = [
    {
      id: "t-espn",
      matchId: "m-ah",
      match: "Porto vs Sporting",
      league: "Liga Portugal",
      market: "Over 2,5 (ESPN)",
      selection: "Mais de 2,5 golos",
      grade: "A",
      probability: 0.6,
      odds: 1.9,
      edge: 0.05,
      expectedValue: 0.14,
      stakePct: 0.01,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T10:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
    {
      id: "t-ah-push",
      matchId: "m-ah",
      match: "Porto vs Sporting",
      league: "Liga Portugal",
      market: "Casa -1.0 (AH)",
      selection: "Porto -1.0",
      grade: "A",
      probability: 0.55,
      odds: 2.05,
      edge: 0.04,
      expectedValue: 0.12,
      stakePct: 0.01,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T10:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
    {
      id: "t-dnb-void",
      matchId: "m-draw",
      match: "Braga vs Vitória",
      league: "Liga Portugal",
      market: "Casa 0.0 (DNB)",
      selection: "Braga DNB",
      grade: "B",
      probability: 0.62,
      odds: 1.65,
      edge: 0.03,
      expectedValue: 0.02,
      stakePct: 0.01,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T10:00:00Z",
      kickoff: "2026-12-01T18:00:00Z",
      outcome: "pending",
    },
    {
      id: "t-scorer-sel",
      matchId: "m-ah",
      match: "Porto vs Sporting",
      league: "Liga Portugal",
      market: "Jogador a marcar (ESPN)",
      selection: "Viktor Gyökeres marca (Sporting)",
      grade: "A",
      probability: 0.48,
      odds: 2.25,
      edge: 0.04,
      expectedValue: 0.08,
      stakePct: 0.01,
      reasons: [],
      cautions: [],
      capturedAt: "2026-12-01T10:00:00Z",
      kickoff: "2026-12-01T20:00:00Z",
      outcome: "pending",
    },
  ];
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify(tips));

  const matches = [
    {
      id: "m-ah",
      phase: "post",
      homeScore: 2,
      awayScore: 1,
      home: "Porto",
      away: "Sporting",
      league: "Liga Portugal",
      leagueId: "por.1",
      kickoff: "2026-12-01T20:00:00Z",
    },
    {
      id: "m-draw",
      phase: "post",
      homeScore: 1,
      awayScore: 1,
      home: "Braga",
      away: "Vitória",
      league: "Liga Portugal",
      leagueId: "por.1",
      kickoff: "2026-12-01T18:00:00Z",
    },
  ] as any;

  const liveDetails = {
    "m-ah": {
      matchId: "m-ah",
      status: "ok",
      updatedAt: "2026-12-01T22:00:00Z",
      statistics: [],
      timeline: [
        { id: "g1", clock: "55'", type: "goal", team: "Sporting", text: "Golo! Viktor Gyökeres (Sporting)" },
      ],
      lineups: { home: null, away: null },
    },
  } as any;

  const report = autoSettleTipsFromMatches(storage, matches, [], liveDetails);
  assert.equal(report.settled, 4);
  assert.equal(report.won, 2);
  assert.equal(report.voided, 2);
  assert.equal(report.lost, 0);
  const saved = JSON.parse(storage.getItem(TIP_JOURNAL_KEY)!);
  assert.equal(saved.find((t: TipJournalEntry) => t.id === "t-espn").outcome, "won");
  assert.equal(saved.find((t: TipJournalEntry) => t.id === "t-ah-push").outcome, "void");
  assert.equal(saved.find((t: TipJournalEntry) => t.id === "t-dnb-void").outcome, "void");
  assert.equal(saved.find((t: TipJournalEntry) => t.id === "t-scorer-sel").outcome, "won");
});
