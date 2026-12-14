export const MAX_WORKSPACE_WRITE_ATTEMPTS = 5;

export interface WorkspaceRow<TPayload = Record<string, unknown>> {
  payload: TPayload | null | undefined;
  revision: number | string;
}

export interface WorkspaceRepository<TPayload = Record<string, unknown>> {
  read: () => Promise<WorkspaceRow<TPayload> | null>;
  insertIfAbsent: (payload: TPayload) => Promise<boolean>;
  compareAndSwap: (revision: number | string, payload: TPayload) => Promise<boolean>;
}

/**
 * Persist a merged workspace using optimistic concurrency control.
 * The repository adapter must make compareAndSwap atomic (SQL UPDATE ... WHERE revision = ?).
 */
export async function persistWorkspace<
  TPayload extends Record<string, unknown> = Record<string, unknown>,
  TBody = unknown,
>(
  repository: WorkspaceRepository<TPayload>,
  body: TBody,
  merge: (current: TPayload, incoming: TBody) => TPayload,
  maxAttempts = MAX_WORKSPACE_WRITE_ATTEMPTS
): Promise<{ ok: true; payload: TPayload } | { ok: false; conflict: true }> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const row = await repository.read();
    const current = (row?.payload && typeof row.payload === "object" ? row.payload : {}) as TPayload;
    const next = merge(current, body);

    if (!row) {
      if (await repository.insertIfAbsent(next)) return { ok: true, payload: next };
      continue;
    }

    if (await repository.compareAndSwap(row.revision, next)) {
      return { ok: true, payload: next };
    }
  }

  console.warn(
    JSON.stringify({
      event: "workspace_write_conflict",
      attempts: maxAttempts,
      at: new Date().toISOString(),
    })
  );
  return { ok: false, conflict: true };
}
