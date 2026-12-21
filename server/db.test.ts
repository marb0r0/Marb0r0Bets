import test from "node:test";
import assert from "node:assert/strict";
import { classifyDbError, runWithSchemaEnsure } from "./db.ts";

test("classifyDbError maps PostgreSQL and Neon error classes without exposing secrets", () => {
  assert.equal(classifyDbError(new Error("DATABASE_URL is not configured")).reason, "db_not_configured");
  assert.equal(classifyDbError({ code: "28P01", message: "password authentication failed" }).reason, "db_auth_failed");
  assert.equal(classifyDbError({ code: "42501", message: "permission denied for table x" }).reason, "db_permission_denied");
  assert.equal(classifyDbError({ code: "25006", message: "cannot execute in a read-only transaction" }).reason, "db_read_only");
  assert.equal(classifyDbError({ message: "Your project has exceeded the data transfer quota" }).reason, "db_quota_exceeded");
  const missing = classifyDbError({ code: "42P01", message: 'relation "marborobets_workspace" does not exist' });
  assert.equal(missing.reason, "db_missing_schema");
  assert.equal(missing.needsSchema, true);
  assert.equal(missing.retryable, false);
  const transient = classifyDbError({ message: "fetch failed: ETIMEDOUT" });
  assert.equal(transient.reason, "db_connection_error");
  assert.equal(transient.retryable, true);
});

test("runWithSchemaEnsure skips DDL when query succeeds directly", async () => {
  let ensureCalls = 0;
  let queryCalls = 0;
  const result = await runWithSchemaEnsure(
    async () => {
      ensureCalls += 1;
    },
    async () => {
      queryCalls += 1;
      return "ok";
    },
    { retryDelayMs: 0 }
  );
  assert.equal(result, "ok");
  assert.equal(ensureCalls, 0);
  assert.equal(queryCalls, 1);
});

test("runWithSchemaEnsure runs DDL once on missing table and retries query", async () => {
  let ensureCalls = 0;
  let queryCalls = 0;
  const result = await runWithSchemaEnsure(
    async () => {
      ensureCalls += 1;
    },
    async () => {
      queryCalls += 1;
      if (queryCalls === 1) throw { code: "42P01", message: "relation does not exist" };
      return "recovered";
    },
    { retryDelayMs: 0 }
  );
  assert.equal(result, "recovered");
  assert.equal(ensureCalls, 1);
  assert.equal(queryCalls, 2);
});

test("runWithSchemaEnsure retries once on transient wake-up error and does not retry auth failures", async () => {
  let transientCalls = 0;
  const ok = await runWithSchemaEnsure(
    async () => {},
    async () => {
      transientCalls += 1;
      if (transientCalls === 1) throw { code: "57P03", message: "the database system is starting up" };
      return 42;
    },
    { retryDelayMs: 0 }
  );
  assert.equal(ok, 42);
  assert.equal(transientCalls, 2);

  let authCalls = 0;
  await assert.rejects(
    () =>
      runWithSchemaEnsure(
        async () => {},
        async () => {
          authCalls += 1;
          throw { code: "28P01", message: "password authentication failed" };
        },
        { retryDelayMs: 0 }
      ),
    { code: "28P01" }
  );
  assert.equal(authCalls, 1);
});
