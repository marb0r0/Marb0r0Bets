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
/**
 * O dia em que uma aposta conta: das 00:00 às 23:59 em Portugal, pela hora a que o jogo começa. As outras modalidades
 * guardam o dia dos Estados Unidos e as ao vivo guardavam a hora do envio: a mesma noite aparecia em dois dias.
 */
export const gameDay = (p: { day: string; kickoff?: string }): string => { const day = p.kickoff ? lisbonDay(p.kickoff) : ""; return /^\d{4}-/.test(day) ? day : p.day; };
/** Para listas do que se vai jogar: também entra a madrugada que vem a seguir, até às 8h, enquanto não tiver começado. */
export const plays = (p: { day: string; kickoff: string }, day: string, now = Date.now()): boolean => { const start = Date.parse(p.kickoff); return p.day === day || (start > now && lisbonDay(start - 8 * 3_600_000) === day); };
/** A mesma lista com o dia certo em cada aposta. O registo guardado e selado não muda. */
export const onGameDay = <T extends { day: string; kickoff?: string }>(list: readonly T[]): T[] => list.map((p) => { const day = gameDay(p); return day === p.day ? p : { ...p, day }; });
