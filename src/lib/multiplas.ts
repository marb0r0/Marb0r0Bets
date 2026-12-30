/**
 * Múltiplas do dia: juntam apostas de jogos diferentes em que o modelo e os agentes têm muita confiança.
 *
 * Nas normais manda o acerto: nenhuma sai com menos de 65% de hipótese, e o número de jogos é o que couber nessa conta.
 * As grandes, de 7 a 10 jogos, pagam mais e falham cerca de metade das vezes: contam-se à parte. A
 * hipótese é o produto das hipóteses de cada jogo; medido em jogos passados, acertam o que prometem: ver
 * "Múltiplas" em docs/AGENT_ARCHITECTURE.md. As odds de casas diferentes não se podem juntar, por isso só se diz a mínima.
 */
import type { SavedPick } from "./day-picks.ts";
import { lisbonDay, lisbonTime } from "./hora.ts";
import type { OtherSport } from "./multi-sport-types.ts";

export type MultiLeg = Pick<SavedPick, "matchId" | "match" | "kickoff" | "market" | "title" | "probability" | "won" | "score" | "antes"> & {
  sport?: OtherSport; selection?: string;
  /** O jogo foi adiado: sai da múltipla e a odd desce. */
  nula?: true;
  /** Houve prolongamento e não se sabe como estava aos 90 minutos, que é o que conta para as casas. */
  incerta?: true;
  /** Resultado e minuto enquanto se joga. */
  ao?: [number, number]; minuto?: string;
  logos?: [string | null, string | null];
  /** Os agentes também escolheram esta aposta. */
  agentes?: true;
  /** Cantos, remates ou números de um jogador. */
  esp?: true;
};
export type Multi = { id: string; day: string; em: string; pernas: MultiLeg[]; won?: boolean; nula?: true; fim?: string };
export type MultiFile = { em: string; desde: string; lista: Multi[] };
export type MultiCount = { n: number; certas: number; previstas: number; desde: string; /** As de 7 a 10 jogos, à parte das outras. */ grandes?: Sum; /** As de odd 5 a 20, também à parte. */ altas?: Sum };
type Sum = { n: number; certas: number; previstas: number };

const MINUTE = 60_000, DAY = 86_400_000;
const NAMES = ["", "", "Dupla", "Tripla", "Quádrupla", "Quíntupla"];
/** As de cada dia têm número; as primeiras, de 27 de dezembro, só tinham o tipo. */
export const multiName = (m: Pick<Multi, "id" | "pernas">): string => { const big = /\|G(\d+)$/.exec(m.id)?.[1], high = /\|A(\d+)$/.exec(m.id)?.[1], n = /\|(\d+)$/.exec(m.id)?.[1]; return high ? `Múltipla alta ${high}` : big ? `Múltipla grande ${big}` : n ? `Múltipla ${n}` : NAMES[m.pernas.length] ?? "Múltipla"; };
/** Hipótese mínima de cada múltipla e de cada jogo. Com o travão posto, os dois sobem. */
export const FLOOR = 0.65;
const MIN_LEG = 0.78, MAX_LEG = 0.94, CAREFUL = { floor: 0.72, leg: 0.84 };
/** Acima disto a odd é tão baixa que não vale a pena. */
const TOO_SAFE = 0.8, MAX_LEGS = 5;
/** As grandes: só jogos muito seguros, cada jogo só numa grande, duas por dia. O tamanho vai variando. */
const BIG_SIZES = [8, 10, 7, 9], BIG_MIN_LEG = 0.82, BIG_FLOOR = 0.25, BIG_PER_DAY = 2, BIG_WEAK = 2;
export const isBig = (m: Pick<Multi, "id">): boolean => /\|G\d+$/.test(m.id);
/**
 * As altas: 4 a 6 jogos com odds mais fortes, para arriscar pouco e ganhar mais. A odd vai variando de 5 a 20, e por
 * isso falham quase sempre: a de 5 acerta uma em cada cinco, a de 20 uma em cada vinte.
 */
const HIGH_ODDS = [5, 8, 12, 20], HIGH_PER_DAY = 3, HIGH_PER_TURN = 2, HIGH_LEG = [0.55, 0.8] as const, HIGH_SLACK = 1.15, HIGH_OTHERS = 2;
/** Tipos que, entre 55% e 80%, prometiam mais do que cumpriam em 14 430 jogos já acabados. */
const HIGH_OUT = new Set(["12", "Over 2,5", "Under 2,5", "BTTS — Não"]);
export const isHigh = (m: Pick<Multi, "id">): boolean => /\|A\d+$/.test(m.id);
/** As do dia a dia, de acerto alto. */
const isUsual = (m: Pick<Multi, "id">): boolean => !isBig(m) && !isHigh(m);
/** Até seis por dia, em grupos de três: as da tarde já contam com o que se soube entretanto. */
export const PER_DAY = 6;
/** Cantos e jogadores andam à volta de 77%: entram com menos do que as outras, uma por múltipla e nunca com o travão posto. */
const ESP_LEG = 0.74;
const PER_TURN = 3, TURN_GAP = 150 * MINUTE;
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

/** `firme`: o jogo tem odds publicadas, e a nossa conta parte delas. */
export type MultiPick = SavedPick & { sport?: OtherSport; selection?: string; agentes?: boolean; firme?: boolean; esp?: true };
/** Se as últimas acertarem claramente menos do que o prometido, aperta-se a regra até voltarem ao normal. */
export function braked(saved: readonly Multi[]): boolean {
  const last = saved.filter((m) => isUsual(m) && m.won !== undefined && multiChance(m) >= 0.6).slice(-20);
  if (last.length < 8) return false;
  const chances = last.map(multiChance), hope = chances.reduce((s, p) => s + p, 0), spread = Math.sqrt(chances.reduce((s, p) => s + p * (1 - p), 0));
  return last.filter((m) => m.won).length < hope - 1.2 * spread;
}
/** O mesmo travão para as altas: falham quase sempre, por isso só se decide com mais casos. Travadas, sai uma por dia e só até à odd 8. */
export function highBraked(saved: readonly Multi[]): boolean {
  const last = saved.filter((m) => isHigh(m) && m.won !== undefined).slice(-60);
  if (last.length < 25) return false;
  const chances = last.map(multiChance), hope = chances.reduce((s, p) => s + p, 0), spread = Math.sqrt(chances.reduce((s, p) => s + p * (1 - p), 0));
  return last.filter((m) => m.won).length < hope - 2 * spread;
}
const legOf = ({ matchId, match, kickoff, market, title, probability, sport, selection, agentes, logos, esp }: MultiPick): MultiLeg => ({ matchId, match, kickoff, market, title, probability, ...(logos ? { logos } : {}), ...(agentes ? { agentes: true as const } : {}), ...(esp ? { esp: true as const } : {}), ...(sport ? { sport, selection: selection ?? title } : {}) });
/**
 * As de 7 a 10 jogos, com os mais seguros do dia. Em 2 318 múltiplas destas feitas com jogos passados acertaram o
 * prometido em todos os tamanhos: de 61% com 7 jogos a 51% com 10. Podem repetir jogos das normais, nunca de outra grande.
 */
export function buildBig(picks: readonly MultiPick[], saved: readonly Multi[], now: number, usable: (market: string) => boolean = () => true): Multi[] {
  const em = new Date(now).toISOString(), day = lisbonDay(em), all = saved.filter(isBig), mine = all.filter((m) => m.day === day);
  if (Number(lisbonTime(em).slice(0, 2)) < FROM_HOUR || mine.length >= BIG_PER_DAY || mine.some((m) => now - Date.parse(m.em) < TURN_GAP)) return [];
  const used = new Set(mine.flatMap((m) => m.pernas.map((l) => l.matchId))), pool: MultiPick[] = [];
  let weak = 0;
  for (const p of picks.filter((p) => p.day === day && p.won === undefined && !p.esp && p.probability >= BIG_MIN_LEG && p.probability <= MAX_LEG && Date.parse(p.kickoff) - now >= MIN_LEFT && (p.sport || usable(p.market))).sort((a, b) => b.probability - a.probability || legKey(a).localeCompare(legKey(b)))) {
    if (used.has(p.matchId) || (!p.firme && !p.sport && ++weak > BIG_WEAK)) continue;
    used.add(p.matchId);
    pool.push(p);
  }
  const wanted = BIG_SIZES[all.length % BIG_SIZES.length];
  // Se não houver jogos para o tamanho pedido, faz-se uma mais pequena, mas nunca com menos de sete.
  for (let size = Math.min(wanted, pool.length); size >= 7; size -= 1) {
    const legs = pool.slice(0, size), chance = legs.reduce((c, p) => c * p.probability, 1);
    if (chance >= BIG_FLOOR) return [{ id: `${day}|G${mine.length + 1}`, day, em, pernas: legs.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).map(legOf) }];
  }
  return [];
}
/** As altas de hoje. Um jogo só entra numa delas; podem repetir jogos das outras múltiplas. */
export function buildHigh(picks: readonly MultiPick[], saved: readonly Multi[], now: number, usable: (market: string) => boolean = () => true): Multi[] {
  const em = new Date(now).toISOString(), day = lisbonDay(em), all = saved.filter(isHigh), mine = all.filter((m) => m.day === day), out: Multi[] = [];
  if (Number(lisbonTime(em).slice(0, 2)) < FROM_HOUR || mine.some((m) => now - Date.parse(m.em) < TURN_GAP)) return [];
  const used = new Set(mine.flatMap((m) => m.pernas.map((l) => l.matchId))), other = (p: MultiPick) => Boolean(p.sport);
  // A prova foi feita com futebol com odds publicadas: sem elas, e nos cantos e jogadores, não entra nada; das outras modalidades, duas no máximo.
  const pool = picks.filter((p) => p.day === day && p.won === undefined && !p.esp && (p.firme || p.sport) && p.probability >= HIGH_LEG[0] && p.probability <= HIGH_LEG[1] && Date.parse(p.kickoff) - now >= MIN_LEFT && (p.sport || (usable(p.market) && !HIGH_OUT.has(p.market))));
  const careful = highBraked(saved), odds = careful ? HIGH_ODDS.slice(0, 2) : HIGH_ODDS;
  while (out.length < Math.min(HIGH_PER_TURN, (careful ? 1 : HIGH_PER_DAY) - mine.length)) {
    const goal = 1 / odds[(all.length + out.length) % odds.length];
    let best: { legs: MultiPick[]; chance: number; miss: number } | null = null;
    for (const size of [4, 5, 6]) {
      const legs: MultiPick[] = [];
      let chance = 1;
      while (legs.length < size) {
        // Cada jogo cobre a sua parte do que falta para a odd pedida; com isso igual, primeiro o que os agentes também escolheram.
        const ideal = (goal / chance) ** (1 / (size - legs.length)), far = (p: MultiPick) => Math.abs(p.probability - ideal) - (p.agentes ? 0.03 : 0) - (p.firme ? 0.01 : 0);
        const next = pool.filter((p) => !used.has(p.matchId) && !legs.some((l) => l.matchId === p.matchId) && !(other(p) && legs.filter(other).length >= HIGH_OTHERS) && legs.filter((l) => l.market === p.market).length < 2).sort((a, b) => far(a) - far(b) || legKey(a).localeCompare(legKey(b)))[0];
        if (!next) break;
        legs.push(next);
        chance *= next.probability;
      }
      const miss = Math.abs(Math.log(chance / goal));
      if (legs.length === size && miss <= Math.log(HIGH_SLACK) && (!best || miss < best.miss - 0.05)) best = { legs, chance, miss };
    }
    if (!best) break;
    for (const l of best.legs) used.add(l.matchId);
    out.push({ id: `${day}|A${mine.length + out.length + 1}`, day, em, pernas: best.legs.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).map(legOf) });
  }
  return out;
}
/** As próximas de hoje. Uma múltipla feita já não muda e um jogo só entra numa: um resultado não perde duas. */
export function buildMultis(picks: readonly MultiPick[], saved: readonly Multi[], now: number, usable: (market: string) => boolean = () => true): Multi[] {
  const em = new Date(now).toISOString(), day = lisbonDay(em), mine = saved.filter((m) => m.day === day && isUsual(m));
  if (Number(lisbonTime(em).slice(0, 2)) < FROM_HOUR || mine.some((m) => now - Date.parse(m.em) < TURN_GAP)) return [];
  const careful = braked(saved), floor = careful ? CAREFUL.floor : FLOOR, leg = careful ? CAREFUL.leg : MIN_LEG, used = new Set(mine.flatMap((m) => m.pernas.map((l) => l.matchId)));
  // Primeiro o que os agentes também escolheram e os jogos com odds; com isso igual, o mais provável.
  const enough = (p: MultiPick) => (p.esp ? !careful && p.probability >= ESP_LEG : p.probability >= leg);
  const trust = (p: MultiPick) => p.probability + (p.agentes ? 0.03 : 0) + (p.firme || p.sport ? 0.02 : 0);
  const pool: MultiPick[] = [];
  for (const p of picks.filter((p) => p.day === day && p.won === undefined && enough(p) && p.probability <= MAX_LEG && Date.parse(p.kickoff) - now >= MIN_LEFT && (p.sport || p.esp || usable(p.market))).sort((a, b) => trust(b) - trust(a) || legKey(a).localeCompare(legKey(b)))) {
    if (used.has(p.matchId)) continue;
    used.add(p.matchId);
    pool.push(p);
  }
  const out: Multi[] = [], weak = (p: MultiPick) => !p.firme && !p.sport && !p.esp;
  while (pool.length > 1 && out.length < Math.min(careful ? 1 : PER_TURN, PER_DAY - mine.length)) {
    const legs = [pool.shift()!];
    let chance = legs[0].probability;
    while (legs.length < MAX_LEGS) {
      // Junta-se o jogo que deixa a conta mais perto do mínimo sem passar dele. Sem odds publicadas, só um por múltipla.
      const fit = pool.filter((p) => chance * p.probability >= floor && !(weak(p) && legs.some(weak)) && !(p.esp && legs.some((l) => l.esp))).sort((a, b) => a.probability - (a.agentes ? 0.03 : 0) - (b.probability - (b.agentes ? 0.03 : 0)) || legKey(a).localeCompare(legKey(b)))[0];
      if (!fit) break;
      pool.splice(pool.indexOf(fit), 1);
      legs.push(fit);
      chance *= fit.probability;
    }
    if (legs.length < 2 || chance > TOO_SAFE) continue;
    const pernas = legs.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).map(legOf);
    out.push({ id: `${day}|${mine.length + out.length + 1}`, day, em, pernas });
  }
  return out;
}

/** O que se sabe dos jogos: resultados do futebol, jogos anulados e o registo das outras modalidades (`null` se falhou). */
export type Known = { football: (leg: MultiLeg) => { won?: boolean; score?: string }; voided: ReadonlySet<string>; sports: readonly MultiPick[] | null; /** Cantos e jogadores, com o que já se decidiu. */ specials?: readonly MultiPick[] };
export function settleMultis(list: readonly Multi[], { football, voided, sports, specials = [] }: Known, now: number): Multi[] {
  const known = new Map((sports ?? []).map((p) => [legKey(p), p])), special = new Map(specials.map((p) => [legKey(p), p]));
  return list.map((m) => (m.pernas.some(isOpenLeg) ? closeMulti({ ...m, pernas: m.pernas.map((l): MultiLeg => {
    // Sem o registo das modalidades não se sabe nada das pernas delas.
    if (!isOpenLeg(l) || (l.sport && !sports)) return l;
    if (l.esp) { const p = special.get(legKey(l)) as (MultiPick & { nula?: true }) | undefined; return !p ? l : p.nula ? { ...l, nula: true } : p.won === undefined ? l : { ...l, won: p.won, ...(p.score ? { score: p.score } : {}) }; }
    const p = l.sport ? known.get(legKey(l)) : football(l);
    // Uma escolha que saiu do registo é um jogo adiado.
    if (!p || (!l.sport && voided.has(l.matchId))) return { ...l, nula: true };
    // Acabou há dias e continua sem resultado aos 90: foi a prolongamento.
    if (p.won === undefined) return now - Date.parse(l.kickoff) > 3 * DAY ? { ...l, incerta: true } : l;
    return { ...l, won: p.won, ...(p.score ? { score: p.score } : {}) };
  }) }, now) : m));
}

/** As que já só dependem de um jogo, com os outros todos certos. */
export const oneToGo = (list: readonly Multi[]): Multi[] => list.filter((m) => { const real = counts(m); return isOpenMulti(m) && real.length > 1 && real.filter((l) => l.won).length === real.length - 1 && real.some(isOpenLeg); });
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
  return [...out, ...own.values()].sort((a, b) => a.em.localeCompare(b.em) || a.id.localeCompare(b.id));
}
export function countMultis(list: readonly Multi[]): MultiCount | null {
  const closed = list.filter((m) => m.won !== undefined), sum = (own: readonly Multi[]) => ({ n: own.length, certas: own.filter((m) => m.won).length, previstas: Number(own.reduce((s, m) => s + multiChance(m), 0).toFixed(1)) });
  const big = closed.filter(isBig), high = closed.filter(isHigh);
  return closed.length ? { ...sum(closed.filter(isUsual)), desde: closed.reduce((d, m) => (m.day < d ? m.day : d), closed[0].day), ...(big.length ? { grandes: sum(big) } : {}), ...(high.length ? { altas: sum(high) } : {}) } : null;
}
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
export const isMulti = (raw: unknown): raw is Multi => {
  const m = raw as Partial<Multi> | null;
  return Boolean(m && text(m.id) && text(m.day) && Array.isArray(m.pernas) && m.pernas.length > 1 && m.pernas.every((l) => text(l.matchId) && text(l.title) && text(l.match) && l.probability > 0 && l.probability < 1 && Number.isFinite(Date.parse(l.kickoff))));
};
