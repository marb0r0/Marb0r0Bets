import type { SqlClient } from "./db.ts";

export interface WorkspaceRow {
  payload: Record<string, unknown>;
  revision: number | string;
}

export interface WorkspaceRepository {
  read(): Promise<WorkspaceRow | null>;
  insertIfAbsent(payload: Record<string, unknown>): Promise<boolean>;
  compareAndSwap(revision: number | string, payload: Record<string, unknown>): Promise<boolean>;
}

export function createWorkspaceRepository(sql: SqlClient): WorkspaceRepository {
  return {
    async read() {
      const rows = (await sql`SELECT payload, revision FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`) as WorkspaceRow[];
      return rows[0] ?? null;
    },
    async insertIfAbsent(payload) {
      const inserted = (await sql`INSERT INTO marborobets_workspace (workspace_key, payload, updated_at, revision)
        VALUES ('primary', ${JSON.stringify(payload)}::jsonb, NOW(), 1)
        ON CONFLICT (workspace_key) DO NOTHING
        RETURNING revision`) as Array<{ revision: number | string }>;
      return inserted.length > 0;
    },
    async compareAndSwap(revision, payload) {
      const updated = (await sql`UPDATE marborobets_workspace
        SET payload = ${JSON.stringify(payload)}::jsonb, updated_at = NOW(), revision = COALESCE(revision, 0) + 1
        WHERE workspace_key = 'primary' AND COALESCE(revision, 0) = ${Number(revision ?? 0)}
        RETURNING revision`) as Array<{ revision: number | string }>;
      return updated.length > 0;
    },
  };
}
