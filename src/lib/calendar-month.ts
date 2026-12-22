const DAY = 86_400_000;
/** Dias de calendário em UTC, para a mudança da hora nunca saltar nem repetir um dia. */
const parse = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)));
const format = (ms: number) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");

export const MIN_DAY_OFFSET = -365;
export const MAX_DAY_OFFSET = 180;
export const clampOffset = (offset: number) => Math.max(MIN_DAY_OFFSET, Math.min(MAX_DAY_OFFSET, offset));

export const addDays = (key: string, days: number): string => format(parse(key) + days * DAY);
export const dayOffset = (key: string, today: string): number => Math.round((parse(key) - parse(today)) / DAY);
export const dayText = (key: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(parse(key)).toLocaleDateString("pt-PT", { ...options, timeZone: "UTC" });
export const shiftMonth = (key: string, months: number): string =>
  format(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1 + months, 1));

/** Semanas de segunda a domingo; `null` fora do mês. */
export function monthWeeks(key: string): Array<Array<string | null>> {
  const first = parse(`${key.slice(0, 6)}01`), month = key.slice(0, 6);
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY;
  const weeks: Array<Array<string | null>> = [];
  for (let at = start; weeks.length === 0 || format(at).startsWith(month); at += 7 * DAY) {
    weeks.push(Array.from({ length: 7 }, (_, i) => { const day = format(at + i * DAY); return day.startsWith(month) ? day : null; }));
  }
  return weeks;
}
