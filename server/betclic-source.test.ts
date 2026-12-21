import assert from "node:assert/strict";
import test from "node:test";
import { createSessionToken } from "./auth.ts";
import handler, { resetBetclicSourceCacheForTests } from "./handlers/betclic-source.ts";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";

test("betclic source check needs a session and a key, reports slugs, caches and never leaks the key", async () => {
  const names = ["APP_SESSION_SECRET", "APP_ACCESS_PASSWORD", "ODDSPAPI_KEY"] as const;
  const saved = names.map((name) => process.env[name]);
  const realFetch = globalThis.fetch;
  let calls = 0;
  process.env.APP_SESSION_SECRET = "s".repeat(40);
  process.env.APP_ACCESS_PASSWORD = "p".repeat(20);
  delete process.env.ODDSPAPI_KEY;
  resetBetclicSourceCacheForTests();

  const run = async (signedIn: boolean) => {
    const out = { status: 0, body: "" };
    const res = {
      setHeader() { return res; },
      status(code: number) { out.status = code; return res; },
      json(body: unknown) { out.body = JSON.stringify(body); return res; },
    };
    const headers = signedIn ? { cookie: `mb_session=${createSessionToken()}` } : {};
    await handler({ method: "GET", headers } as unknown as ApiRequest, res as unknown as ApiResponse);
    return out;
  };

  try {
    assert.equal((await run(false)).status, 401);
    assert.match((await run(true)).body, /missing_free_key/);

    process.env.ODDSPAPI_KEY = "segredo-123";
    globalThis.fetch = (async () => { throw new Error("falhou https://x/?apiKey=segredo-123"); }) as typeof fetch;
    const failed = await run(true);
    assert.equal(failed.status, 502);
    assert.doesNotMatch(failed.body, /segredo/);

    globalThis.fetch = (async () => {
      calls += 1;
      return Response.json([
        { bookmakerName: "bet365", slug: "bet365", cloneOf: null },
        { bookmakerName: "Betclic PT", slug: "betclic.pt", cloneOf: null },
      ]);
    }) as typeof fetch;
    const ok = JSON.parse((await run(true)).body);
    assert.deepEqual(ok.betclic, [{ name: "Betclic PT", slug: "betclic.pt", cloneOf: null }]);
    assert.equal(ok.totalBookmakers, 2);
    await run(true);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
    resetBetclicSourceCacheForTests();
    names.forEach((name, i) => {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    });
  }
});
