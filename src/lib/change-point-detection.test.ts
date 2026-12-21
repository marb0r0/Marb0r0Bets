import test from "node:test";
import assert from "node:assert/strict";
import { detectTeamChangePoints, type TeamMatchObservation } from "./change-point-detection.ts";

test("detects structural change-point after coaching change and attack surge", () => {
  const obs: TeamMatchObservation[] = [];
  for (let i = 0; i < 8; i += 1) {
    obs.push({
      date: `2026-01-${String(i + 1).padStart(2, "0")}T15:00:00Z`,
      goalsFor: 0.7,
      goalsAgainst: 2.0,
      xgFor: 0.75,
      xgAgainst: 1.9,
    });
  }
  for (let i = 0; i < 8; i += 1) {
    obs.push({
      date: `2026-03-${String(i + 1).padStart(2, "0")}T15:00:00Z`,
      goalsFor: 2.6,
      goalsAgainst: 0.8,
      xgFor: 2.45,
      xgAgainst: 0.85,
      coachChanged: i === 0,
    });
  }

  const report = detectTeamChangePoints("Sporting CP", obs);
  assert.equal(report.changePointDetected, true);
  assert.equal(report.attackShift.shifted, true);
  assert.equal(report.attackShift.direction, "up");
  assert.equal(report.defenseShift.shifted, true);
  assert.equal(report.defenseShift.direction, "down");
  assert.ok(report.reassessedAttackRate > 1.8);
  assert.ok(report.reassessedDefenseRate < 1.3);
  assert.ok(report.historicalDiscountApplied > 0.5);
  assert.ok(report.structuralEvents.some((e) => e.includes("Mudança de treinador")));
});

test("reports stable identity when performance is stationary", () => {
  const obs: TeamMatchObservation[] = Array.from({ length: 14 }, (_, i) => ({
    date: `2026-02-${String(i + 1).padStart(2, "0")}T15:00:00Z`,
    goalsFor: i % 2 === 0 ? 1 : 2,
    goalsAgainst: 1,
    xgFor: i % 2 === 0 ? 1.3 : 1.5,
    xgAgainst: 1.1,
  }));
  const report = detectTeamChangePoints("Porto", obs);
  assert.equal(report.changePointDetected, false);
  assert.equal(report.historicalDiscountApplied, 0);
  assert.equal(report.effectiveStartIndex, 0);
});
