/** Como tem corrido o acerto ao longo do tempo e a revisão dos agentes com as escolhas que foram mostradas. */
import type { ArchiveMonth } from "./arquivo.ts";
import { allFootball } from "./day-picks.ts";
import { learnMarket, type MarketLesson } from "./learning.ts";
import type { AnySport } from "./multi-sport-types.ts";
import type { TierId } from "./bet-tiers.ts";

export type DayTally = [done: number, won: number, expected: number];
/** Por dia e desporto. */
export type Evolution = { em: string; dias: Record<string, Partial<Record<AnySport, DayTally>>> };
const round = (v: number) => Number(v.toFixed(3));

/** Refaz os dias dos meses que mudaram e deixa os outros como estão. */
export function updateEvolution(before: Evolution | null, months: Map<string, ArchiveMonth>, em: string): Evolution {
  const dias = Object.fromEntries(Object.entries(before?.dias ?? {}).filter(([day]) => !months.has(day.slice(0, 7))));
  for (const month of months.values()) {
    const add = (day: string, sport: AnySport, won: boolean, p: number) => {
      const own = ((dias[day] ??= {})[sport] ??= [0, 0, 0]);
      own[0] += 1; own[1] += won ? 1 : 0; own[2] = round(own[2] + p);
    };
    for (const p of [...allFootball(month), ...(month.vivo ?? [])]) if (p.won !== undefined) add(p.day, (p as { sport?: AnySport }).sport ?? "football", p.won, p.probability);
    for (const p of month.modalidades) if (p.won !== undefined) add(p.day, p.sport, p.won, p.probability);
  }
  return { em, dias: Object.fromEntries(Object.entries(dias).sort(([a], [b]) => a.localeCompare(b))) };
}

export type Step = "semana" | "mes";
export type Bucket = { key: string; label: string; done: number; won: number; expected: number };
const DAY = 86_400_000, SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monday = (day: string) => { const at = Date.parse(`${day}T12:00:00Z`); return new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };
export function buckets(file: Evolution | null, step: Step, sport: AnySport | "tudo"): Bucket[] {
  const out = new Map<string, Bucket>();
  for (const [day, sports] of Object.entries(file?.dias ?? {})) for (const [id, tally] of Object.entries(sports) as Array<[AnySport, DayTally]>) {
    if (sport !== "tudo" && id !== sport) continue;
    const key = step === "mes" ? day.slice(0, 7) : monday(day);
    const own = out.get(key) ?? { key, label: step === "mes" ? `${SHORT[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}` : `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`, done: 0, won: 0, expected: 0 };
    own.done += tally[0]; own.won += tally[1]; own.expected += tally[2];
    out.set(key, own);
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}
export function bySport(file: Evolution | null): Array<{ sport: AnySport; done: number; won: number; expected: number }> {
  const out = new Map<AnySport, { sport: AnySport; done: number; won: number; expected: number }>();
  for (const sports of Object.values(file?.dias ?? {})) for (const [id, [done, won, expected]] of Object.entries(sports) as Array<[AnySport, DayTally]>) {
    const own = out.get(id) ?? { sport: id, done: 0, won: 0, expected: 0 };
    own.done += done; own.won += won; own.expected += expected;
    out.set(id, own);
  }
  return [...out.values()].sort((a, b) => b.done - a.done);
}

export type ReviewGroup = `${"futebol" | "outras"}|${TierId}`;
export type Review = Partial<Record<ReviewGroup, MarketLesson>>;
/** Abaixo disto a sorte ainda explica qualquer diferença. */
export const REVIEW_MIN = 200;
/**
 * As escolhas são as apostas mais atraentes do dia, e por isso tendem a prometer um pouco a mais. Com resultados que
 * cheguem, compara-se o prometido com o acontecido em cada categoria; a correção só entra em uso se tiver melhorado
 * escolhas que ainda não conhecia.
 */
export function reviewPicks(months: Iterable<ArchiveMonth>): Review {
  const cases = new Map<ReviewGroup, Array<{ at: number; p: number; hit: number }>>();
  for (const month of months) for (const [part, picks] of [["futebol", month.futebol], ["outras", month.modalidades]] as const) for (const p of picks) {
    if (p.won === undefined || p.grande || !(p.probability > 0 && p.probability < 1)) continue;
    const key: ReviewGroup = `${part}|${p.tier}`;
    if (!cases.has(key)) cases.set(key, []);
    cases.get(key)!.push({ at: Date.parse(p.kickoff), p: p.base ?? p.probability, hit: p.won ? 1 : 0 });
  }
  return Object.fromEntries([...cases].map(([key, list]) => { const lesson = learnMarket(list); return [key, { ...lesson, ativa: lesson.ativa && lesson.casos >= REVIEW_MIN }]; }));
}
