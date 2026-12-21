import test from "node:test";
import assert from "node:assert/strict";
import { assertProductionEnv, validateServerEnv } from "./env.ts";
import { createSessionToken, getSessionCookieName, hasValidSession, SESSION_COOKIE } from "./auth.ts";

test("validateServerEnv flags missing and weak required variables without leaking values", () => {
  const report = validateServerEnv({
    VERCEL_ENV: "production",
    DATABASE_URL: "http://not-postgres",
    APP_ACCESS_PASSWORD: "short",
    APP_SESSION_SECRET: "tiny",
  });
  assert.equal(report.environment, "production");
  assert.equal(report.productionReady, false);
  assert.deepEqual(report.weakRequired, ["DATABASE_URL", "APP_ACCESS_PASSWORD", "APP_SESSION_SECRET"]);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("short"), false);
  assert.equal(serialized.includes("tiny"), false);
  assert.throws(() =>
    assertProductionEnv({
      VERCEL_ENV: "production",
      DATABASE_URL: "",
      APP_ACCESS_PASSWORD: "",
      APP_SESSION_SECRET: "",
    })
  );
});

test("validateServerEnv passes with strong production env and uses __Host- cookie isolation", () => {
  const prev = {
    vercelEnv: process.env.VERCEL_ENV,
    pass: process.env.APP_ACCESS_PASSWORD,
    sec: process.env.APP_SESSION_SECRET,
  };
  try {
    const env: NodeJS.ProcessEnv = {
      VERCEL_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@db.example/app",
      APP_ACCESS_PASSWORD: "a-very-long-strong-passcode",
      APP_SESSION_SECRET: "0123456789abcdef0123456789abcdef",
    };
    const report = assertProductionEnv(env);
    assert.equal(report.productionReady, true);
    assert.equal(report.configured.database, true);

    process.env.VERCEL_ENV = "production";
    process.env.APP_ACCESS_PASSWORD = env.APP_ACCESS_PASSWORD;
    process.env.APP_SESSION_SECRET = env.APP_SESSION_SECRET;
    assert.equal(getSessionCookieName(), "__Host-mb_session");
    const token = createSessionToken();
    assert.equal(hasValidSession({ headers: { cookie: `__Host-mb_session=${token}` } }), true);
    // Strict production rejects unprefixed cookie to avoid Preview->Production leakage
    assert.equal(hasValidSession({ headers: { cookie: `${SESSION_COOKIE}=${token}` } }), false);
  } finally {
    if (prev.vercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prev.vercelEnv;
    if (prev.pass === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = prev.pass;
    if (prev.sec === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prev.sec;
  }
});
