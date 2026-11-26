export const MAX_WORKSPACE_WRITE_ATTEMPTS = 5;

/**
 * Persist a merged workspace using optimistic concurrency control.
 * The repository adapter must make compareAndSwap atomic (SQL UPDATE ... WHERE revision = ?).
 */
export async function persistWorkspace(repository, body, merge, maxAttempts = MAX_WORKSPACE_WRITE_ATTEMPTS) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const row = await repository.read();
    const current = row?.payload && typeof row.payload === "object" ? row.payload : {};
    const next = merge(current, body);

    if (!row) {
      if (await repository.insertIfAbsent(next)) return { ok: true, payload: next };
      continue;
    }

    if (await repository.compareAndSwap(row.revision, next)) {
      return { ok: true, payload: next };
    }
  }

  if (typeof repository.forceWrite === "function") {
    const row = await repository.read();
    const current = row?.payload && typeof row.payload === "object" ? row.payload : {};
    const next = merge(current, body);
    if (await repository.forceWrite(next)) return { ok: true, payload: next };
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
