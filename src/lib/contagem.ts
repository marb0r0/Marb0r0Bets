/**
 * A única conta da app: quantas apostas saíram, acertaram e falharam, e quantas se esperava acertar, por dia, semana,
 * mês, ano e desde o início. Hoje, Prognósticos, Resultados e o Telegram leem todos daqui.
 */
import type { SavedPick } from "./day-picks.ts";
import { gameDay } from "./hora.ts";
import type { AnySport } from "./multi-sport-types.ts";

/** `expected`: soma das percentagens das decididas. Falta nas contagens antigas e quando alguma não tem percentagem. */
export type Count = [launched: number, won: number, lost: number, expected?: number];
/** `f`: futebol. `m`: outras modalidades. `v`: apostas ao vivo. `e`: mercados especiais (cantos, remates e jogadores). `x`: múltiplas, cada uma conta como uma aposta. */
export type CountFile = { em: string; /** Regra do dia: 2 conta pela hora do jogo em Portugal. Uma contagem com outra regra refaz-se toda. */ regra?: number; dias: Record<string, { f?: Count; m?: Count; v?: Count; x?: Count; e?: Count; /** Todas as apostas simples do dia, por desporto. */ d?: Partial<Record<AnySport, Count>>; /** Só as que saíram ao vivo, por desporto. */ vd?: Partial<Record<AnySport, Count>>; /** Lucro das decididas, com 1 unidade em cada uma. */ g?: Partial<Record<Part, Gain>>; /** O mesmo, por desporto. As múltiplas não entram: juntam vários. */ gd?: Partial<Record<AnySport, Gain>> }> };
export type Part = "f" | "m" | "v" | "x" | "e";
/** `casa`: só as que tinham o preço real de uma casa. As outras levam a odd mínima, que somos nós que calculamos. */
export type Gain = [n: number, profit: number, casaN: number, casaProfit: number];
export type CountSport = "tudo" | "f" | "m" | "v" | "x" | "e";
export type Span = "dia" | "semana" | "mes" | "ano" | "sempre";
export const SPANS: ReadonlyArray<{ id: Span; name: string }> = [{ id: "dia", name: "Dia" }, { id: "semana", name: "Semana" }, { id: "mes", name: "Mês" }, { id: "ano", name: "Ano" }, { id: "sempre", name: "Sempre" }];

const DAY = 86_400_000;
/** `nula`: não conta, mas o dia tem de se voltar a somar sem ela. */
type Counted = Pick<SavedPick, "day" | "won"> & { kickoff?: string; nula?: true; sport?: AnySport; fonte?: string; probability?: number; odds?: number; casa?: true; /** Só nas múltiplas: têm de acertar todas. */ pernas?: ReadonlyArray<{ probability: number; nula?: boolean; incerta?: boolean }> };
const FROM: Record<string, AnySport> = { nba: "basketball", nhl: "hockey", nfl: "american-football" };
const sportOf = (p: Counted): AnySport => p.sport ?? FROM[p.fonte ?? ""] ?? "football";
const bySport = (picks: readonly Counted[]): Partial<Record<AnySport, Count>> => Object.fromEntries(Object.entries(splitSport(picks)).map(([k, list]) => [k, countOf(list)]));
const splitSport = (picks: readonly Counted[]): Partial<Record<AnySport, Counted[]>> => { const out: Partial<Record<AnySport, Counted[]>> = {}; for (const p of picks) (out[sportOf(p)] ??= []).push(p); return out; };
const gainBySport = (picks: readonly Counted[]): Partial<Record<AnySport, Gain>> => Object.fromEntries(Object.entries(splitSport(picks)).map(([k, list]) => [k, gainOf(list)]));
const chanceOf = (p: Counted): number | undefined => p.probability ?? p.pernas?.filter((l) => !l.nula).reduce((all, l) => all * l.probability, 1);
const countOf = (picks: readonly Counted[]): Count => {
  const done = picks.filter((p) => p.won !== undefined && !p.nula), won = done.filter((p) => p.won).length, chances = done.map(chanceOf);
  const launched = picks.filter((p) => !p.nula).length, lost = done.length - won;
  return done.length && chances.every((c) => c !== undefined) ? [launched, won, lost, Number((chances as number[]).reduce((s, c) => s + c, 0).toFixed(3))] : [launched, won, lost];
};
/** Uma múltipla não guarda odd: é a mínima, sem os jogos que não contam. */
const oddOf = (p: Counted): number | undefined => p.odds ?? (p.pernas && chanceOf(p) ? Math.ceil(100 / chanceOf(p)! - 1e-6) / 100 : undefined);
export const gainOf = (picks: readonly Counted[]): Gain => {
  const out: Gain = [0, 0, 0, 0];
  for (const p of picks) {
    const odd = oddOf(p);
    if (p.won === undefined || p.nula || !odd || odd <= 1) continue;
    const profit = p.won ? odd - 1 : -1;
    out[0] += 1; out[1] += profit;
    if (p.casa) { out[2] += 1; out[3] += profit; }
  }
  return [out[0], Number(out[1].toFixed(3)), out[2], Number(out[3].toFixed(3))];
};
/** Junta duas contas. O previsto só se mostra quando se sabe o de todas as decididas. */
type Sum = { launched: number; won: number; lost: number; expected: number; complete: boolean };
const ZERO: Sum = { launched: 0, won: 0, lost: 0, expected: 0, complete: true };
const plus = (s: Sum, c: Count): Sum => ({ launched: s.launched + c[0], won: s.won + c[1], lost: s.lost + c[2], expected: s.expected + (c[3] ?? 0), complete: s.complete && (c[1] + c[2] === 0 || c[3] !== undefined) });
export type Totals = { launched: number; won: number; lost: number; open: number; /** Quantas se esperava acertar, das decididas. */ expected: number | null };
const totals = ({ launched, won, lost, expected, complete }: Sum): Totals => ({ launched, won, lost, open: launched - won - lost, expected: complete && won + lost > 0 ? expected : null });
/**
 * O registo das escolhas só guarda dois meses; a contagem fica para sempre. Os dias que ainda lá estão inteiros
 * contam-se de novo, os mais antigos já não mudam.
 */
const RULE = 2;
const same = (a: Partial<Record<AnySport, Count>>, b: Partial<Record<AnySport, Count>>): boolean => { const text = (x: typeof a) => Object.entries(x).map(([k, c]) => `${k}:${c.slice(0, 3).join()}`).sort().join("|"); return text(a) === text(b); };
export function updateCounts(before: CountFile | null, football: readonly Counted[], sports: readonly Counted[], now: number, keepDays = 60, live: readonly Counted[] = [], multis: readonly Counted[] = [], specials: readonly Counted[] = []): CountFile {
  const dias: CountFile["dias"] = before?.regra === RULE ? { ...before.dias } : {}, oldest = new Date(now - (keepDays - 2) * DAY).toISOString().slice(0, 10);
  const byDay = (list: readonly Counted[]) => { const days = new Map<string, Counted[]>(); for (const p of list) { const day = gameDay(p); days.set(day, [...(days.get(day) ?? []), p]); } return days; };
  // Um dia que ainda se pode contar inteiro e ficou sem apostas de um tipo perde o número antigo.
  const fresh = (key: "f" | "m" | "v" | "x" | "e" | "d" | "vd", days: ReadonlyMap<string, unknown>) => {
    const first = [...days.keys()].sort()[0];
    for (const day of first ? Object.keys(dias) : []) if (day >= oldest && day >= first && !days.has(day) && dias[day][key]) { const { [key]: _gone, ...rest } = dias[day]; if (key === "d") delete rest.gd; dias[day] = rest; if (rest.g && key !== "d" && key !== "vd") { const { [key]: _old, ...g } = rest.g; dias[day] = { ...rest, g }; } }
  };
  for (const [key, picks] of [["f", football], ["m", sports], ["v", live], ["x", multis], ["e", specials]] as const) {
    const days = byDay(picks);
    fresh(key, days);
    for (const [day, list] of days) if (day >= oldest || !dias[day]?.[key]) dias[day] = { ...dias[day], [key]: countOf(list), g: { ...dias[day]?.g, [key]: gainOf(list) } };
    // Os dias antigos foram contados antes de haver lucro: junta-se, sem mexer na contagem.
    else if (!dias[day].g?.[key] && countOf(list).slice(0, 3).join() === dias[day][key]!.slice(0, 3).join()) dias[day] = { ...dias[day], g: { ...dias[day].g, [key]: gainOf(list) } };
  }
  for (const [key, list] of [["d", [...football, ...sports, ...live, ...specials]], ["vd", live]] as const) {
    const days = byDay(list);
    fresh(key, days);
    for (const [day, own] of days) {
      const old = dias[day]?.[key];
      if (day >= oldest || !old) dias[day] = { ...dias[day], [key]: bySport(own), ...(key === "d" ? { gd: gainBySport(own) } : {}) };
      // Um dia antigo só recebe o lucro por desporto se a lista ainda o tiver inteiro.
      else if (key === "d" && !dias[day].gd && same(bySport(own), old)) dias[day] = { ...dias[day], gd: gainBySport(own) };
    }
  }
  return { em: new Date(now).toISOString(), regra: RULE, dias };
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const at = (day: string) => Date.parse(`${day}T12:00:00Z`), iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const short = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;
/** A semana começa à segunda-feira. */
const monday = (day: string) => iso(at(day) - ((new Date(at(day)).getUTCDay() + 6) % 7) * DAY);
export function spanKey(day: string, span: Span): string {
  return span === "sempre" ? "sempre" : span === "dia" ? day : span === "semana" ? monday(day) : span === "mes" ? day.slice(0, 7) : day.slice(0, 4);
}
export function spanLabel(key: string, span: Span, today: string): string {
  if (key === spanKey(today, span)) return { dia: "Hoje", semana: "Esta semana", mes: "Este mês", ano: "Este ano", sempre: "Desde o início" }[span];
  if (span === "dia") return key === iso(at(today) - DAY) ? "Ontem" : key > today ? `Dia ${short(key)}, por jogar` : `Dia ${short(key)}`;
  if (span === "semana") return `${short(key)} a ${short(iso(at(key) + 6 * DAY))}`;
  return span === "mes" ? `${MONTHS[Number(key.slice(5)) - 1]} de ${key.slice(0, 4)}` : key;
}
/** Primeiro e último dia de um período. */
export function spanRange(key: string, span: Span): [from: string, to: string] {
  if (span === "sempre") return ["0000-01-01", "9999-12-31"];
  if (span === "dia") return [key, key];
  if (span === "semana") return [key, iso(at(key) + 6 * DAY)];
  return span === "mes" ? [`${key}-01`, new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).toISOString().slice(0, 10)] : [`${key}-01-01`, `${key}-12-31`];
}
export type Period = Totals & { key: string; label: string };
/** Do mais recente para o mais antigo; o período de hoje aparece sempre, mesmo a zeros. */
export function periods(file: CountFile | null, span: Span, sport: CountSport, today: string, /** Dia que tem de aparecer, mesmo sem tips. */ day = today): Period[] {
  const sums = new Map<string, Sum>([[spanKey(today, span), ZERO], [spanKey(day, span), ZERO]]);
  for (const [day, own] of Object.entries(file?.dias ?? {})) for (const part of sport === "tudo" ? [own.f, own.m, own.v, own.e, own.x] : [own[sport]]) {
    if (!part) continue;
    const key = spanKey(day, span);
    sums.set(key, plus(sums.get(key) ?? ZERO, part));
  }
  return [...sums].sort((a, b) => b[0].localeCompare(a[0])).map(([key, sum]) => ({ key, label: spanLabel(key, span, today), ...totals(sum) }));
}
/** Cada desporto num período, do que teve mais apostas para o que teve menos. */
export function sportsIn(file: CountFile | null, span: Span, key: string, part: "d" | "vd"): Array<Totals & { sport: AnySport }> {
  const sums = new Map<AnySport, Sum>();
  for (const [day, own] of Object.entries(file?.dias ?? {})) if (spanKey(day, span) === key) for (const [sport, c] of Object.entries(own[part] ?? {}) as Array<[AnySport, Count]>) sums.set(sport, plus(sums.get(sport) ?? ZERO, c));
  return [...sums].map(([sport, sum]) => ({ sport, ...totals(sum) })).sort((a, b) => b.launched - a.launched);
}
/** A conta de um só período, mesmo que não tenha nada. */
export const periodOf = (file: CountFile | null, span: Span, key: string, sport: CountSport, today: string): Period =>
  periods(file, span, sport, today, span === "dia" ? key : today).find((p) => p.key === key) ?? { key, label: spanLabel(key, span, today), ...totals(ZERO) };
/** Primeiro dia com apostas contadas. */
export const firstDay = (file: CountFile | null): string | null => Object.keys(file?.dias ?? {}).sort()[0] ?? null;

const PARTS: readonly Part[] = ["f", "m", "v", "e", "x"];
export type Profit = { /** Apostas decididas. */ n: number; /** Lucro por unidade apostada: 0,05 são 5%. */ taxa: number | null; casa: { n: number; taxa: number | null } };
/** Lucro ou perda de um período, com o mesmo valor em todas as apostas. */
export function profitOf(file: CountFile | null, span: Span, key: string, part: Part | "tudo" = "tudo"): Profit {
  const sum: Gain = [0, 0, 0, 0];
  for (const [day, own] of Object.entries(file?.dias ?? {})) if (spanKey(day, span) === key) for (const p of part === "tudo" ? PARTS : [part]) own.g?.[p]?.forEach((v, i) => { sum[i] += v; });
  const rate = (n: number, profit: number) => (n ? profit / n : null);
  return { n: sum[0], taxa: rate(sum[0], sum[1]), casa: { n: sum[2], taxa: rate(sum[2], sum[3]) } };
}
/** Lucro de cada desporto, do que teve mais apostas para o que teve menos. `faltam`: apostas simples antigas de que só se sabe o total. */
export function profitBySport(file: CountFile | null, span: Span, key: string): { linhas: Array<Profit & { sport: AnySport }>; faltam: number } {
  const sums = new Map<AnySport, Gain>();
  let simple = 0;
  for (const [day, own] of Object.entries(file?.dias ?? {})) if (spanKey(day, span) === key) {
    for (const p of PARTS) if (p !== "x") simple += own.g?.[p]?.[0] ?? 0;
    for (const [sport, g] of Object.entries(own.gd ?? {}) as Array<[AnySport, Gain]>) { const sum = sums.get(sport) ?? [0, 0, 0, 0]; sums.set(sport, sum.map((v, i) => v + g[i]) as Gain); }
  }
  const linhas = [...sums].filter(([, g]) => g[0] > 0).map(([sport, g]) => ({ sport, n: g[0], taxa: g[1] / g[0], casa: { n: g[2], taxa: g[2] ? g[3] / g[2] : null } })).sort((a, b) => b.n - a.n);
  return { linhas, faltam: Math.max(0, simple - linhas.reduce((s, l) => s + l.n, 0)) };
}
export type ProfitDay = { dia: string; n: number; taxa: number };
/** O resultado acumulado no fim de cada dia, desde o início. O último é o total. */
export function profitCurve(file: CountFile | null): ProfitDay[] {
  let n = 0, profit = 0;
  return Object.keys(file?.dias ?? {}).sort().flatMap((dia) => {
    const before = n;
    for (const p of PARTS) { const g = file?.dias[dia].g?.[p]; if (g) { n += g[0]; profit += g[1]; } }
    return n > before ? [{ dia, n, taxa: profit / n }] : [];
  });
}
/** Há dias com apostas de que ainda não se sabe o lucro. */
export const lacksProfit = (file: CountFile | null, part: Part): boolean => Object.values(file?.dias ?? {}).some((d) => d[part] && !d.g?.[part]);
