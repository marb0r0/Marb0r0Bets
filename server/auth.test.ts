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

test("utilizador normal entra mas não chega ao que é do admin", async () => {
  const saved = { ...process.env };
  Object.assign(process.env, { APP_ACCESS_PASSWORD: "palavra-passe-do-admin", APP_SESSION_SECRET: "s".repeat(40), APP_USER_PASSWORD: "seguidores" });
  delete process.env.APP_ACCESS_PASSWORD_HASH;
  try {
    const auth = await import("./auth.ts"), acessos = await import("./acessos.ts");
    // A palavra-passe comum vem desligada; aqui prova-se o que ela deixa fazer quando está ligada.
    acessos.resetAccess(acessos.memoryRepo()); await acessos.changeControls({ geral: true });
    const status = (token: string, minimum?: "user") => {
      let code = 200;
      auth.requireSession({ headers: { cookie: `${SESSION_COOKIE}=${token}` } }, { status(value: number) { code = value; return { json: (body: unknown) => body }; } }, minimum);
      return code;
    };
    assert.equal(auth.passwordMatches("seguidores"), false);
    assert.equal(auth.passwordMatches("palavra-passe-do-admin", "user"), false);
    assert.equal(auth.passwordMatches("seguidores", "user"), true);
    const user = auth.createSessionToken("user");
    const admin = auth.createSessionToken("admin");
    assert.deepEqual([status(user), status(user, "user"), status(admin), status(admin, "user")], [403, 200, 200, 200]);
    assert.equal(status(user.replace(".user.", ".admin."), "user"), 401, "não se muda o papel à mão");
    process.env.APP_USER_PASSWORD = "outra-palavra";
    assert.equal(status(user, "user"), 401, "mudar a palavra-passe fecha as sessões");
    process.env.APP_USER_PASSWORD = "palavra-passe-do-admin";
    assert.equal(auth.isUserLoginConfigured(), false);
    const { default: telegram } = await import("./handlers/telegram.ts");
    process.env.APP_USER_PASSWORD = "seguidores";
    let code = 0;
    const res = { setHeader() {}, status(value: number) { code = value; return this; }, json() { return this; } };
    await telegram({ method: "GET", query: { action: "status" }, headers: { cookie: `${SESSION_COOKIE}=${auth.createSessionToken("user")}` } } as never, res as never);
    assert.equal(code, 401);
  } finally {
    process.env = saved;
  }
});
