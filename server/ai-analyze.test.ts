import test from "node:test";
import assert from "node:assert/strict";
import handler from "../server/handlers/ai-analyze.ts";

function createResponse() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(name: string, value: string) { headers[name] = value; return this; },
    status(code: number) { statusCode = code; return this; },
    json(value: unknown) { body = value; return this; },
  };
}

test("AI analysis rejects requests when authentication is not configured", async () => {
  const previousPassword = process.env.APP_ACCESS_PASSWORD;
  const previousSecret = process.env.APP_SESSION_SECRET;
  delete process.env.APP_ACCESS_PASSWORD;
  delete process.env.APP_SESSION_SECRET;

  try {
    const res = createResponse();
    await handler({
      method: "POST",
      headers: { origin: "https://example.com", host: "example.com" },
      body: { task: "match_pre", context: { sample: true } },
    }, res);

    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { error: "auth_not_configured" });
  } finally {
    if (previousPassword === undefined) delete process.env.APP_ACCESS_PASSWORD;
    else process.env.APP_ACCESS_PASSWORD = previousPassword;
    if (previousSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = previousSecret;
  }
});

test("AI analysis rejects unsupported HTTP methods", async () => {
  const res = createResponse();
  await handler({ method: "GET", headers: {} }, res);

  assert.equal(res.statusCode, 405);
  assert.deepEqual(res.body, { error: "method_not_allowed" });
  assert.equal(res.headers.Allow, "POST");
});
