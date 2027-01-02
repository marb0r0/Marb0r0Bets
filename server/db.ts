import { neon } from "@neondatabase/serverless";
export { mergeById } from "./workspace.ts";

export type SqlClient = ReturnType<typeof neon>;

let cachedUrl: string | null = null;
let cachedSql: SqlClient | null = null;
let workspaceSchemaReady: Promise<void> | null = null;
let closingSchemaReady: Promise<void> | null = null;
let loginAttemptsSchemaReady: Promise<void> | null = null;
let telegramStoreSchemaReady: Promise<void> | null = null;
let accessSchemaReady: Promise<void> | null = null;

export type DbErrorReason =
  | "db_not_configured"
  | "db_invalid_url"
  | "db_auth_failed"
  | "db_permission_denied"
  | "db_read_only"
  | "db_quota_exceeded"
  | "db_missing_schema"
  | "db_connection_error"
  | "db_storage_error";

export interface DbErrorDiagnostic {
  reason: DbErrorReason;
  code: string | null;
  retryable: boolean;
  needsSchema: boolean;
  /** Que limite do plano foi atingido, quando o fornecedor o indica. */
  quota?: "transfer" | "compute" | "storage";
}

function normalizeDatabaseUrl(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function classifyDbError(error: unknown): DbErrorDiagnostic {
  const errObj = error && typeof error === "object" ? (error as Record<string, unknown>) : null;
  const rawCode =
    typeof errObj?.code === "string" && /^[0-9A-Z_]{2,24}$/i.test(errObj.code.trim())
      ? errObj.code.trim().toUpperCase()
      : null;
  const msg = (
    error instanceof Error
      ? error.message
      : typeof errObj?.message === "string"
        ? errObj.message
        : String(error ?? "")
  ).toLowerCase();

  if (msg.includes("database_url is not configured")) {
    return { reason: "db_not_configured", code: rawCode, retryable: false, needsSchema: false };
  }
  if (
    msg.includes("invalid url") ||
    msg.includes("connection string") ||
    msg.includes("malformed") ||
    msg.includes("no database host")
  ) {
    return { reason: "db_invalid_url", code: rawCode, retryable: false, needsSchema: false };
  }
  if (
    rawCode === "28P01" ||
    rawCode === "28000" ||
    msg.includes("password authentication failed") ||
    msg.includes("authentication failed")
  ) {
    return { reason: "db_auth_failed", code: rawCode, retryable: false, needsSchema: false };
  }
  if (rawCode === "25006" || msg.includes("read-only transaction") || msg.includes("read only")) {
    return { reason: "db_read_only", code: rawCode, retryable: false, needsSchema: false };
  }
  if (rawCode === "42501" || msg.includes("permission denied")) {
    return { reason: "db_permission_denied", code: rawCode, retryable: false, needsSchema: false };
  }
  if (
    rawCode === "53100" ||
    rawCode === "53200" ||
    rawCode === "53300" ||
    msg.includes("quota") ||
    msg.includes("exceeded") ||
    msg.includes("compute time") ||
    msg.includes("storage limit") ||
    msg.includes("data transfer")
  ) {
    const quota = msg.includes("transfer")
      ? "transfer"
      : msg.includes("compute")
        ? "compute"
        : msg.includes("storage") || rawCode === "53100"
          ? "storage"
          : undefined;
    return {
      reason: "db_quota_exceeded",
      code: rawCode,
      retryable: false,
      needsSchema: false,
      ...(quota ? { quota } : {}),
    };
  }
  if (
    rawCode === "42P01" ||
    rawCode === "42703" ||
    (msg.includes("does not exist") && (msg.includes("relation") || msg.includes("column")))
  ) {
    return { reason: "db_missing_schema", code: rawCode, retryable: false, needsSchema: true };
  }
  if (
    rawCode === "57P03" ||
    rawCode === "08001" ||
    rawCode === "08006" ||
    rawCode === "08000" ||
    rawCode === "ECONNRESET" ||
    rawCode === "ETIMEDOUT" ||
    msg.includes("fetch failed") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("socket hang up") ||
    msg.includes("starting up") ||
    msg.includes("endpoint") ||
    msg.includes("cannot connect") ||
    msg.includes("error connecting to database")
  ) {
    return { reason: "db_connection_error", code: rawCode, retryable: true, needsSchema: false };
  }
  return { reason: "db_storage_error", code: rawCode, retryable: false, needsSchema: false };
}

/**
 * Runs a DB query directly first to avoid unnecessary DDL locks and permission
 * requirements on existing tables. Only runs ensureSchema when Postgres reports
 * a missing table/column (42P01/42703), and retries once on transient wake-up errors.
 */
export async function runWithSchemaEnsure<T>(
  ensureSchema: () => Promise<void>,
  operation: () => Promise<T>,
  options?: { retryDelayMs?: number }
): Promise<T> {
  const retryDelayMs = options?.retryDelayMs ?? 250;
  let schemaEnsured = false;
  let transientRetried = false;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      const diag = classifyDbError(error);
      if (diag.needsSchema && !schemaEnsured) {
        schemaEnsured = true;
        await ensureSchema();
        continue;
      }
      if (diag.retryable && !transientRetried) {
        transientRetried = true;
        if (retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        }
        continue;
      }
      throw error;
    }
  }
}

export function getSql(): SqlClient {
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (!url) throw new Error("DATABASE_URL is not configured");
  if (cachedSql && cachedUrl === url) return cachedSql;
  cachedUrl = url;
  cachedSql = neon(url);
  workspaceSchemaReady = null;
  closingSchemaReady = null;
  loginAttemptsSchemaReady = null;
  telegramStoreSchemaReady = null;
  accessSchemaReady = null;
  return cachedSql;
}

export async function ensureWorkspaceTable(sql: SqlClient): Promise<void> {
  if (!workspaceSchemaReady) {
    workspaceSchemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS marborobets_workspace (
        workspace_key TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        revision BIGINT NOT NULL DEFAULT 0
      )`;
      await sql`ALTER TABLE marborobets_workspace ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 0`;
    })().catch((err) => {
      workspaceSchemaReady = null;
      throw err;
    });
  }
  await workspaceSchemaReady;
}

export async function ensureClosingLinesTable(sql: SqlClient): Promise<void> {
  if (!closingSchemaReady) {
    closingSchemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS marborobets_closing_lines (
        match_id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
    })().catch((err) => {
      closingSchemaReady = null;
      throw err;
    });
  }
  await closingSchemaReady;
}

export async function ensureLoginAttemptsTable(sql: SqlClient): Promise<void> {
  if (!loginAttemptsSchemaReady) {
    loginAttemptsSchemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS marborobets_login_attempts (
        address_key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL DEFAULT 0,
        window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
    })().catch((err) => {
      loginAttemptsSchemaReady = null;
      throw err;
    });
  }
  await loginAttemptsSchemaReady;
}

/** Controlos do administrador, sessões abertas e registo de entradas. */
export async function ensureAccessTable(sql: SqlClient): Promise<void> {
  if (!accessSchemaReady) {
    accessSchemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS marborobets_acessos (
        id TEXT PRIMARY KEY,
        tipo TEXT NOT NULL,
        em BIGINT NOT NULL,
        dados JSONB NOT NULL
      )`;
      await sql`CREATE INDEX IF NOT EXISTS marborobets_acessos_tipo_em ON marborobets_acessos (tipo, em DESC)`;
    })().catch((err) => {
      accessSchemaReady = null;
      throw err;
    });
  }
  await accessSchemaReady;
}

export async function ensureTelegramStoreTable(sql: SqlClient): Promise<void> {
  if (!telegramStoreSchemaReady) {
    telegramStoreSchemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS marborobets_telegram_store (
        store_key TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
    })().catch((err) => {
      telegramStoreSchemaReady = null;
      throw err;
    });
  }
  await telegramStoreSchemaReady;
}
