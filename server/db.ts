// @ts-nocheck
import { neon } from "@neondatabase/serverless";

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
}

export async function ensureClosingLinesTable(sql) {
  await sql`CREATE TABLE IF NOT EXISTS marborobets_closing_lines (
    match_id TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
}

export function mergeById(current, incoming, key, limit) {
  const map = new Map();
  for (const item of Array.isArray(current) ? current : []) {
    if (item && typeof item === "object" && typeof item[key] === "string") map.set(item[key], item);
  }
  for (const item of Array.isArray(incoming) ? incoming : []) {
    if (item && typeof item === "object" && typeof item[key] === "string") {
      const previous = map.get(item[key]);
      if (!previous) map.set(item[key], item);
      else {
        const previousSettled =
          (previous.status && previous.status !== "pending" && previous.status !== "open") ||
          (previous.outcome && previous.outcome !== "pending") || Boolean(previous.result);
        const incomingSettled =
          (item.status && item.status !== "pending" && item.status !== "open") ||
          (item.outcome && item.outcome !== "pending") || Boolean(item.result);
        map.set(item[key], incomingSettled || !previousSettled ? { ...previous, ...item } : { ...item, ...previous });
      }
    }
  }
  return Array.from(map.values()).slice(-limit);
}
