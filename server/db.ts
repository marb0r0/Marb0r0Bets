import { neon } from "@neondatabase/serverless";
export { mergeById } from "./workspace.ts";

export type SqlClient = ReturnType<typeof neon>;

let cachedUrl: string | null = null;
let cachedSql: SqlClient | null = null;
let workspaceSchemaReady: Promise<void> | null = null;
let closingSchemaReady: Promise<void> | null = null;
let loginAttemptsSchemaReady: Promise<void> | null = null;
let telegramStoreSchemaReady: Promise<void> | null = null;

export function getSql(): SqlClient {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  if (cachedSql && cachedUrl === url) return cachedSql;
  cachedUrl = url;
  cachedSql = neon(url);
  workspaceSchemaReady = null;
  closingSchemaReady = null;
  loginAttemptsSchemaReady = null;
  telegramStoreSchemaReady = null;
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
