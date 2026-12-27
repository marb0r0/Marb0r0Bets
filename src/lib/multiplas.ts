/**
 * Múltiplas do dia: juntam escolhas já feitas e gravadas, sempre de jogos diferentes. Não inventam apostas novas.
 *
 * A hipótese é o produto das hipóteses de cada jogo. Em 40 mil múltiplas de jogos passados, a conta bateu certo com o
 * real, um pouco acima: ver "Múltiplas" em docs/AGENT_ARCHITECTURE.md. As odds de casas diferentes não se podem juntar, por isso só se
 * diz a odd mínima.
 */
import type { SavedPick } from "./day-picks.ts";
import { lisbonDay, lisbonTime } from "./hora.ts";
import type { OtherSport } from "./multi-sport-types.ts";

export type MultiKind = "dupla" | "tripla" | "quadrupla";
export type MultiLeg = Pick<SavedPick, "matchId" | "match" | "kickoff" | "market" | "title" | "probability" | "won" | "score"> & {
  sport?: OtherSport; selection?: string;
  /** O jogo foi adiado: sai da múltipla e a odd desce. */
  nula?: true;
  /** Houve prolongamento e não se sabe como estava aos 90 minutos, que é o que conta para as casas. */
  incerta?: true;
  /** Resultado e minuto enquanto se joga. */
  ao?: [number, number]; minuto?: string;
  logos?: [string | null, string | null];
};
export type Multi = { id: string; day: string; tipo: MultiKind; em: string; pernas: MultiLeg[]; won?: boolean; nula?: true; fim?: string };
export type MultiFile = { em: string; desde: string; lista: Multi[] };
export type MultiCount = { n: number; certas: number; previstas: number; desde: string };

const MINUTE = 60_000, DAY = 86_400_000;
type Rule = { id: MultiKind; name: string; legs: number; target: number; min: number; max: number };
export const MULTI_KINDS: readonly Rule[] = [
  { id: "dupla", name: "Dupla", legs: 2, target: 0.6, min: 0.5, max: 0.72 },
  { id: "tripla", name: "Tripla", legs: 3, target: 0.44, min: 0.36, max: 0.56 },
  { id: "quadrupla", name: "Quádrupla", legs: 4, target: 0.28, min: 0.18, max: 0.38 },
];
export const multiName = (m: Pick<Multi, "tipo">): string => MULTI_KINDS.find((k) => k.id === m.tipo)!.name;
/** Só apostas com uma hipótese folgada: juntar palpites arriscados multiplica o erro de cada um. */
const MIN_LEG = 0.62, MAX_LEG = 0.92;
/** Antes das 8 ainda faltam escolhas do dia; a poucos minutos do jogo já não há tempo para apostar. */
const FROM_HOUR = 8, MIN_LEFT = 20 * MINUTE;
export const MULTI_DAYS = 60;

export const legKey = (p: Pick<MultiLeg, "matchId" | "market" | "title">): string => `${p.matchId}|${p.market}|${p.title}`;
const counts = (m: Pick<Multi, "pernas">) => m.pernas.filter((l) => !l.nula);
/** Os jogos que não contam saem da conta, como fazem as casas. */
export const multiChance = (m: Pick<Multi, "pernas">): number => counts(m).reduce((p, l) => p * l.probability, 1);
export const multiOdds = (m: Pick<Multi, "pernas">): number => Math.ceil(100 / multiChance(m) - 1e-6) / 100;
export const isOpenLeg = (l: MultiLeg): boolean => l.won === undefined && !l.nula && !l.incerta;
export const isOpenMulti = (m: Multi): boolean => m.won === undefined && !m.nula;
export const multiStart = (m: Pick<Multi, "pernas">): number => Math.min(...m.pernas.map((l) => Date.parse(l.kickoff)));

/** Uma perna errada perde a múltipla logo; para ganhar têm de estar todas decididas. Com uma incerta, a múltipla não conta. */
export function closeMulti(m: Multi, now: number): Multi {
  if (!isOpenMulti(m)) return m;
  const real = counts(m), fim = new Date(now).toISOString();
  if (!real.length) return { ...m, nula: true, fim };
  if (real.some((l) => l.won === false)) return { ...m, won: false, fim };
  if (real.every((l) => l.won === true || l.incerta) && real.some((l) => l.incerta)) return { ...m, nula: true, fim };
  return real.every((l) => l.won === true) ? { ...m, won: true, fim } : m;
}

type Candidate = SavedPick & { sport?: OtherSport; selection?: string };
function* groups<T>(list: readonly T[], size: number, from = 0): Generator<T[]> {
  if (!size) { yield []; return; }
  for (let i = from; i <= list.length - size; i++) for (const rest of groups(list, size - 1, i + 1)) yield [list[i], ...rest];
}
/** As que faltam para hoje. Uma múltipla feita já não muda. */
export function buildMultis(picks: readonly Candidate[], saved: readonly Multi[], now: number, usable: (market: string) => boolean = () => true): Multi[] {
  const em = new Date(now).toISOString(), day = lisbonDay(em);
  if (Number(lisbonTime(em).slice(0, 2)) < FROM_HOUR) return [];
  const seen = new Set<string>(), pool = picks.filter((p) => p.day === day && p.won === undefined && p.probability >= MIN_LEG && p.probability <= MAX_LEG && Date.parse(p.kickoff) - now >= MIN_LEFT && (p.sport || usable(p.market)))
    // A mesma aposta pode estar em duas listas.
    .filter((p) => !seen.has(legKey(p)) && Boolean(seen.add(legKey(p))));
  const mine = saved.filter((m) => m.day === day), bets = new Set(mine.flatMap((m) => m.pernas.map(legKey))), games = new Map<string, number>();
  for (const l of mine.flatMap((m) => m.pernas)) games.set(l.matchId, (games.get(l.matchId) ?? 0) + 1);
  const out: Multi[] = [];
  for (const kind of MULTI_KINDS) {
    if (mine.some((m) => m.tipo === kind.id)) continue;
    let best: { legs: Candidate[]; cost: number } | null = null;
    // No máximo duas múltiplas com o mesmo jogo, e nunca com a mesma aposta: um só resultado não as pode perder todas.
    const free = pool.filter((p) => !bets.has(legKey(p)) && (games.get(p.matchId) ?? 0) < 2).sort((a, b) => a.matchId.localeCompare(b.matchId) || a.market.localeCompare(b.market)).slice(0, 26);
    for (const legs of groups(free, kind.legs)) {
      if (new Set(legs.map((l) => l.matchId)).size < kind.legs) continue;
      const chance = legs.reduce((p, l) => p * l.probability, 1);
      if (chance < kind.min || chance > kind.max) continue;
      const cost = Math.abs(Math.log(chance / kind.target)) + legs.reduce((s, l) => s + (games.get(l.matchId) ?? 0) * 0.12 + (/^(om|bm)-/.test(l.matchId) ? 0.05 : 0), 0);
      if (!best || cost < best.cost - 1e-9) best = { legs, cost };
    }
    if (!best) continue;
    const pernas = best.legs.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).map(({ matchId, match, kickoff, market, title, probability, sport, selection }): MultiLeg => ({ matchId, match, kickoff, market, title, probability, ...(sport ? { sport, selection: selection ?? title } : {}) }));
    for (const l of pernas) { bets.add(legKey(l)); games.set(l.matchId, (games.get(l.matchId) ?? 0) + 1); }
    out.push({ id: `${day}|${kind.id}`, day, tipo: kind.id, em, pernas });
  }
  return out;
}

/** Fecha com o registo das escolhas. Uma escolha que saiu do registo é um jogo adiado. */
export function settleMultis(list: readonly Multi[], picks: readonly Candidate[], now: number, sports = true): Multi[] {
  const known = new Map(picks.map((p) => [legKey(p), p]));
  return list.map((m) => (m.pernas.some(isOpenLeg) ? closeMulti({ ...m, pernas: m.pernas.map((l): MultiLeg => {
    // Sem o registo das modalidades não se sabe nada das pernas delas.
    if (!isOpenLeg(l) || (l.sport && !sports)) return l;
    const p = known.get(legKey(l));
    if (!p) return { ...l, nula: true };
    // Acabou há dias e continua sem resultado aos 90: foi a prolongamento.
    if (p.won === undefined && now - Date.parse(l.kickoff) > 3 * DAY) return { ...l, incerta: true };
    return p.won === undefined ? l : { ...l, won: p.won, ...(p.score ? { score: p.score } : {}) };
  }) }, now) : m));
}

/** Junta o que a recolha guardou ao que se viu ao vivo: cada perna fica com o fecho que já houver. */
export function mergeMultis(saved: readonly Multi[], seen: readonly Multi[], now: number): Multi[] {
  const own = new Map(seen.map((m) => [m.id, m])), out = saved.map((m) => {
    const live = own.get(m.id);
    own.delete(m.id);
    if (!live) return m;
    const legs = new Map(live.pernas.map((l) => [legKey(l), l])), known = isOpenMulti(live) ? m : live, { won: _won, nula: _nula, fim: _fim, ...base } = known;
    const next = closeMulti({ ...base, pernas: m.pernas.map((l) => {
      const both = { ...legs.get(legKey(l)), ...l }, { nula: _n, incerta: _i, ...clean } = both;
      // Um resultado a sério vale mais do que um "não conta".
      return both.won === undefined ? both : clean;
    }) }, now);
    return next.won === known.won && next.nula === known.nula && known.fim ? { ...next, fim: known.fim } : next;
  });
  return [...out, ...own.values()].sort((a, b) => a.em.localeCompare(b.em) || MULTI_KINDS.findIndex((k) => k.id === a.tipo) - MULTI_KINDS.findIndex((k) => k.id === b.tipo));
}
export function countMultis(list: readonly Multi[]): MultiCount | null {
  const done = list.filter((m) => m.won !== undefined);
  return done.length ? { n: done.length, certas: done.filter((m) => m.won).length, previstas: Number(done.reduce((s, m) => s + multiChance(m), 0).toFixed(1)), desde: done.reduce((d, m) => (m.day < d ? m.day : d), done[0].day) } : null;
}
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
export const isMulti = (raw: unknown): raw is Multi => {
  const m = raw as Partial<Multi> | null;
  return Boolean(m && text(m.id) && MULTI_KINDS.some((k) => k.id === m.tipo) && Array.isArray(m.pernas) && m.pernas.length > 1 && m.pernas.every((l) => text(l.matchId) && text(l.title) && text(l.match) && l.probability > 0 && l.probability < 1 && Number.isFinite(Date.parse(l.kickoff))));
};
