/** Quantas tips foram lançadas, quantas acertaram e quantas falharam, por dia, semana, mês e ano. */
import type { SavedPick } from "./day-picks.ts";
import { gameDay } from "./hora.ts";
import type { AnySport } from "./multi-sport-types.ts";

export type Count = [launched: number, won: number, lost: number];
/** `f`: futebol. `m`: outras modalidades. `v`: apostas ao vivo. `e`: mercados especiais (cantos, remates e jogadores). `x`: múltiplas, cada uma conta como uma aposta. */
export type CountFile = { em: string; /** Regra do dia: 2 conta pela hora do jogo em Portugal. Uma contagem com outra regra refaz-se toda. */ regra?: number; dias: Record<string, { f?: Count; m?: Count; v?: Count; x?: Count; e?: Count; /** Todas as apostas simples do dia, por desporto. */ d?: Partial<Record<AnySport, Count>>; /** Só as que saíram ao vivo, por desporto. */ vd?: Partial<Record<AnySport, Count>> }> };
export type CountSport = "tudo" | "f" | "m" | "v" | "x" | "e";
export type Span = "dia" | "semana" | "mes" | "ano";
export const SPANS: ReadonlyArray<{ id: Span; name: string }> = [{ id: "dia", name: "Dia" }, { id: "semana", name: "Semana" }, { id: "mes", name: "Mês" }, { id: "ano", name: "Ano" }];

const DAY = 86_400_000;
/** `nula`: não conta, mas o dia tem de se voltar a somar sem ela. */
type Counted = Pick<SavedPick, "day" | "won"> & { kickoff?: string; nula?: true; sport?: AnySport; fonte?: string };
const FROM: Record<string, AnySport> = { nba: "basketball", nhl: "hockey", nfl: "american-football" };
const sportOf = (p: Counted): AnySport => p.sport ?? FROM[p.fonte ?? ""] ?? "football";
const bySport = (picks: readonly Counted[]): Partial<Record<AnySport, Count>> => { const out: Partial<Record<AnySport, Counted[]>> = {}; for (const p of picks) (out[sportOf(p)] ??= []).push(p); return Object.fromEntries(Object.entries(out).map(([k, list]) => [k, countOf(list)])); };
const countOf = (picks: readonly Counted[]): Count => [picks.filter((p) => !p.nula).length, picks.filter((p) => p.won === true).length, picks.filter((p) => p.won === false).length];
/**
 * O registo das escolhas só guarda dois meses; a contagem fica para sempre. Os dias que ainda lá estão inteiros
 * contam-se de novo, os mais antigos já não mudam.
 */
const RULE = 2;
export function updateCounts(before: CountFile | null, football: readonly Counted[], sports: readonly Counted[], now: number, keepDays = 60, live: readonly Counted[] = [], multis: readonly Counted[] = [], specials: readonly Counted[] = []): CountFile {
  const dias: CountFile["dias"] = before?.regra === RULE ? { ...before.dias } : {}, oldest = new Date(now - (keepDays - 2) * DAY).toISOString().slice(0, 10);
  const byDay = (list: readonly Counted[]) => { const days = new Map<string, Counted[]>(); for (const p of list) { const day = gameDay(p); days.set(day, [...(days.get(day) ?? []), p]); } return days; };
  // Um dia que ainda se pode contar inteiro e ficou sem apostas de um tipo perde o número antigo.
  const fresh = (key: "f" | "m" | "v" | "x" | "e" | "d" | "vd", days: ReadonlyMap<string, unknown>) => {
    const first = [...days.keys()].sort()[0];
    for (const day of first ? Object.keys(dias) : []) if (day >= oldest && day >= first && !days.has(day) && dias[day][key]) { const { [key]: _gone, ...rest } = dias[day]; dias[day] = rest; }
  };
  for (const [key, picks] of [["f", football], ["m", sports], ["v", live], ["x", multis], ["e", specials]] as const) {
    const days = byDay(picks);
    fresh(key, days);
    for (const [day, list] of days) if (day >= oldest || !dias[day]?.[key]) dias[day] = { ...dias[day], [key]: countOf(list) };
  }
  for (const [key, list] of [["d", [...football, ...sports, ...live, ...specials]], ["vd", live]] as const) {
    const days = byDay(list);
    fresh(key, days);
    for (const [day, own] of days) if (day >= oldest || !dias[day]?.[key]) dias[day] = { ...dias[day], [key]: bySport(own) };
  }
  return { em: new Date(now).toISOString(), regra: RULE, dias };
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const at = (day: string) => Date.parse(`${day}T12:00:00Z`), iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const short = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;
/** A semana começa à segunda-feira. */
const monday = (day: string) => iso(at(day) - ((new Date(at(day)).getUTCDay() + 6) % 7) * DAY);
export function spanKey(day: string, span: Span): string {
  return span === "dia" ? day : span === "semana" ? monday(day) : span === "mes" ? day.slice(0, 7) : day.slice(0, 4);
}
export function spanLabel(key: string, span: Span, today: string): string {
  if (key === spanKey(today, span)) return { dia: "Hoje", semana: "Esta semana", mes: "Este mês", ano: "Este ano" }[span];
  if (span === "dia") return key === iso(at(today) - DAY) ? "Ontem" : key > today ? `Dia ${short(key)}, por jogar` : `Dia ${short(key)}`;
  if (span === "semana") return `${short(key)} a ${short(iso(at(key) + 6 * DAY))}`;
  return span === "mes" ? `${MONTHS[Number(key.slice(5)) - 1]} de ${key.slice(0, 4)}` : key;
}
export type Period = { key: string; label: string; launched: number; won: number; lost: number; open: number };
/** Do mais recente para o mais antigo; o período de hoje aparece sempre, mesmo a zeros. */
export function periods(file: CountFile | null, span: Span, sport: CountSport, today: string, /** Dia que tem de aparecer, mesmo sem tips. */ day = today): Period[] {
  const sums = new Map<string, Count>([[spanKey(today, span), [0, 0, 0]], [spanKey(day, span), [0, 0, 0]]]);
  for (const [day, own] of Object.entries(file?.dias ?? {})) for (const part of sport === "tudo" ? [own.f, own.m, own.v, own.e, own.x] : [own[sport]]) {
    if (!part) continue;
    const key = spanKey(day, span), sum = sums.get(key) ?? [0, 0, 0];
    sums.set(key, [sum[0] + part[0], sum[1] + part[1], sum[2] + part[2]]);
  }
  return [...sums].sort((a, b) => b[0].localeCompare(a[0])).map(([key, [launched, won, lost]]) => ({ key, label: spanLabel(key, span, today), launched, won, lost, open: launched - won - lost }));
}
/** Cada desporto num período, do que teve mais apostas para o que teve menos. */
export function sportsIn(file: CountFile | null, span: Span, key: string, part: "d" | "vd"): Array<{ sport: AnySport; launched: number; won: number; lost: number }> {
  const sums = new Map<AnySport, Count>();
  for (const [day, own] of Object.entries(file?.dias ?? {})) if (spanKey(day, span) === key) for (const [sport, c] of Object.entries(own[part] ?? {}) as Array<[AnySport, Count]>) { const s = sums.get(sport) ?? [0, 0, 0]; sums.set(sport, [s[0] + c[0], s[1] + c[1], s[2] + c[2]]); }
  return [...sums].map(([sport, [launched, won, lost]]) => ({ sport, launched, won, lost })).sort((a, b) => b.launched - a.launched);
}
