// @ts-nocheck
import { neon } from "@neondatabase/serverless";
export { mergeById } from "./workspace.ts";

export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

export async function ensureWorkspaceTable(sql) {
  await sql`CREATE TABLE IF NOT EXISTS marborobets_workspace (
    workspace_key TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE marborobets_workspace ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 0`;
}

export async function ensureClosingLinesTable(sql) {
  await sql`CREATE TABLE IF NOT EXISTS marborobets_closing_lines (
    match_id TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
}

