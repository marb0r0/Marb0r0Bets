/** Apostas das outras modalidades em três níveis, a partir da hipótese de vitória e dos pontos esperados. */
import { TIERS, type TierId } from "./bet-tiers.ts";
import type { Cell, ScoreView, Side } from "./distribuicoes.ts";

export { normalCdf, normalQuantile } from "./distribuicoes.ts";

export type SportBetKind = "vencedor" | "handicap" | "protecao" | "mais" | "menos" | "marca" | "limite" | "vence-mais" | "vence-menos" | "sets" | "sets-limpo" | "sets-menos" | "sets-mais" | "sets-rival" | `j-${"handicap" | "protecao" | "mais" | "menos" | "marca" | "limite" | "vence-mais" | "vence-menos"}`;
export type SportTierBet = { id: string; kind: SportBetKind; market: string; title: string; selection: string; probability: number; fairOdds: number; bookOdds: number | null; /** Hipótese antes da revisão da categoria. */ base?: number };
export type SportTiers = Record<TierId, SportTierBet[]>;
export type SportBetInput = {
  home: string; away: string; unit: string;
  pHome: number; /** Hipótese de empate, onde o há: tira-se a quem vence. */ draw?: number; bookHome?: number | null; bookAway?: number | null;
  /** Hipótese de cada resultado. No ténis e no voleibol conta jogos ou pontos, e `unit` diz quais. */
  view?: ScoreView | null;
  /** Para que lado cai o total previsto face ao habitual. */
  over?: boolean;
  /** Resultados em sets, quando o encontro se joga assim: 2 ou 3 para ganhar. */
  sets?: { toWin: 2 | 3; cells: Cell[] } | null;
};

export const comma = (value: number) => String(value).replace(".", ",");
/** "-4.5" passa a "vence por 5 ou mais pontos". */
export function handicapTitle(team: string, line: number, unit: string): string {
  if (line === 0) return `${team} vence (empate devolve)`;
  const whole = Number.isInteger(line);
  if (line < 0) return `${team} vence por ${Math.floor(-line) + 1} ou mais ${unit}${whole ? ` (por ${-line}, devolvem)` : ""}`;
  const by = Math.floor(line) + 1;
  return by === 1 ? `${team} não perde` : `${team} não perde por ${by} ou mais ${unit}${whole ? ` (por ${line}, devolvem)` : ""}`;
}

export const tierOf = (p: number): TierId => { const odds = 1 / p; return odds <= 1.25 ? "cautelosas" : odds <= 1.6 ? "normais" : "arriscadas"; };
/** Uma aposta arriscada continua a ter de ser possível: abaixo disto é lotaria. */
const LOWEST = 0.36, HIGHEST = 0.95;
/** Um favorito de nível cautelosas pode ser mais provável do que qualquer linha que valha a pena propor. */
const HIGHEST_LINE = 0.92;

/** Linha com meio ponto que deixa a probabilidade mais perto do centro do nível. */
function lineFor(tier: TierId, chance: (line: number) => number, centre: number, spread: number): number | null {
  const wanted = 1 / TIERS.find((t) => t.id === tier)!.target;
  let best: number | null = null, distance = Infinity;
  for (let line = Math.floor(centre - 2.4 * spread) + 0.5; line <= centre + 2.4 * spread; line += 1) {
    const p = chance(line);
    if (p < LOWEST || p > HIGHEST_LINE || tierOf(p) !== tier) continue;
    if (Math.abs(p - wanted) < distance) { distance = Math.abs(p - wanted); best = line; }
  }
  return best;
}

/** Marca das apostas que contam jogos do ténis ou pontos do voleibol, e não sets. */
const INNER = "Parciais · ";
/**
 * Todas as apostas que o jogo permite em cada nível, das que combinam melhor com a previsão para as que só entram
 * se faltarem: primeiro as do favorito e do lado para onde cai o total, no fim as do outro lado.
 */
export function buildSportTiers(input: SportBetInput): SportTiers {
  const { home, away, unit, pHome, view, sets } = input;
  const out: SportTiers = { cautelosas: [], normais: [], arriscadas: [] };
  const add = (tier: TierId | null, bet: Omit<SportTierBet, "fairOdds" | "bookOdds" | "selection"> & { bookOdds?: number | null; selection?: string }) => {
    if (!(bet.probability >= LOWEST) || bet.probability > HIGHEST) return;
    out[tier ?? tierOf(bet.probability)].push({ ...bet, selection: bet.selection ?? bet.title, fairOdds: 1 / bet.probability, bookOdds: bet.bookOdds ?? null });
  };
  const fav: Side = pHome >= 0.5 ? "home" : "away", dog: Side = fav === "home" ? "away" : "home", names = { home, away }, team = names[fav], rival = names[dog], p = Math.max(pHome, 1 - pHome), won = 1 - (input.draw ?? 0);
  add(null, { id: fav === "home" ? "1" : "2", kind: "vencedor", market: `Vencedor · ${team}`, title: `${team} vence`, selection: team, probability: p * won, bookOdds: fav === "home" ? input.bookHome : input.bookAway });

  if (sets) {
    const { toWin, cells } = sets, of = (test: (won: number, lost: number) => boolean) => cells.reduce((s, c) => s + (test(fav === "home" ? c.sh! : c.sa!, fav === "home" ? c.sa! : c.sh!) ? c.p : 0), 0);
    const limit = toWin === 2 ? "2,5" : "3,5", short = of((w, l) => Math.min(w, l) === 0);
    add(null, { id: "s-um", kind: "sets", market: `Set ${team}`, title: `${team} ganha pelo menos um set`, probability: of((w) => w >= 1) });
    add(null, { id: "s-limpo", kind: "sets-limpo", market: `Sets ${team}`, title: `${team} vence sem perder sets`, probability: of((w, l) => w > l && l === 0) });
    add(null, short >= 0.5
      ? { id: "s-menos", kind: "sets-menos", market: `Menos de ${limit} sets`, title: `Menos de ${limit} sets`, probability: short }
      : { id: "s-mais", kind: "sets-mais", market: `Mais de ${limit} sets`, title: `Mais de ${limit} sets`, probability: 1 - short });
  }
  if (view) {
    const inner = sets ? INNER : "", k = (kind: string) => (sets ? `j-${kind}` : kind) as SportBetKind, over = input.over ?? true, { mean, sd } = view;
    const total = (tier: TierId, up: boolean) => {
      const chance = (l: number) => (up ? view.total(l) : 1 - view.total(l)), line = lineFor(tier, chance, mean.total, sd.total);
      if (line === null || line < 0) return;
      const market = `${up ? "Mais" : "Menos"} de ${comma(line)}`;
      add(tier, { id: `${up ? "t" : "u"}-${tier}`, kind: k(up ? "mais" : "menos"), market: inner + market, title: `${market} ${unit}`, probability: chance(line) });
    };
    const handicap = (tier: TierId, side: Side) => {
      // `line` é o que a diferença tem de superar: -5,5 quer dizer que pode perder por 5.
      const line = lineFor(tier, (l) => view.margin(side, l), side === "home" ? mean.margin : -mean.margin, sd.margin);
      if (line === null || Math.abs(line) < 1) return;
      add(tier, { id: `${side === fav ? "h" : "p"}-${tier}`, kind: k(side === fav ? "handicap" : "protecao"), market: `${inner}Handicap ${names[side]}`, title: handicapTitle(names[side], -line, unit), probability: view.margin(side, line) });
    };
    const points = (tier: TierId, side: Side, up: boolean) => {
      const chance = (l: number) => (up ? view.team(side, l) : 1 - view.team(side, l)), line = lineFor(tier, chance, mean[side], sd.team);
      if (line === null || line < 0) return;
      const verb = sets ? "faz" : "marca";
      add(tier, { id: `${up ? "e" : "l"}-${side}-${tier}`, kind: k(up ? "marca" : "limite"), market: `${inner}Pontos ${names[side]}`, title: up ? `${names[side]} ${verb} ${Math.ceil(line)} ou mais ${unit}` : `${names[side]} ${verb} no máximo ${Math.floor(line)} ${unit}`, probability: chance(line) });
    };
    const both = (tier: TierId, up: boolean) => {
      const line = lineFor(tier, (l) => view.both(fav, l, up) * won, mean.total, sd.total);
      if (line === null || line < 0) return;
      const market = `${up ? "mais" : "menos"} de ${comma(line)}`;
      add(tier, { id: `${up ? "v" : "w"}-${tier}`, kind: k(up ? "vence-mais" : "vence-menos"), market: `${inner}Vence e total · ${team}`, title: `${team} vence e há ${market} ${unit}`, probability: view.both(fav, line, up) * won });
    };
    for (const { id } of TIERS) {
      handicap(id, fav); total(id, over); points(id, fav, true); points(id, dog, over); both(id, over);
      if (id === "arriscadas") { both(id, !over); points(id, dog, false); continue; }
      handicap(id, dog); total(id, !over); both(id, !over); points(id, dog, !over); points(id, fav, false);
    }
  }
  // O adversário ganhar um set só entra se faltarem apostas.
  if (sets) add(null, { id: "s-rival", kind: "sets-rival", market: `Set ${rival}`, title: `${rival} ganha pelo menos um set`, probability: sets.cells.reduce((s, c) => s + ((dog === "home" ? c.sh! : c.sa!) >= 1 ? c.p : 0), 0) });
  return out;
}

export type FinalScore = { hs: number; as: number; parciais?: readonly [number, number] | null };
export type BetTest = (score: FinalScore) => boolean | null;
/** "vence e há mais de 215,5 pontos": a parte do total. */
function sumTest(selection: string): ((total: number) => boolean) | null {
  const seen = / e há (mais|menos) de (\d+(?:,\d+)?) /.exec(selection);
  if (!seen) return null;
  const line = Number(seen[2].replace(",", ".")), over = seen[1] === "mais";
  return (total) => total > line === over;
}

/** Lê a aposta uma vez e devolve a pergunta a fazer a cada resultado. `null` quando não se consegue ler. */
export function betTest(bet: { market: string; selection: string }, home: string, away: string): BetTest | null {
  if (bet.market.startsWith(INNER)) {
    const market = bet.market.slice(INNER.length), mixed = /^Vence e total · (.+)$/.exec(market);
    // Quem vence decide-se em sets; o total conta-se em jogos ou pontos.
    if (mixed) {
      const win = betTest({ market: `Vencedor · ${mixed[1]}`, selection: "" }, home, away), sum = sumTest(bet.selection);
      return win && sum ? (g) => { const won = win(g); return !g.parciais || won === null ? null : won && sum(g.parciais[0] + g.parciais[1]); } : null;
    }
    const own = betTest({ market, selection: bet.selection }, home, away);
    return own ? (g) => (g.parciais ? own({ hs: g.parciais[0], as: g.parciais[1] }) : null) : null;
  }
  const sideOf = (name: string) => (name === home ? 1 : name === away ? -1 : 0), find = (pattern: RegExp) => pattern.exec(bet.market)?.[1] ?? "";
  const winner = sideOf(find(/^Vencedor · (.+)$/));
  if (winner) return ({ hs, as }) => (hs === as ? null : (hs > as ? 1 : -1) === winner);
  const mixed = sideOf(find(/^Vence e total · (.+)$/));
  if (mixed) { const sum = sumTest(bet.selection); return sum ? ({ hs, as }) => (hs - as) * mixed > 0 && sum(hs + as) : null; }
  const total = /^(Mais|Menos) de (\d+(?:,\d+)?)(?: sets)?$/.exec(bet.market);
  if (total) { const line = Number(total[2].replace(",", ".")), over = total[1] === "Mais"; return ({ hs, as }) => hs + as > line === over; }
  const one = sideOf(find(/^Set (.+)$/));
  if (one) return ({ hs, as }) => (one > 0 ? hs : as) >= 1;
  const clean = sideOf(find(/^Sets (.+)$/));
  if (clean) return ({ hs, as }) => (clean > 0 ? hs > as && as === 0 : as > hs && hs === 0);
  const points = sideOf(find(/^Pontos (.+)$/));
  if (points) {
    const most = Number(/ no máximo (\d+) /.exec(bet.selection)?.[1] ?? NaN), least = Number(/ (?:marca|faz) (\d+) ou mais /.exec(bet.selection)?.[1] ?? NaN);
    return Number.isFinite(most) ? ({ hs, as }) => (points > 0 ? hs : as) <= most : Number.isFinite(least) ? ({ hs, as }) => (points > 0 ? hs : as) >= least : null;
  }
  const handicap = sideOf(find(/^Handicap (.+)$/));
  if (!handicap) return null;
  if (/ não perde$/.test(bet.selection)) return ({ hs, as }) => (hs - as) * handicap >= 0;
  const by = Number(/ por (\d+) ou mais /.exec(bet.selection)?.[1] ?? NaN), safe = / não perde por /.test(bet.selection);
  return Number.isFinite(by) ? ({ hs, as }) => { const margin = (hs - as) * handicap; return safe ? margin > -by : margin >= by; } : null;
}
/** Resultado de uma destas apostas. `null` quando não se consegue ler. */
export const betOutcome = (bet: { market: string; selection: string }, game: { home: string; away: string } & FinalScore): boolean | null => betTest(bet, game.home, game.away)?.(game) ?? null;

/** Jogos ou pontos somados de todos os sets. `null` noutros desportos, numa desistência ou se faltar um set. */
export function innerTotals(event: { sport?: string; homeScore: string | null; awayScore: string | null; detail?: string; linescores?: { home: string[]; away: string[] } | null }): [number, number] | null {
  if ((event.sport !== "tennis" && event.sport !== "volleyball") || !event.linescores || /ret|walk|w\/o|desist/i.test(event.detail ?? "")) return null;
  const played = Number(event.homeScore) + Number(event.awayScore), sides = [event.linescores.home, event.linescores.away].map((l) => l.map((x) => Number.parseInt(x, 10)));
  if (!(played > 0) || sides.some((l) => l.length !== played || l.some((v) => !Number.isFinite(v)))) return null;
  return [sides[0].reduce((s, v) => s + v, 0), sides[1].reduce((s, v) => s + v, 0)];
}
