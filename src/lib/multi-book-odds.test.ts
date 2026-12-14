import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMultiBookConsensus,
  defaultBookReliability,
  isOddsOutOfLine,
  removeMarginMultiplicative,
  singleBookAsConsensus,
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
  const short = isOddsOutOfLine(c!, "home", 1.75, { minZ: 0.5, minAbsProb: 0.05 });
  assert.equal(short.direction, "short");
});

test("singleBookAsConsensus works", () => {
  const c = singleBookAsConsensus({ home: 2.1, draw: 3.2, away: 3.5 });
  assert.ok(c);
  assert.equal(c!.bookCount, 1);
  assert.equal(c!.outliersLong.length, 0);
});
