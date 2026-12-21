import assert from "node:assert/strict";
import test from "node:test";
import { createSessionToken } from "./auth.ts";
import { classifyDbError } from "./db.ts";
import stateHandler from "./handlers/state.ts";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";

test("state GET answers 304 from the revision alone and never downloads an unchanged payload", async () => {
  const saved = { url: process.env.DATABASE_URL, secret: process.env.APP_SESSION_SECRET, pass: process.env.APP_ACCESS_PASSWORD };
  const realFetch = globalThis.fetch;
  const queries: string[] = [];
  process.env.DATABASE_URL = "postgresql://u:p@db.example.test/app";
  process.env.APP_SESSION_SECRET = "s".repeat(40);
  process.env.APP_ACCESS_PASSWORD = "p".repeat(20);
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    queries.push(query);
    const wantsPayload = /payload/.test(query);
    return Response.json({
      command: "SELECT",
      rowCount: 1,
      rowAsArray: true,
      fields: [
        ...(wantsPayload ? [{ name: "payload", dataTypeID: 3802 }] : []),
        { name: "revision", dataTypeID: 20 },
      ],
      rows: [[...(wantsPayload ? ['{"stake":5}'] : []), "5"]],
    });
  }) as typeof fetch;

  const get = async (etag?: string) => {
    const out = { status: 0, body: undefined as unknown, headers: {} as Record<string, unknown> };
    const res = {
      setHeader(name: string, value: unknown) { out.headers[name] = value; return res; },
      status(code: number) { out.status = code; return res; },
      json(body: unknown) { out.body = body; return res; },
      end() { return res; },
    };
    const headers: Record<string, string> = { cookie: `mb_session=${createSessionToken()}` };
    if (etag) headers["if-none-match"] = etag;
    await stateHandler({ method: "GET", url: "/api/state", headers, query: {} } as unknown as ApiRequest, res as unknown as ApiResponse);
    return out;
  };

  try {
    const first = await get();
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, { stake: 5 });
    assert.equal(first.headers.ETag, '"r5"');

    queries.length = 0;
    const second = await get('"r5"');
    assert.equal(second.status, 304);
    assert.equal(queries.length, 1);
    assert.doesNotMatch(queries[0], /payload/);

    const stale = await get('"r4"');
    assert.equal(stale.status, 200);
  } finally {
    globalThis.fetch = realFetch;
    for (const [key, value] of [["DATABASE_URL", saved.url], ["APP_SESSION_SECRET", saved.secret], ["APP_ACCESS_PASSWORD", saved.pass]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("classifyDbError tells which plan limit was reached", () => {
  assert.equal(classifyDbError(new Error("Your project has exceeded the data transfer quota.")).quota, "transfer");
  assert.equal(classifyDbError(new Error("exceeded the compute time quota")).quota, "compute");
  assert.equal(classifyDbError(new Error("project storage limit exceeded")).quota, "storage");
  assert.equal(classifyDbError(new Error("quota exceeded")).quota, undefined);
});
