import test from "node:test";
import assert from "node:assert/strict";
import { runMatchAgents } from "./agent-engine.ts";
import { anchorMatchToMarket, calculateLiveForecast, forecastProbabilities, type MatchView } from "./football.ts";
import { formatFullDailySlateMessages, formatLiveReadingAlert, formatPreLiveReadingCard } from "./telegram-alerts.ts";
import { buildPreLiveReading, pickLiveCall } from "./telegram-forecast.ts";

const pre: MatchView = anchorMatchToMarket({
  id: "m", league: "Liga Portugal", leagueId: "por.1", home: "Benfica", away: "Arouca", kickoff: "2099-06-01T18:00:00Z",
  phase: "pre", detail: "", homeScore: null, awayScore: null, formHome: "WWDWW", formAway: "LLDLD",
  model: { home: 0.6, draw: 0.25, away: 0.15, over25: 0.5, btts: 0.5 }, modelRaw: { home: 0.6, draw: 0.25, away: 0.15 },
  markets: [], homeXg: 1.8, awayXg: 0.9, odds: { home: 1.45, draw: 4.6, away: 7.5 }, book: "Test",
  modelSource: "historical-strength", historicalMatches: 64,
});

test("the bot publishes exactly the forecast the app shows", () => {
  const reading = buildPreLiveReading(pre)!;
  const forecast = forecastProbabilities(pre);
  assert.ok(Math.abs(reading.fairProbPct - forecast.home * 100) < 1e-9);
  assert.equal(reading.pickLabel, "Benfica (1)");
  assert.equal(Math.round(reading.modelProbPct), 60);
  assert.match(reading.safeLine!, /: \d+% \(justa 1\.\d\d\)$/);
  const card = formatPreLiveReadingCard(reading);
  assert.ok(card.includes(`BENFICA \\(1\\)* · *${Math.round(forecast.home * 100)}%*`));
  assert.ok(!/Q50|Quant|Kelly/.test(card));
  const [slate] = formatFullDailySlateMessages({ dateLabel: "01/06", readings: [reading] });
  assert.ok(slate.includes("Mais prováveis do dia"));
  assert.equal(buildPreLiveReading({ ...pre, odds: null, consensus: null }), null);
});

test("live calls follow the live model and never invent a percentage", () => {
  const live = { ...pre, phase: "in" as const, detail: "60'", homeScore: 1, awayScore: 0 };
  const forecast = calculateLiveForecast(live);
  const base = { match: live, minute: 60, homeScore: 1, awayScore: 0, forecast };
  const call = pickLiveCall(base);
  assert.ok(call.market && call.probability! >= 0.55 && call.probability! <= 0.85);
  assert.match(call.reason, /odd acima de 1\.\d\d/);
  assert.deepEqual([pickLiveCall({ ...base, forecast: null }).market, pickLiveCall({ ...base, forecast: null }).probability], [null, null]);
  assert.equal(pickLiveCall({ ...base, forecast: { ...forecast!, varFreezeAlert: true } }).market, null);
  assert.ok(formatLiveReadingAlert({
    matchId: "m", league: live.league, match: "Benfica vs Arouca", minute: 60, score: "1-0", detail: "60'", trendLabel: "x",
    confidenceLabel: "y", over25Pct: 50, bttsPct: 40, liveOdds: null, historicalMatches: 64,
    nextCallLabel: call.label, nextCallReason: call.reason,
  }).includes("A seguir"));
});

test("a favourite priced by the market is not flagged because the form model disagrees", () => {
  const sporting = anchorMatchToMarket({
    ...pre, modelSource: "recent-form", historicalMatches: 0, home: "Sporting CP", away: "Estoril",
    modelRaw: { home: 0.437, draw: 0.294, away: 0.27 }, odds: { home: 1.18, draw: 8, away: 12 },
  });
  const report = runMatchAgents(sporting);
  assert.doesNotMatch(report.recommendation.headline, /Evitar|divergência/);
  assert.equal(report.recommendation.stakePct, 0);
  assert.ok(!formatPreLiveReadingCard(buildPreLiveReading(sporting)!).includes("nosso modelo"));
});
