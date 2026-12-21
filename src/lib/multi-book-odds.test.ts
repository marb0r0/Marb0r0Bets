import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMultiBookConsensus,
  classifyOddsMovement,
  defaultBookReliability,
  evaluateBookmakerSystematicLag,
  isOddsOutOfLine,
  removeMarginMultiplicative,
  singleBookAsConsensus,
  summarizeOddsMovementHistory,
  weightedMedian,
} from "./multi-book-odds.ts";

test("removeMarginMultiplicative sums to ~1", () => {
  const fair = removeMarginMultiplicative({ home: 2.1, draw: 3.4, away: 3.6 });
  assert.ok(fair);
  const s = fair!.home + fair!.draw + fair!.away;
  assert.ok(Math.abs(s - 1) < 1e-9);
});

test("removeMarginMultiplicative rejects garbage", () => {
  assert.equal(removeMarginMultiplicative({ home: 1.01, draw: 1.01, away: 1.01 }), null);
  assert.equal(removeMarginMultiplicative({ home: 0.9, draw: 3, away: 3 }), null);
});

test("defaultBookReliability ranks pinnacle above soft", () => {
  assert.ok(defaultBookReliability("Pinnacle") > defaultBookReliability("Betclic"));
  assert.ok(defaultBookReliability("Bet365") > defaultBookReliability("soft book"));
});

test("buildMultiBookConsensus weights sharp higher", () => {
  const c = buildMultiBookConsensus([
    { book: "Pinnacle", home: 2.2, draw: 3.3, away: 3.4, reliability: 0.95 },
    { book: "Soft", home: 1.9, draw: 3.5, away: 4.0, reliability: 0.4 },
  ]);
  assert.ok(c);
  assert.equal(c!.bookCount, 2);
  // Consenso deve ficar mais perto da Pinnacle (2.2) do que da Soft (1.9)
  assert.ok(c!.consensusOdds.home > 2.0);
  assert.ok(c!.fair.home + c!.fair.draw + c!.fair.away > 0.99);
});

test("buildMultiBookConsensus detects long outlier", () => {
  const c = buildMultiBookConsensus(
    [
      { book: "A", home: 2.05, draw: 3.3, away: 3.6 },
      { book: "B", home: 2.08, draw: 3.25, away: 3.55 },
      { book: "C", home: 2.5, draw: 3.2, away: 2.9 }, // home muito longo
    ],
    { outlierZ: 1.0, minAbsDispersion: 0.015 }
  );
  assert.ok(c);
  assert.ok(c!.outliersLong.some((o) => o.book === "C" && o.side === "home"));
});

test("isOddsOutOfLine flags long price", () => {
  const c = buildMultiBookConsensus([
    { book: "A", home: 2.0, draw: 3.4, away: 3.8 },
    { book: "B", home: 2.05, draw: 3.35, away: 3.7 },
    { book: "C", home: 2.02, draw: 3.3, away: 3.75 },
  ]);
  assert.ok(c);
  const long = isOddsOutOfLine(c!, "home", 2.35, { minZ: 0.5, minAbsProb: 0.05 });
  assert.equal(long.direction, "long");
  assert.equal(long.outOfLine, true);
  assert.equal(long.valueOverFairPrice, true);
  assert.ok(long.probEdgeVsMedian > 0);
  assert.ok(long.oddsRelDiff > 0);
  const short = isOddsOutOfLine(c!, "home", 1.75, { minZ: 0.5, minAbsProb: 0.05 });
  assert.equal(short.direction, "short");
  assert.equal(short.valueOverFairPrice, false);
});

test("weightedMedian resists outlier bookmaker", () => {
  const med = weightedMedian([
    { value: 0.48, weight: 0.9 },
    { value: 0.49, weight: 0.9 },
    { value: 0.25, weight: 0.3 },
  ]);
  assert.equal(med, 0.48);
});

test("buildMultiBookConsensus detects and optionally excludes stale books", () => {
  const nowMs = Date.parse("2026-12-20T15:00:00Z");
  const c = buildMultiBookConsensus(
    [
      { book: "Pinnacle", home: 2.0, draw: 3.4, away: 3.7, updatedAt: "2026-12-20T14:55:00Z" },
      { book: "Betfair", home: 2.02, draw: 3.38, away: 3.68, updatedAt: "2026-12-20T14:58:00Z" },
      { book: "OldSoft", home: 2.45, draw: 3.1, away: 3.0, updatedAt: "2026-12-20T12:00:00Z" },
    ],
    { nowMs, maxAgeMs: 30 * 60_000, excludeStale: true }
  );
  assert.ok(c);
  assert.deepEqual(c!.staleBooks, ["OldSoft"]);
  assert.equal(c!.bookCount, 2);
  assert.ok(Math.abs(c!.medianFair.home - c!.fair.home) < 0.01);
});

test("isOddsOutOfLine uses exact margin removal when offeredFullOdds is provided", () => {
  const c = buildMultiBookConsensus([
    { book: "A", home: 2.0, draw: 3.4, away: 3.8 },
    { book: "B", home: 2.02, draw: 3.36, away: 3.76 },
  ]);
  assert.ok(c);
  const res = isOddsOutOfLine(c!, "home", 2.35, {
    offeredFullOdds: { home: 2.35, draw: 3.25, away: 3.15 },
    minAbsProb: 0.03,
  });
  assert.equal(res.direction, "long");
  assert.equal(res.outOfLine, true);
  assert.ok(res.probEdgeVsMedian > 0.03);
});

test("classifyOddsMovement separates normal, steam, drift, and CLV moves", () => {
  assert.equal(classifyOddsMovement(2.0, 2.03).kind, "normal");
  assert.equal(classifyOddsMovement(2.2, 2.0).kind, "significant_steam");
  assert.equal(classifyOddsMovement(2.0, 2.2).kind, "significant_drift");
  assert.equal(classifyOddsMovement(2.1, 2.05, 1.85).kind, "clv_positive");
  assert.equal(classifyOddsMovement(2.0, 2.05, 2.25).kind, "clv_negative");
});

test("evaluateBookmakerSystematicLag identifies long/short biased books", () => {
  const obs = [
    ...Array.from({ length: 6 }, () => ({ book: "LagLong", offeredOdds: 2.15, consensusFairOdds: 2.0 })),
    ...Array.from({ length: 6 }, () => ({ book: "LagShort", offeredOdds: 1.9, consensusFairOdds: 2.0 })),
    ...Array.from({ length: 6 }, () => ({ book: "Sharp", offeredOdds: 2.01, consensusFairOdds: 2.0 })),
  ];
  const ranked = evaluateBookmakerSystematicLag(obs);
  assert.equal(ranked.find((r) => r.book === "LagLong")?.laggingSide, "long_biased");
  assert.equal(ranked.find((r) => r.book === "LagShort")?.laggingSide, "short_biased");
  assert.equal(ranked.find((r) => r.book === "Sharp")?.laggingSide, "aligned");
});

test("summarizeOddsMovementHistory groups by league and market with average CLV", () => {
  const summary = summarizeOddsMovementHistory([
    { league: "Serie A", market: "1X2", book: "Pinnacle", openingOdds: 2.2, currentOdds: 2.0, closingOdds: 1.85 },
    { league: "Serie A", market: "1X2", book: "Bet365", openingOdds: 2.0, currentOdds: 2.02, closingOdds: 1.98 },
    { league: "La Liga", market: "O/U 2.5", book: "Pinnacle", openingOdds: 1.9, currentOdds: 2.05 },
  ]);
  assert.equal(summary.length, 2);
  const serieA = summary.find((s) => s.league === "Serie A");
  assert.ok(serieA);
  assert.equal(serieA!.samples, 2);
  assert.equal(serieA!.significantCount, 1);
  assert.ok((serieA!.avgClvPct ?? 0) > 0);
});

test("singleBookAsConsensus works", () => {
  const c = singleBookAsConsensus({ home: 2.1, draw: 3.2, away: 3.5 });
  assert.ok(c);
  assert.equal(c!.bookCount, 1);
  assert.equal(c!.outliersLong.length, 0);
});
