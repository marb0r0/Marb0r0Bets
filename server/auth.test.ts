import test from "node:test";
import assert from "node:assert/strict";
import {
  clearSessionCookie,
  createSessionToken,
  hasValidSession,
  isAuthConfigured,
  passwordMatches,
  requireSameOrigin,
  requireSession,
  sessionCookieOptions,
  SESSION_COOKIE,
} from "./auth.ts";

test("authentication helpers enforce configuration, credentials and signed sessions", async (t) => {
  const previous = {
    password: process.env.APP_ACCESS_PASSWORD,
    secret: process.env.APP_SESSION_SECRET,
    nodeEnv: process.env.NODE_ENV,
  };

  const restore = () => {
    if (previous.password === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = previous.password;
    if (previous.secret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = previous.secret;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
  };

  try {
    delete process.env.APP_ACCESS_PASSWORD;
    delete process.env.APP_SESSION_SECRET;
    await t.test("fails closed when secrets are missing or too short", () => {
      assert.equal(isAuthConfigured(), false);
      assert.equal(passwordMatches("anything"), false);
      const response = { statusCode: 0, body: null as unknown, status(code: number) { this.statusCode = code; return this; }, json(body: unknown) { this.body = body; return this; } };
      assert.equal(requireSession({ headers: {} }, response), false);
      assert.equal(response.statusCode, 503);
      assert.deepEqual(response.body, { error: "auth_not_configured" });
    });

    process.env.APP_ACCESS_PASSWORD = "correct-horse-battery";
    process.env.APP_SESSION_SECRET = "0123456789abcdef0123456789abcdef";
    await t.test("compares configured password and rejects invalid candidates", () => {
      assert.equal(isAuthConfigured(), true);
      assert.equal(passwordMatches("correct-horse-battery"), true);
      assert.equal(passwordMatches("incorrect-password"), false);
      assert.equal(passwordMatches(""), false);
    });

    await t.test("accepts only a valid, unexpired signed session", () => {
      const token = createSessionToken();
      const request = { headers: { cookie: `${SESSION_COOKIE}=${token}` } };
      assert.equal(hasValidSession(request), true);
      assert.equal(hasValidSession({ headers: { cookie: `${SESSION_COOKIE}=${token}tampered` } }), false);
      assert.equal(hasValidSession({ headers: { cookie: `${SESSION_COOKIE}=not-a-token` } }), false);
      const response = { statusCode: 0, body: null as unknown, status(code: number) { this.statusCode = code; return this; }, json(body: unknown) { this.body = body; return this; } };
      assert.equal(requireSession(request, response), true);
      assert.equal(response.statusCode, 0);
    });

    await t.test("requires a matching request origin", () => {
      const makeResponse = () => ({ statusCode: 0, body: null as unknown, status(code: number) { this.statusCode = code; return this; }, json(body: unknown) { this.body = body; return this; } });
      const ok = makeResponse();
      assert.equal(requireSameOrigin({ headers: { origin: "https://bets.example", host: "bets.example" } }, ok), true);
      const mismatch = makeResponse();
      assert.equal(requireSameOrigin({ headers: { origin: "https://evil.example", host: "bets.example" } }, mismatch), false);
      assert.equal(mismatch.statusCode, 403);
      const missing = makeResponse();
      assert.equal(requireSameOrigin({ headers: { host: "bets.example" } }, missing), false);
      assert.equal(missing.statusCode, 403);
    });

    await t.test("sets secure cookie attributes in production", () => {
      process.env.NODE_ENV = "production";
      assert.match(sessionCookieOptions(), /HttpOnly/);
      assert.match(sessionCookieOptions(), /SameSite=Lax/);
      assert.match(sessionCookieOptions(), /Secure/);
      assert.match(clearSessionCookie(), /Max-Age=0/);
      assert.match(clearSessionCookie(), /Secure/);
    });
  } finally {
    restore();
  }
});
