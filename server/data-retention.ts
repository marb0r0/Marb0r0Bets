// Pure server-side data retention and periodic cleanup helpers.
// Never deletes immutable prediction snapshots below the safety floor.

export interface RetentionPolicy {
  maxCacheAgeMs: number;
  maxLoginAttemptAgeMs: number;
  maxAuditRecords: number;
  maxSnapshotAgeDays: number;
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  maxCacheAgeMs: 72 * 60 * 60_000,
  maxLoginAttemptAgeMs: 24 * 60 * 60_000,
  maxAuditRecords: 4000,
  maxSnapshotAgeDays: 365,
};

export function pruneTimestampedMap<T extends { cachedAt: number; staleUntil?: number }>(
  entries: Map<string, T>,
  nowMs = Date.now(),
  maxAgeMs = DEFAULT_RETENTION_POLICY.maxCacheAgeMs
): number {
  let removed = 0;
  for (const [key, entry] of entries.entries()) {
    const expired = typeof entry.staleUntil === "number" && entry.staleUntil <= nowMs;
    const tooOld = nowMs - entry.cachedAt > maxAgeMs;
    if (expired || tooOld) {
      entries.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function applySnapshotRetention<T extends { capturedAt?: string; status?: string }>(
  records: T[],
  policy: Partial<RetentionPolicy> = {},
  nowMs = Date.now()
): { kept: T[]; prunedCount: number } {
  const maxRecords = policy.maxAuditRecords ?? DEFAULT_RETENTION_POLICY.maxAuditRecords;
  const maxAgeDays = policy.maxSnapshotAgeDays ?? DEFAULT_RETENTION_POLICY.maxSnapshotAgeDays;
  const cutoffMs = nowMs - maxAgeDays * 24 * 60 * 60_000;

  const filtered = records.filter((r) => {
    // Always retain unsettled pending snapshots regardless of age.
    if (r.status === "pending") return true;
    const ts = r.capturedAt ? Date.parse(r.capturedAt) : NaN;
    if (!Number.isFinite(ts)) return true;
    return ts >= cutoffMs;
  });

  const kept = filtered.length > maxRecords ? filtered.slice(-maxRecords) : filtered;
  return { kept, prunedCount: records.length - kept.length };
}
