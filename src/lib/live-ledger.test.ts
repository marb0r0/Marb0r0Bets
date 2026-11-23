import test from "node:test";
import assert from "node:assert/strict";
import {
  captureLiveSnapshot,
  resolveLiveMarketOutcome,
  resolveLiveMinuteWindow,
  settleLiveSnapshots,
  summarizeLiveLedger,
  type LiveForecastSnapshot,
} from "./live-ledger.ts";

test("resolveLiveMinuteWindow buckets minutes accurately and skips >= 90", () => {
  assert.equal(resolveLiveMinuteWindow(12), "0-45'");
  assert.equal(resolveLiveMinuteWindow(45), "0-45'");
  assert.equal(resolveLiveMinuteWindow(58), "45-70'");
  assert.equal(resolveLiveMinuteWindow(70), "45-70'");
  assert.equal(resolveLiveMinuteWindow(84), "70-89'");
  assert.equal(resolveLiveMinuteWindow(90), null);
});

test("resolveLiveMarketOutcome evaluates full-time, rest-of-match, and next-goal markets accurately", () => {
  assert.equal(
    resolveLiveMarketOutcome("Over 2,5", { home: 2, away: 1 }, { home: 1, away: 0 }),
    true
  );
  assert.equal(
    resolveLiveMarketOutcome("Under 2,5", { home: 1, away: 1 }, { home: 1, away: 0 }),
    true
  );
  assert.equal(
    resolveLiveMarketOutcome("BTTS — Sim", { home: 2, away: 1 }, { home: 1, away: 0 }),
    true
  );
  assert.equal(
    resolveLiveMarketOutcome(
      "Mais 0,5 golos restantes",
      { home: 1, away: 1 },
      { home: 1, away: 1 }
    ),
    false
  );
  assert.equal(
    resolveLiveMarketOutcome(
      "Sem mais golos até ao fim",
      { home: 1, away: 1 },
      { home: 1, away: 1 }
    ),
    true
  );
  assert.equal(
    resolveLiveMarketOutcome(
      "Casa vence o resto do jogo",
      { home: 2, away: 1 },
      { home: 0, away: 1 }
    ),
    true
  );
  assert.equal(
    resolveLiveMarketOutcome(
      "Próximo golo: Benfica",
      { home: 2, away: 1 },
      { home: 1, away: 1 },
      { homeName: "Benfica", awayName: "Porto" }
    ),
    true
  );
  assert.equal(
    resolveLiveMarketOutcome(
      "Próximo golo: Porto",
      { home: 2, away: 2 },
      { home: 1, away: 1 },
      {
        nextGoalSideAfterForecast: "away",
        homeName: "Benfica",
        awayName: "Porto",
      }
    ),
    true
  );
});

test("captureLiveSnapshot deduplicates per match+minuteWindow and settleLiveSnapshots computes Brier/accuracy", () => {
  let records: LiveForecastSnapshot[] = [];

  const first = captureLiveSnapshot(records, {
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "Liga Portugal",
    kickoff: "2026-11-23T18:00:00Z",
    minute: 32,
    scoreAtForecast: { home: 0, away: 0 },
    market: "1",
    selection: "Benfica",
    category: "Resultado",
    probability: 0.68,
    fairOdds: 1.47,
    studyScore: 79,
    reliabilityScore: 80,
    paceLabel: "Intenso",
  });
  assert.equal(first.added, true);
  records = first.records;

  // Duplicate inside same "0-45'" window must be ignored
  const dup = captureLiveSnapshot(records, {
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "Liga Portugal",
    kickoff: "2026-11-23T18:00:00Z",
    minute: 41,
    scoreAtForecast: { home: 0, away: 0 },
    market: "Over 1,5",
    selection: "Over 1,5",
    category: "Golos",
    probability: 0.72,
    fairOdds: 1.39,
    studyScore: 76,
    reliabilityScore: 80,
    paceLabel: "Intenso",
  });
  assert.equal(dup.added, false);

  // Second half window "45-70'" is captured cleanly
  const second = captureLiveSnapshot(records, {
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "Liga Portugal",
    kickoff: "2026-11-23T18:00:00Z",
    minute: 62,
    scoreAtForecast: { home: 1, away: 0 },
    market: "Mais 0,5 golos restantes",
    selection: "Pelo menos 1 golo restante",
    category: "Resto do jogo",
    probability: 0.74,
    fairOdds: 1.35,
    studyScore: 81,
    reliabilityScore: 82,
    paceLabel: "Frenético",
  });
  assert.equal(second.added, true);
  records = second.records;

  // Settle finished match
  const settled = settleLiveSnapshots(records, [
    {
      id: "m1",
      league: "Liga Portugal",
      leagueId: "por.1",
      home: "Benfica",
      away: "Porto",
      kickoff: "2026-11-23T18:00:00Z",
      phase: "post",
      detail: "FT",
      homeScore: 2,
      awayScore: 0,
      formHome: "WWWWW",
      formAway: "WWDWL",
      model: { home: 0.6, draw: 0.22, away: 0.18, over25: 0.52, btts: 0.45 },
      modelRaw: { home: 0.6, draw: 0.22, away: 0.18 },
      markets: [],
      homeXg: 1.9,
      awayXg: 0.9,
      odds: null,
      book: null,
      modelSource: "historical-strength",
      historicalMatches: 30,
    },
  ]);

  assert.equal(settled.settledCount, 2);
  const summary = summarizeLiveLedger(settled.records);
  assert.equal(summary.settled, 2);
  assert.equal(summary.hits, 2);
  assert.equal(summary.hitRate, 1);
  assert.ok(summary.brier !== null && summary.brier < 0.1);
  assert.equal(summary.byWindow.find((w) => w.key === "0-45'")?.hits, 1);
  assert.equal(summary.byWindow.find((w) => w.key === "45-70'")?.hits, 1);
});

test("summarizeLiveLedger flags historically degraded categories at >=12 observations", () => {
  const failing: LiveForecastSnapshot[] = Array.from({ length: 14 }, (_, idx) => ({
    id: `f-${idx}:45-70'`,
    matchId: `f-${idx}`,
    match: `A vs B ${idx}`,
    league: "Liga",
    kickoff: "2026-11-23T15:00:00Z",
    capturedAt: "2026-11-23T16:00:00Z",
    minute: 58,
    minuteWindow: "45-70'",
    scoreAtForecast: { home: 0, away: 0 },
    market: "Casa -1",
    selection: "Casa (-1)",
    category: "Handicap",
    probability: 0.72,
    fairOdds: 1.39,
    studyScore: 76,
    reliabilityScore: 78,
    paceLabel: "Intenso",
    status: "settled",
    outcome: idx < 3 ? 1 : 0,
    finalScore: { home: 1, away: 0 },
    settledAt: "2026-11-23T17:00:00Z",
  }));

  const summary = summarizeLiveLedger(failing);
  assert.ok(summary.degradedCategories.includes("Handicap"));
});
