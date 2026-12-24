/** Tempo passado na app em cada dia, só neste dispositivo. */
type Store = Pick<Storage, "getItem" | "setItem">;
export const USAGE_KEY = "marb0ro-bets:tempo-uso:v1";
const dayKey = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });

function read(storage: Store): Record<string, number> {
  try {
    const row: unknown = JSON.parse(storage.getItem(USAGE_KEY) ?? "{}");
    return row && typeof row === "object" && !Array.isArray(row) ? Object.fromEntries(Object.entries(row).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "number" && v > 0)) : {};
  } catch { return {}; }
}
export function addUsage(storage: Store, seconds: number, now = Date.now()): void {
  const days = read(storage), today = dayKey(now), oldest = dayKey(now - 8 * 86_400_000);
  days[today] = Math.min(86_400, (days[today] ?? 0) + seconds);
  try { storage.setItem(USAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(days).filter(([k]) => k >= oldest)))); } catch { /* opcional */ }
}
/** Segundos de hoje e dos últimos 7 dias. */
export function usage(storage: Store, now = Date.now()): { today: number; week: number } {
  const days = read(storage), from = dayKey(now - 6 * 86_400_000), today = dayKey(now);
  return { today: days[today] ?? 0, week: Object.entries(days).reduce((sum, [k, v]) => sum + (k >= from && k <= today ? v : 0), 0) };
}
export const durationText = (seconds: number): string => {
  const minutes = Math.round(seconds / 60), hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
};
