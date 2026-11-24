// Pure merge logic shared by the database adapter and unit tests.
export function mergeById(current: unknown, incoming: unknown, key: string, limit: number) {
  const map = new Map<string, Record<string, unknown>>();
  for (const item of Array.isArray(current) ? current : []) {
    if (item && typeof item === "object" && typeof (item as Record<string, unknown>)[key] === "string") {
      map.set((item as Record<string, unknown>)[key] as string, item as Record<string, unknown>);
    }
  }
  for (const item of Array.isArray(incoming) ? incoming : []) {
    if (item && typeof item === "object" && typeof (item as Record<string, unknown>)[key] === "string") {
      const record = item as Record<string, unknown>;
      const id = record[key] as string;
      const previous = map.get(id);
      if (!previous) map.set(id, record);
      else {
        const previousSettled =
          (previous.status && previous.status !== "pending" && previous.status !== "open") ||
          (previous.outcome && previous.outcome !== "pending") || Boolean(previous.result);
        const incomingSettled =
          (record.status && record.status !== "pending" && record.status !== "open") ||
          (record.outcome && record.outcome !== "pending") || Boolean(record.result);
        map.set(id, incomingSettled || !previousSettled ? { ...previous, ...record } : { ...record, ...previous });
      }
    }
  }
  return Array.from(map.values()).slice(-limit);
}
