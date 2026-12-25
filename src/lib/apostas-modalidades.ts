/** Apostas das outras modalidades em três níveis, a partir da hipótese de vitória e dos pontos esperados. */
import { TIERS, type TierId } from "./bet-tiers.ts";

export const normalCdf = (z: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = Math.exp((-z * z) / 2) * 0.3989423 * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - tail : tail;
};
export const normalQuantile = (p: number): number => {
  let low = -6, high = 6;
  for (let i = 0; i < 50; i++) { const mid = (low + high) / 2; if (normalCdf(mid) < p) low = mid; else high = mid; }
  return (low + high) / 2;
};

export type SportTierBet = { id: string; kind: "vencedor" | "handicap" | "total" | "equipa" | "sets"; market: string; title: string; selection: string; probability: number; fairOdds: number; bookOdds: number | null };
export type SportTiers = Record<TierId, SportTierBet[]>;
export type SportBetInput = {
  home: string; away: string; unit: string;
  pHome: number; bookHome?: number | null; bookAway?: number | null;
  /** Desvio da diferença final. A média sai da hipótese de vitória, para as apostas nunca se contradizerem. */
  marginSd?: number | null;
  /** Total esperado e para que lado cai a previsão. */
  total?: { mean: number; sd: number; over: boolean } | null;
  teamSd?: number | null;
  /** Sets para ganhar no ténis: 2 ou 3. */
  sets?: 2 | 3 | null;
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

const tierOf = (p: number): TierId => { const odds = 1 / p; return odds <= 1.25 ? "cautelosas" : odds <= 1.6 ? "normais" : "arriscadas"; };
/** Uma aposta arriscada continua a ter de ser possível: abaixo disto é lotaria. */
const LOWEST = 0.36, HIGHEST = 0.95;

/** Linha com meio ponto que deixa a probabilidade mais perto do centro do nível. */
function lineFor(tier: TierId, chance: (line: number) => number, centre: number, spread: number): number | null {
  const { target } = TIERS.find((t) => t.id === tier)!, wanted = 1 / target;
  let best: number | null = null, distance = Infinity;
  for (let line = Math.floor(centre - 2.2 * spread) + 0.5; line <= centre + 2.2 * spread; line += 1) {
    const p = chance(line);
    if (p < LOWEST || p > HIGHEST || tierOf(p) !== tier) continue;
    if (Math.abs(p - wanted) < distance) { distance = Math.abs(p - wanted); best = line; }
  }
  return best;
}

/** Hipótese de ganhar um set que explica a hipótese de ganhar o encontro. */
export function setChance(match: number, toWin: 2 | 3): number {
  const winMatch = (s: number) => (toWin === 2 ? s * s * (3 - 2 * s) : s ** 3 * (1 + 3 * (1 - s) + 6 * (1 - s) ** 2));
  let low = 0.01, high = 0.99;
  for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (winMatch(mid) < match) low = mid; else high = mid; }
  return (low + high) / 2;
}

export function buildSportTiers(input: SportBetInput): SportTiers {
  const { home, away, unit, pHome } = input;
  const out: SportTiers = { cautelosas: [], normais: [], arriscadas: [] };
  const add = (bet: Omit<SportTierBet, "fairOdds" | "bookOdds"> & { bookOdds?: number | null }) => {
    if (!(bet.probability >= LOWEST) || bet.probability > HIGHEST) return;
    out[tierOf(bet.probability)].push({ ...bet, fairOdds: 1 / bet.probability, bookOdds: bet.bookOdds ?? null });
  };
  const side = pHome >= 0.5 ? "home" : "away", team = side === "home" ? home : away, p = Math.max(pHome, 1 - pHome);
  add({ id: side === "home" ? "1" : "2", kind: "vencedor", market: `Vencedor · ${team}`, title: `${team} vence`, selection: team, probability: p, bookOdds: side === "home" ? input.bookHome : input.bookAway });

  const sd = input.marginSd;
  if (sd) {
    const mean = sd * normalQuantile(Math.min(0.97, p));
    for (const { id } of TIERS) {
      // `line` é o que a diferença tem de superar: -5,5 quer dizer que pode perder por 5.
      const line = lineFor(id, (l) => 1 - normalCdf((l - mean) / sd), mean, sd);
      if (line === null || Math.abs(line) < 1) continue;
      const title = handicapTitle(team, -line, unit);
      add({ id: `h-${id}`, kind: "handicap", market: `Handicap ${team}`, title, selection: title, probability: 1 - normalCdf((line - mean) / sd) });
    }
    if (input.total && input.teamSd) {
      const points = (input.total.mean + mean) / 2, spread = input.teamSd;
      for (const { id } of TIERS) {
        const line = lineFor(id, (l) => 1 - normalCdf((l - points) / spread), points, spread);
        if (line === null || line < 0) continue;
        add({ id: `e-${id}`, kind: "equipa", market: `Pontos ${team}`, title: `${team} marca ${Math.ceil(line)} ou mais ${unit}`, selection: `${team} marca ${Math.ceil(line)} ou mais ${unit}`, probability: 1 - normalCdf((line - points) / spread) });
      }
    }
  }
  if (input.total) {
    const { mean, sd: spread, over } = input.total;
    for (const { id } of TIERS) {
      const chance = (l: number) => { const below = normalCdf((l - mean) / spread); return over ? 1 - below : below; };
      const line = lineFor(id, chance, mean, spread);
      if (line === null || line < 0) continue;
      const market = `${over ? "Mais" : "Menos"} de ${comma(line)}`;
      add({ id: `t-${id}`, kind: "total", market, title: `${market} ${unit}`, selection: `${market} ${unit}`, probability: chance(line) });
    }
  }
  if (input.sets) {
    const s = setChance(p, input.sets), least = 1 - (1 - s) ** input.sets, straight = s ** input.sets, short = straight + (1 - s) ** input.sets;
    const limit = input.sets === 2 ? "2,5" : "3,5";
    add({ id: "s-um", kind: "sets", market: `Set ${team}`, title: `${team} ganha pelo menos um set`, selection: `${team} ganha pelo menos um set`, probability: least });
    add({ id: "s-limpo", kind: "sets", market: `Sets ${team}`, title: `${team} vence sem perder sets`, selection: `${team} vence sem perder sets`, probability: straight });
    add(short >= 0.5
      ? { id: "s-menos", kind: "sets", market: `Menos de ${limit} sets`, title: `Menos de ${limit} sets`, selection: `Menos de ${limit} sets`, probability: short }
      : { id: "s-mais", kind: "sets", market: `Mais de ${limit} sets`, title: `Mais de ${limit} sets`, selection: `Mais de ${limit} sets`, probability: 1 - short });
  }
  for (const { id, target } of TIERS) out[id].sort((a, b) => Math.abs(a.probability - 1 / target) - Math.abs(b.probability - 1 / target));
  return out;
}

/** Resultado de uma destas apostas. `null` quando não se consegue ler. */
export function betOutcome(bet: { market: string; selection: string }, game: { home: string; away: string; hs: number; as: number }): boolean | null {
  const { home, away, hs, as } = game, sideOf = (name: string) => (name === home ? 1 : name === away ? -1 : 0);
  const find = (pattern: RegExp) => pattern.exec(bet.market)?.[1] ?? "";
  const winner = sideOf(find(/^Vencedor · (.+)$/));
  if (winner) return hs === as ? null : (hs > as ? 1 : -1) === winner;
  const total = /^(Mais|Menos) de (\d+(?:,\d+)?)(?: sets)?$/.exec(bet.market);
  if (total) return hs + as > Number(total[2].replace(",", ".")) === (total[1] === "Mais");
  const one = sideOf(find(/^Set (.+)$/));
  if (one) return (one > 0 ? hs : as) >= 1;
  const clean = sideOf(find(/^Sets (.+)$/));
  if (clean) return clean > 0 ? hs > as && as === 0 : as > hs && hs === 0;
  const points = sideOf(find(/^Pontos (.+)$/));
  if (points) { const least = Number(/ marca (\d+) ou mais /.exec(bet.selection)?.[1] ?? NaN); return Number.isFinite(least) ? (points > 0 ? hs : as) >= least : null; }
  const handicap = sideOf(find(/^Handicap (.+)$/));
  if (!handicap) return null;
  const margin = (hs - as) * handicap, by = Number(/ por (\d+) ou mais /.exec(bet.selection)?.[1] ?? NaN);
  if (/ não perde$/.test(bet.selection)) return margin >= 0;
  if (!Number.isFinite(by)) return null;
  return / não perde por /.test(bet.selection) ? margin > -by : margin >= by;
}
