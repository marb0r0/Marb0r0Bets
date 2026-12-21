import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTacticalMatchup } from "./tactical-matchup.ts";

test("rewards high press vs short build-up, fast transition vs slow defense, and set pieces", () => {
  const res = evaluateTacticalMatchup(
    {
      highPress: 0.9,
      shortBuildUp: 0.3,
      lowBlock: 0.2,
      crossingVolume: 0.4,
      fastTransition: 0.88,
      slowDefense: 0.2,
      setPieceAttack: 0.85,
      setPieceWeakness: 0.2,
    },
    {
      highPress: 0.25,
      shortBuildUp: 0.9,
      lowBlock: 0.3,
      crossingVolume: 0.3,
      fastTransition: 0.3,
      slowDefense: 0.85,
      setPieceAttack: 0.3,
      setPieceWeakness: 0.85,
    },
    { h2hMatchesAlreadyEncoded: 0, sameCoachesInHistory: false },
  );
  assert.equal(res.interactions.length, 4);
  assert.ok(res.lambdaHomeMult > 1.05);
  assert.ok(res.netTacticalDelta > 0.08);
});

test("dampens tactical delta when H2H under same coaches is already encoded", () => {
  const baseHome = {
    highPress: 0.9,
    shortBuildUp: 0.2,
    lowBlock: 0.2,
    crossingVolume: 0.3,
    fastTransition: 0.85,
    slowDefense: 0.2,
    setPieceAttack: 0.8,
    setPieceWeakness: 0.2,
  };
  const baseAway = {
    highPress: 0.2,
    shortBuildUp: 0.9,
    lowBlock: 0.2,
    crossingVolume: 0.3,
    fastTransition: 0.2,
    slowDefense: 0.85,
    setPieceAttack: 0.2,
    setPieceWeakness: 0.8,
  };
  const fresh = evaluateTacticalMatchup(baseHome, baseAway, { h2hMatchesAlreadyEncoded: 0, sameCoachesInHistory: true });
  const encoded = evaluateTacticalMatchup(baseHome, baseAway, { h2hMatchesAlreadyEncoded: 5, sameCoachesInHistory: true });
  assert.ok(encoded.noveltyDampening < fresh.noveltyDampening);
  assert.ok(encoded.netTacticalDelta < fresh.netTacticalDelta);
});
