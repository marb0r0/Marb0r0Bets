// Modular pure date/time and secret-comparison helpers extracted from telegram.ts.
import crypto from "node:crypto";

export function lisbonDateKey(input: string | Date = new Date()): string {
  const d = typeof input === "string" ? new Date(input) : input;
  if (!Number.isFinite(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function lisbonShortDateLabel(dateKey: string): string {
  const m = dateKey.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}/${m[1]}` : dateKey;
}

export function lisbonHourMinute(input: Date = new Date()): { dateKey: string; hour: number; minute: number } {
  const dateKey = lisbonDateKey(input);
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Lisbon",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(input);
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? input.getUTCHours()) % 24;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? input.getUTCMinutes());
    return { dateKey, hour, minute };
  } catch {
    return { dateKey, hour: input.getUTCHours(), minute: input.getUTCMinutes() };
  }
}

export function lisbonDateOffsetKey(daysOffset: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return lisbonDateKey(d);
}

export function safeEqualSecret(actual: string, expected: string): boolean {
  if (!actual || !expected) return false;
  const a = Buffer.from(actual, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
