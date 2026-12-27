/**
 * Horas e dias de Lisboa. Criar um formatador custa mais do que usá-lo cem vezes, e cada `toLocaleTimeString` cria um:
 * aqui cada formato é criado uma só vez.
 */
const made = new Map<string, Intl.DateTimeFormat>();
export function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}${JSON.stringify(options)}`;
  let f = made.get(key);
  if (!f) made.set(key, f = new Intl.DateTimeFormat(locale, options));
  return f;
}
const LISBON = "Europe/Lisbon";
const valid = (value: string | number | Date, f: Intl.DateTimeFormat): string => { const d = new Date(value); return Number.isFinite(d.getTime()) ? f.format(d) : "Invalid Date"; };
/** 18:30 */
export const lisbonTime = (value: string | number | Date): string => valid(value, formatter("pt-PT", { timeZone: LISBON, hour: "2-digit", minute: "2-digit" }));
/** 2026-12-27 */
export const lisbonDay = (value: string | number | Date): string => valid(value, formatter("en-CA", { timeZone: LISBON, year: "numeric", month: "2-digit", day: "2-digit" }));
