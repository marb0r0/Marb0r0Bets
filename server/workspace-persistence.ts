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

/** JSON com chaves ordenadas: o jsonb do Postgres não preserva a ordem original. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item
  );
}

/** Compara dois estados ignorando a data de gravação, para não gravar quando nada mudou. */
export function sameWorkspace(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return (
    canonicalJson({ ...a, updatedAt: null }) === canonicalJson({ ...b, updatedAt: null })
  );
}

/** ETag barato: identifica a versão gravada sem ser preciso descarregar o conteúdo. */
export function revisionEtag(revision: number | string | null | undefined): string {
  return `"r${Number(revision ?? 0)}"`;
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
  maxAttempts = MAX_WORKSPACE_WRITE_ATTEMPTS,
  isUnchanged?: (current: TPayload, next: TPayload) => boolean
): Promise<
  | { ok: true; payload: TPayload; revision: number; previousRevision: number; written: boolean }
  | { ok: false; conflict: true }
> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const row = await repository.read();
    const current = (row?.payload && typeof row.payload === "object" ? row.payload : {}) as TPayload;
    const next = merge(current, body);

    if (!row) {
      if (await repository.insertIfAbsent(next)) {
        return { ok: true, payload: next, revision: 1, previousRevision: 0, written: true };
      }
      continue;
    }

    const previousRevision = Number(row.revision ?? 0);
    if (isUnchanged?.(current, next)) {
      return { ok: true, payload: current, revision: previousRevision, previousRevision, written: false };
    }

    if (await repository.compareAndSwap(row.revision, next)) {
      return { ok: true, payload: next, revision: previousRevision + 1, previousRevision, written: true };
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
