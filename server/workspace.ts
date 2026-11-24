// Pure merge logic shared by the database adapter and unit tests.
export function mergeById(current: unknown, incoming: unknown, key: string, limit: number) {
  if (typeof key !== "string" || key.trim().length === 0) {
    throw new TypeError("A chave de identificação tem de ser uma string não vazia.");
  }
  if (!Number.isInteger(limit) || limit < 0) {
    throw new RangeError("O limite tem de ser um inteiro não negativo.");
  }

  const map = new Map<string, Record<string, unknown>>();
  const isRecord = (item: unknown): item is Record<string, unknown> =>
    item !== null && typeof item === "object" && !Array.isArray(item);

  for (const item of Array.isArray(current) ? current : []) {
    if (!isRecord(item)) continue;
    const id = item[key];
    if (typeof id === "string" && id.trim().length > 0) map.set(id, item);
  }

  for (const item of Array.isArray(incoming) ? incoming : []) {
    if (!isRecord(item)) continue;
    const id = item[key];
    if (typeof id !== "string" || id.trim().length === 0) continue;

    const previous = map.get(id);
    if (!previous) {
      map.set(id, item);
      continue;
    }

    const isSettled = (record: Record<string, unknown>) =>
      (typeof record.status === "string" && record.status !== "pending" && record.status !== "open") ||
      (typeof record.outcome === "string" && record.outcome !== "pending") ||
      Boolean(record.result);

    const previousSettled = isSettled(previous);
    const incomingSettled = isSettled(item);

    // A pending update must never revert a result already settled on the server.
    // A settled incoming update replaces a pending one; when both are settled,
    // the latest server write wins and its other fields are retained.
    map.set(id, incomingSettled || !previousSettled
      ? { ...previous, ...item }
      : { ...item, ...previous });
  }

  const merged = Array.from(map.values());
  return limit === 0 ? [] : merged.slice(-limit);
}
