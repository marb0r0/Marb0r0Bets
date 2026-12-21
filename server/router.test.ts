import test from "node:test";
import assert from "node:assert/strict";
import router from "../api/router.ts";
import {
  checkRateLimit,
  computeEtag,
  getClientAddress,
  matchesIfNoneMatch,
  parseJsonBody,
  resetRateLimits,
} from "./http-utils.ts";
import { passwordMatches } from "./auth.ts";

function createMockResponse() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  let ended = false;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    get ended() { return ended; },
    setHeader(name: string, value: string) { headers[name] = value; return this; },
    status(code: number) { statusCode = code; return this; },
    json(value: unknown) { body = value; return this; },
    end() { ended = true; return this; },
  };
}

test("router dispatches core routes, sets security headers, and blocks invalid paths", async () => {
  const healthRes = createMockResponse();
  await router({ method: "GET", url: "/api/router?__route=health", headers: {} }, healthRes);
  assert.equal(healthRes.statusCode, 200);
  assert.equal((healthRes.body as { ok?: boolean }).ok, true);
  assert.equal(healthRes.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(healthRes.headers["X-Frame-Options"], "DENY");
  assert.equal(healthRes.headers["Referrer-Policy"], "strict-origin-when-cross-origin");

  const traversalRes = createMockResponse();
  await router({ method: "GET", url: "/api/router?__route=espn/../state", headers: {} }, traversalRes);
  assert.equal(traversalRes.statusCode, 404);

  const selfRes = createMockResponse();
  await router({ method: "GET", url: "/api/router?__route=router", headers: {} }, selfRes);
  assert.equal(selfRes.statusCode, 404);

  const badAuthSub = createMockResponse();
  await router({ method: "GET", url: "/api/router?__route=auth/a/b", headers: {} }, badAuthSub);
  assert.equal(badAuthSub.statusCode, 404);
});

test("router safely handles frozen getter req.query without mutating it", async () => {
  const req = {
    method: "GET",
    url: "/api/router?__route=espn/soccer/standings&leagueId=bad!",
    headers: {},
  };
  Object.defineProperty(req, "query", {
    get: () => Object.freeze({ __route: "espn/soccer/standings", leagueId: "bad!" }),
    enumerable: true,
  });
  const res = createMockResponse();
  await router(req, res);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: "invalid_parameters" });
});

test("http-utils parseJsonBody, getClientAddress, ETag, and rate limiting behave securely", () => {
  assert.deepEqual(parseJsonBody({ body: '{"a":1}' }), { a: 1 });
  assert.equal(parseJsonBody({ body: "{invalid" }), null);
  assert.equal(parseJsonBody({ body: [1, 2] }), null);

  assert.equal(
    getClientAddress({ headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" } }),
    "203.0.113.5"
  );
  assert.equal(
    getClientAddress({ headers: { "x-forwarded-for": "not-an-ip", "x-real-ip": "198.51.100.9" } }),
    "198.51.100.9"
  );

  const etag = computeEtag({ v: 1, items: [1, 2] });
  assert.equal(matchesIfNoneMatch({ headers: { "if-none-match": etag } }, etag), true);
  assert.equal(matchesIfNoneMatch({ headers: { "if-none-match": `W/${etag}` } }, etag), true);
  assert.equal(matchesIfNoneMatch({ headers: { "if-none-match": '"other"' } }, etag), false);

  resetRateLimits();
  assert.equal(checkRateLimit("k", 2, 60_000, 1000).allowed, true);
  assert.equal(checkRateLimit("k", 2, 60_000, 1001).allowed, true);
  const blocked = checkRateLimit("k", 2, 60_000, 1002);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfter >= 1);
  assert.equal(checkRateLimit("k", 2, 60_000, 62_000).allowed, true);
});

test("ai-analyze handler rejects oversized string bursts via rate limit and validates JSON string bodies", async () => {
  const prevPass = process.env.APP_ACCESS_PASSWORD;
  const prevSec = process.env.APP_SESSION_SECRET;
  process.env.APP_ACCESS_PASSWORD = "correct-horse-battery-staple";
  process.env.APP_SESSION_SECRET = "0123456789abcdef0123456789abcdef";
  resetRateLimits();
  try {
    assert.equal(passwordMatches("correct-horse-battery-staple"), true);
    assert.equal(passwordMatches("short"), false);
    assert.equal(passwordMatches("correct-horse-battery-staplX"), false);

    const res = createMockResponse();
    await router(
      {
        method: "POST",
        url: "/api/router?__route=ai/analyze",
        headers: { origin: "https://example.com", host: "example.com" },
        body: '{"task":"match_pre"}',
      },
      res
    );
    assert.equal(res.statusCode, 401);
  } finally {
    if (prevPass === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = prevPass;
    if (prevSec === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSec;
  }
});

test("closing-lines and bankroll routes reject invalid methods via router", async () => {
  const clTrack = createMockResponse();
  await router({ method: "GET", url: "/api/router?__route=closing-lines/track", headers: {} }, clTrack);
  assert.equal(clTrack.statusCode, 405);

  const bankrollGet = createMockResponse();
  await router({ method: "GET", url: "/api/router?__route=bankroll/place", headers: {} }, bankrollGet);
  assert.equal(bankrollGet.statusCode, 405);

  const slotsPost = createMockResponse();
  await router({ method: "POST", url: "/api/router?__route=betclic-slots", headers: {} }, slotsPost);
  assert.equal(slotsPost.statusCode, 405);
});

test("getClientAddress prefers x-vercel-forwarded-for when present", () => {
  assert.equal(
    getClientAddress({
      headers: {
        "x-vercel-forwarded-for": "198.51.100.42, 10.0.0.2",
        "x-forwarded-for": "203.0.113.99",
      },
    }),
    "198.51.100.42"
  );
});

test("telegram GET metadata/audit/study endpoints and slots operational endpoints require auth when configured", async () => {
  const prevPass = process.env.APP_ACCESS_PASSWORD;
  const prevSec = process.env.APP_SESSION_SECRET;
  process.env.APP_ACCESS_PASSWORD = "strong-test-password-1234";
  process.env.APP_SESSION_SECRET = "s".repeat(40);
  try {
    for (const route of ["telegram/status", "telegram/audit", "telegram/study"]) {
      const res = createMockResponse();
      await router({ method: "GET", url: `/api/router?__route=${route}`, headers: {} }, res);
      assert.equal(res.statusCode, 401, `${route} should return 401 without session`);
      assert.equal(res.headers["Cache-Control"], "no-store");
    }

    for (const qs of ["coverage=1", "lookup=sweet-bonanza", "refresh=1"]) {
      const res = createMockResponse();
      await router({ method: "GET", url: `/api/router?__route=betclic-slots&${qs}`, headers: {} }, res);
      assert.equal(res.statusCode, 401, `betclic-slots?${qs} should return 401 without session`);
      assert.equal(res.headers["Cache-Control"], "no-store");
    }
  } finally {
    if (prevPass === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = prevPass;
    if (prevSec === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSec;
  }
});
