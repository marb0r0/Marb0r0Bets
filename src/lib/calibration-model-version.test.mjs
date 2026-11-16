import test from "node:test";
import assert from "node:assert/strict";
import { getModelVersionValidation } from "./calibration.ts";

function rows(modelVersion, kickoffStart, outcomes, probabilities = []) {
  return outcomes.map((result, index) => ({
    modelVersion,
    kickoff: new Date(Date.UTC(2026, 0, kickoffStart + index)).toISOString(),
    home: probabilities[index]?.[0] ?? 0.7,
    draw: probabilities[index]?.[1] ?? 0.2,
    away: probabilities[index]?.[2] ?? 0.1,
    result
  }));
}

test("model versions are compared on chronological held-out records", () => {
  const records = [
    ...rows("model-a", 1, ["home","home","home","home","home","home","home","away","away","away"]),
    ...rows("model-b", 1, ["home","home","home","home","home","home","home","home","home","home"])
  ];
  const result = getModelVersionValidation(records, { trainFraction: 0.7, minimumTestSample: 3 });
  assert.equal(result.length, 2);
  const a = result.find(item => item.modelVersion === "model-a");
  const b = result.find(item => item.modelVersion === "model-b");
  assert.equal(a?.trainCount, 7);
  assert.equal(a?.testCount, 3);
  assert.equal(a?.eligible, true);
  assert.equal(b?.eligible, true);
  assert.ok((a?.testBrier ?? 0) > (b?.testBrier ?? 1));
});

test("model version validation excludes unresolved, invalid-date and unidentified records", () => {
  const records = [
    ...rows("model-a", 1, ["home","home","home","home"], []),
    { modelVersion:"model-a", kickoff:"invalid", home:0.7,draw:0.2,away:0.1,result:"home" },
    { modelVersion:"model-a", kickoff:"2026-02-01", home:0.7,draw:0.2,away:0.1 },
    { kickoff:"2026-02-02", home:0.7,draw:0.2,away:0.1,result:"home" }
  ];
  const result = getModelVersionValidation(records, { trainFraction: 0.5, minimumTestSample: 1 });
  assert.equal(result.length, 1);
  assert.equal(result[0].totalResolved, 4);
});

test("model version validation checks split and sample parameters", () => {
  assert.throws(() => getModelVersionValidation([], { trainFraction: 1 }), RangeError);
  assert.throws(() => getModelVersionValidation([], { minimumTestSample: 0 }), RangeError);
});
