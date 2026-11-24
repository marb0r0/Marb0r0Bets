import test from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_COOKIE,
  createSessionToken,
  hasValidSession,
  isAuthConfigured,
  passwordMatches,
  requireSameOrigin,
} from "../../api/_lib/auth.ts";

test("signed workspace sessions validate only with the configured server secret", () => {
  process.env.APP_ACCESS_PASSWORD = "a-strong-test-password";
  process.env.APP_SESSION_SECRET = "a-different-test-secret-with-more-than-32-characters";
  const token = createSessionToken();
  assert.equal(hasValidSession({ headers: { cookie: `${SESSION_COOKIE}=${token}` } }), true);
  assert.equal(hasValidSession({ headers: { cookie: `${SESSION_COOKIE}=${token}x` } }), false);
  process.env.APP_SESSION_SECRET = "rotated-test-secret-with-more-than-32-characters";
  assert.equal(hasValidSession({ headers: { cookie: `${SESSION_COOKIE}=${token}` } }), false);
});

test("password comparison is exact and fails closed when configuration is missing", () => {
  process.env.APP_ACCESS_PASSWORD = "correct horse battery staple";
  assert.equal(passwordMatches("correct horse battery staple"), true);
  assert.equal(passwordMatches("Correct horse battery staple"), false);
  assert.equal(passwordMatches(""), false);
  delete process.env.APP_ACCESS_PASSWORD;
  assert.equal(passwordMatches("correct horse battery staple"), false);
});

test("mutating requests must come from the same host origin", () => {
  let status = 0;
  let payload: unknown;
  const response = { status(code: number) { status = code; return this; }, json(value: unknown) { payload = value; return this; } };
  assert.equal(requireSameOrigin({ headers: { origin: "https://bets.example.com", "x-forwarded-host": "bets.example.com" } }, response), true);
  assert.equal(requireSameOrigin({ headers: { origin: "https://attacker.example", "x-forwarded-host": "bets.example.com" } }, response), false);
  assert.equal(status, 403);
  assert.deepEqual(payload, { error: "origin_mismatch" });
});

test("short passwords and signing secrets disable authentication rather than creating weak sessions", () => {
  process.env.APP_ACCESS_PASSWORD = "short";
  process.env.APP_SESSION_SECRET = "also-short";
  assert.equal(isAuthConfigured(), false);
  assert.equal(hasValidSession({ headers: { cookie: "" } }), false);
  process.env.APP_ACCESS_PASSWORD = "a-password-with-at-least-16-characters";
  process.env.APP_SESSION_SECRET = "a-session-secret-with-at-least-32-characters";
  assert.equal(isAuthConfigured(), true);
});
