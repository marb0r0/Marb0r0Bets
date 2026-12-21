import test from "node:test";
import assert from "node:assert/strict";
import {
  FeedResilienceRegistry,
  buildOpsAlerts,
  computeBackoffDelayMs,
  formatOpsAlertsForTelegram,
} from "./feed-resilience.ts";

test("computeBackoffDelayMs grows exponentially with bounded jitter", () => {
  const d0 = computeBackoffDelayMs(0, { baseMs: 500, maxMs: 10_000, jitterRatio: 0, randomValue: 0.5 });
  const d1 = computeBackoffDelayMs(1, { baseMs: 500, maxMs: 10_000, jitterRatio: 0, randomValue: 0.5 });
  const d5 = computeBackoffDelayMs(5, { baseMs: 500, maxMs: 10_000, jitterRatio: 0, randomValue: 0.5 });
  assert.equal(d0, 500);
  assert.equal(d1, 1000);
  assert.equal(d5, 10_000);

  const low = computeBackoffDelayMs(1, { baseMs: 1000, maxMs: 10_000, jitterRatio: 0.25, randomValue: 0 });
  const high = computeBackoffDelayMs(1, { baseMs: 1000, maxMs: 10_000, jitterRatio: 0.25, randomValue: 1 });
  assert.equal(low, 1500);
  assert.equal(high, 2500);
});

test("circuit breaker transitions closed -> open -> half_open -> closed cleanly", () => {
  const reg = new FeedResilienceRegistry({
    failureThreshold: 2,
    cooldownMs: 10_000,
    maxCooldownMs: 60_000,
    halfOpenSuccessThreshold: 2,
  });
  const t0 = 1_000_000;

  assert.equal(reg.canRequest("espn", t0), true);
  reg.recordFailure("espn", { code: "upstream_502" }, t0);
  assert.equal(reg.getSnapshot("espn", { nowMs: t0 }).state, "closed");

  reg.recordFailure("espn", { code: "timeout", isTimeout: true }, t0 + 100);
  assert.equal(reg.getSnapshot("espn", { nowMs: t0 + 100 }).state, "open");
  assert.equal(reg.canRequest("espn", t0 + 5_000), false);

  // After cooldown -> half_open
  assert.equal(reg.canRequest("espn", t0 + 11_000), true);
  assert.equal(reg.getSnapshot("espn", { nowMs: t0 + 11_000 }).state, "half_open");

  reg.recordSuccess("espn", t0 + 11_500);
  assert.equal(reg.getSnapshot("espn", { nowMs: t0 + 11_500 }).state, "half_open");
  reg.recordSuccess("espn", t0 + 12_000);
  assert.equal(reg.getSnapshot("espn", { nowMs: t0 + 12_000 }).state, "closed");
});

test("rate limit trips circuit immediately and generates critical ops alert", () => {
  const reg = new FeedResilienceRegistry({ failureThreshold: 5, cooldownMs: 30_000 });
  const t0 = 2_000_000;
  reg.recordFailure("sportsapi", { code: "rate_limited_429", isRateLimit: true, retryAfterMs: 45_000 }, t0);

  const all = reg.getAllSnapshots(t0, { espn: 1200 });
  assert.equal(all.sportsapi.state, "open");
  assert.equal(all.sportsapi.cooldownRemainingSec, 45);

  const alerts = buildOpsAlerts({
    dbOk: false,
    envEnvironment: "production",
    productionReady: false,
    feeds: all,
    staleThresholdSec: 900,
  });
  assert.ok(alerts.some((a) => a.code === "db_unreachable"));
  assert.ok(alerts.some((a) => a.code === "prod_env_incomplete"));
  assert.ok(alerts.some((a) => a.code === "feed_rate_limited" && a.provider === "sportsapi"));
  assert.ok(alerts.some((a) => a.code === "feed_data_stale" && a.provider === "espn"));

  const msg = formatOpsAlertsForTelegram(alerts);
  assert.ok(msg && msg.includes("[CRÍTICO]") && msg.includes("SPORTSAPI"));
  assert.equal(formatOpsAlertsForTelegram([]), null);
});
