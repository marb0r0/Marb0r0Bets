import test from "node:test";
import assert from "node:assert/strict";
import {
  computeNpxg,
  goalkeeperDependenceIndex,
  scalePoissonLambdas,
} from "./xg-adjustments.ts";

test("computeNpxg uses explicit npxg when present", () => {
  const r = computeNpxg({ xg: 2.0, npxg: 1.6 });
  assert.equal(r.npxg, 1.6);
  assert.ok(Math.abs(r.penaltyShare - 0.2) < 1e-9);
  assert.equal(r.attackScale, 1);
});

test("computeNpxg downscales when penalty share is high", () => {
  const r = computeNpxg({ xg: 2.0, xgPenalties: 0.8 });
  assert.ok(Math.abs(r.npxg - 1.2) < 1e-9);
  assert.ok(r.attackScale < 1);
  assert.ok(r.attackScale >= 0.85);
});

test("computeNpxg does not invent penalties", () => {
  const r = computeNpxg({ xg: 1.4 });
  assert.equal(r.npxg, 1.4);
  assert.equal(r.penaltyShare, 0);
  assert.equal(r.attackScale, 1);
});

test("goalkeeperDependenceIndex flags strong overperformance", () => {
  const idx = goalkeeperDependenceIndex({ psxg: 18, goalsConceded: 12, sampleSize: 15 });
  assert.ok(idx.delta > 0);
  assert.ok(idx.defenseScaleIfAbsent > 1);
  assert.ok(idx.reliability > 0.5);
});

test("goalkeeperDependenceIndex thin sample stays neutral", () => {
  const idx = goalkeeperDependenceIndex({ psxg: 5, goalsConceded: 2, sampleSize: 2 });
  assert.equal(idx.defenseScaleIfAbsent, 1);
});

test("scalePoissonLambdas applies factors", () => {
  const out = scalePoissonLambdas(1.5, 1.2, {
    homeAttackScale: 0.9,
    awayDefenseScale: 1.1,
  });
  assert.ok(Math.abs(out.home - 1.5 * 0.9 * 1.1) < 1e-9);
  assert.equal(out.away, 1.2);
});
