import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyFeedError,
  detectSchemaDrift,
  evaluateFeedFreshness,
  parseStatValue,
  validateMatchBoundary,
} from "./feed-validation.ts";
import {
  formatMaybeMaskedCurrency,
  loadFeatureFlags,
  resolveFeatureFlags,
} from "./feature-flags.ts";

test("parseStatValue distinguishes real zero from unavailable data", () => {
  assert.deepEqual(parseStatValue(0), { kind: "value", value: 0 });
  assert.deepEqual(parseStatValue("0"), { kind: "value", value: 0 });
  assert.equal(parseStatValue(null).kind, "unavailable");
  assert.equal(parseStatValue("").kind, "unavailable");
  assert.equal(parseStatValue("N/A").kind, "unavailable");
  assert.equal(parseStatValue("-").kind, "unavailable");
});

test("evaluateFeedFreshness marks live vs stale vs expired accurately", () => {
  const nowMs = Date.parse("2026-12-21T12:00:00Z");
  assert.equal(evaluateFeedFreshness(nowMs - 20_000, { phase: "in", nowMs }).isUsableForLiveSignal, true);
  assert.equal(evaluateFeedFreshness(nowMs - 20_000, { phase: "in", nowMs }).level, "live");
  assert.equal(evaluateFeedFreshness(nowMs - 120_000, { phase: "in", nowMs }).level, "stale");
  assert.equal(evaluateFeedFreshness(nowMs - 120_000, { phase: "in", nowMs }).isUsableForLiveSignal, false);
  assert.equal(evaluateFeedFreshness(nowMs - 500_000, { phase: "in", nowMs }).level, "expired");
  assert.equal(evaluateFeedFreshness(null, { phase: "in", nowMs }).level, "unavailable");
});

test("validateMatchBoundary rejects negative scores and contradictory states before settlement", () => {
  const neg = validateMatchBoundary({ id: "m1", phase: "post", homeScore: -1, awayScore: 2 });
  assert.equal(neg.ok, false);
  assert.equal(neg.canSettle, false);

  const contra = validateMatchBoundary({ id: "m2", phase: "pre", homeScore: 1, awayScore: 0 });
  assert.equal(contra.ok, false);
  assert.equal(contra.canSettle, false);

  const validPost = validateMatchBoundary({
    id: "m3",
    phase: "post",
    kickoff: "2026-12-21T10:00:00Z",
    homeScore: 2,
    awayScore: 1,
  });
  assert.equal(validPost.ok, true);
  assert.equal(validPost.canSettle, true);
});

test("detectSchemaDrift and classifyFeedError identify drift, quota, and timeouts", () => {
  const drift = detectSchemaDrift({ foo: 1 }, ["events", "leagues"]);
  assert.equal(drift.drifted, true);
  assert.deepEqual(drift.missingKeys, ["events", "leagues"]);
  assert.equal(classifyFeedError({ status: 429 }), "quota");
  assert.equal(classifyFeedError({ isTimeout: true }), "timeout");
  assert.equal(classifyFeedError({ hasSchemaDrift: true }), "schema_drift");
});

test("feature flags keep multiSportUnlock strictly locked and mask currency when enabled", () => {
  const resolved = resolveFeatureFlags({ multiSportUnlock: true, privacyMaskValues: true });
  assert.equal(resolved.multiSportUnlock, false);
  assert.equal(resolved.privacyMaskValues, true);
  assert.equal(formatMaybeMaskedCurrency(1234.5, true), "•••• €");
  assert.equal(formatMaybeMaskedCurrency(1234.5, false), "1234.50 €");
  assert.equal(loadFeatureFlags(null).strictEntryGate, true);
});
