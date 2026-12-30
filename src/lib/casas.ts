/** Preços de várias casas para a mesma aposta. */
export type PriceTable = { em: string; casas: string[]; /** Por aposta, os pares [casa, odd]. */ precos: Record<string, Array<[number, number]>> };
export type PriceSport = "football" | "handball" | "volleyball" | "basketball" | "hockey" | "american-football" | "baseball" | "rugby";
export const PRICE_SPORTS: readonly PriceSport[] = ["football", "handball", "volleyball", "basketball", "hockey", "american-football", "baseball", "rugby"];
type Bet = { name?: string; values?: Array<{ value?: string | number; odd?: string | number }> };
export type RawBook = { name?: string | null; bets?: Bet[] };

/** Casas com licença em Portugal que aparecem na fonte. */
export const LICENSED: ReadonlySet<string> = new Set(["Betano", "Bwin", "Betclic"]);
/** As casas onde o dono joga. Mostra-se só a que paga mais; as que não têm licença em Portugal aparecem apenas na conta dele. */
const MINE: ReadonlyArray<[name: string, test: RegExp]> = [["Betano", /^betano\b/i], ["1xBet", /^1x\s*bet$/i], ["BetAndYou", /^bet\s*(?:and|&|n)?\s*you$/i]];
export const myBook = (casa: string): string | null => MINE.find(([, test]) => test.test(casa.trim()))?.[0] ?? null;
/** O preço mais alto entre as casas do dono. `todas`: conta também as que não têm licença em Portugal. */
export function bestOfMine(offers: readonly BookPrice[], todas: boolean): BookPrice | null {
  let best: BookPrice | null = null;
  for (const o of offers) { const casa = myBook(o.casa); if (casa && (todas || o.licenca) && (!best || o.odd > best.odd)) best = { ...o, casa }; }
  return best;
}
const line = (value: string) => /^(over|under)\s+(\d+(?:\.\d+)?)$/i.exec(value);
const side = (value: string) => ({ home: "1", draw: "X", away: "2" } as Record<string, string>)[value.toLowerCase()] ?? null;

function keyOf(sport: PriceSport, name: string, value: string): string | null {
  const n = name.toLowerCase().trim(), v = value.trim(), seen = line(v), handicap = /^(home|away)\s+([+-]?\d+(?:\.\d+)?)$/i.exec(v);
  const mixed = sport !== "football" && sport !== "handball" && sport !== "volleyball";
  if (mixed) {
    // Só os mercados que contam o prolongamento, porque é assim que as nossas apostas se fecham.
    if (n === "home/away") return side(v);
    if (seen && (/^over\/under$/.test(n) ? sport !== "hockey" : /^over\/under.*(incl|ot|overtime)/.test(n))) return `${seen[1].toLowerCase()}:${Number(seen[2])}`;
    return /^asian handicap$/.test(n) && sport !== "hockey" && handicap ? `h${side(handicap[1])}:${Number(handicap[2])}` : null;
  }
  if (sport === "football") {
    const who = (side_: string) => (/^home$/i.test(side_) ? "1" : /^away$/i.test(side_) ? "2" : null), pair = /^(home|away)\s*\/\s*(.+)$/i.exec(v);
    if (/^results?\s*\/\s*both teams (to )?score$/.test(n)) return pair && /^yes$/i.test(pair[2]) ? `r${who(pair[1])}&btts` : null;
    if (/^results?\s*\/\s*total goals$/.test(n)) { const goals = pair && line(pair[2]); return goals ? `r${who(pair![1])}&${goals[1].toLowerCase()}:${Number(goals[2])}` : null; }
    if (/^total goals\s*\/\s*both teams to score$/.test(n)) { const both = /^(o|over|u|under)\s*\/\s*yes\s+(\d+(?:\.\d+)?)$/i.exec(v); return both ? `btts&${/^o/i.test(both[1]) ? "over" : "under"}:${Number(both[2])}` : null; }
    const nil = /^win to nil(?:\s*-\s*(home|away))?$/.exec(n);
    if (nil) return nil[1] ? (/^yes$/i.test(v) ? `nil${who(nil[1])}` : null) : who(v) ? `nil${who(v)}` : null;
  }
  if (/^(match winner|3way result|home\/away)$/.test(n)) return sport === "football" && n === "home/away" ? (side(v) ? `dnb${side(v)}` : null) : side(v);
  if (n === "double chance") return ({ "home/draw": "1X", "home/away": "12", "draw/away": "X2" } as Record<string, string>)[v.toLowerCase()] ?? null;
  if (n === "both teams score") return /^yes$/i.test(v) ? "btts:sim" : /^no$/i.test(v) ? "btts:nao" : null;
  if (n === "total - home" || n === "total - away") return seen ? `t${n.endsWith("home") ? 1 : 2}-${seen[1].toLowerCase()}:${Number(seen[2])}` : null;
  // No voleibol "Over/Under" são sets; os pontos vêm noutro nome.
  if (n === "goals over/under" || n === "over/under by games in match" || (n === "over/under" && sport === "handball")) return seen ? `${seen[1].toLowerCase()}:${Number(seen[2])}` : null;
  if (n === "over/under" && sport === "volleyball") return seen ? `sets-${seen[1].toLowerCase()}:${Number(seen[2])}` : null;
  if (n === "asian handicap" && sport !== "volleyball" || n === "asian handicap (games)") return handicap ? `h${side(handicap[1])}:${Number(handicap[2])}` : null;
  return null;
}
/**
 * Há fontes que escrevem o handicap de fora com o sinal da equipa da casa ("Away -5.5" para quem recebe 5,5).
 * Os dois lados da mesma linha somam pouco mais de 100%: é isso que diz qual das escritas está a ser usada.
 */
function awayAsHome(sport: PriceSport, books: RawBook[]): boolean | null {
  let own = 0, mirrored = 0;
  for (const book of books) {
    const lines = new Map<string, number>();
    for (const bet of book.bets ?? []) for (const { value, odd } of bet.values ?? []) { const key = keyOf(sport, bet.name ?? "", String(value ?? "")); if (key && /^h[12]:/.test(key) && Number(odd) > 1) lines.set(key, Number(odd)); }
    for (const [key, odd] of lines) {
      const at = /^h1:(.+)$/.exec(key)?.[1], fair = (other: number | undefined) => other !== undefined && Math.abs(1 / odd + 1 / other - 1.06) <= 0.08;
      if (at === undefined || Number(at) === 0) continue;
      if (fair(lines.get(`h2:${-Number(at)}`))) own += 1;
      if (fair(lines.get(`h2:${Number(at)}`))) mirrored += 1;
    }
  }
  return own === mirrored ? null : mirrored > own;
}
export function readPrices(sport: PriceSport, books: RawBook[], em: string): PriceTable {
  const casas: string[] = [], precos: PriceTable["precos"] = {}, mirrored = awayAsHome(sport, books);
  for (const book of books) {
    if (!book.name) continue;
    const at = casas.push(book.name) - 1, seen = new Set<string>();
    for (const bet of book.bets ?? []) for (const { value, odd } of bet.values ?? []) {
      const raw = keyOf(sport, bet.name ?? "", String(value ?? "")), price = Number(odd), away = raw && /^h2:(.+)$/.exec(raw)?.[1];
      // Sem se saber a escrita, o handicap de fora fica de fora: um preço trocado engana mais do que a falta dele.
      const key = away && Number(away) !== 0 ? (mirrored === null ? null : mirrored ? `h2:${-Number(away)}` : raw) : raw;
      if (!key || seen.has(key) || !(price > 1.01 && price < 500)) continue;
      seen.add(key); (precos[key] ??= []).push([at, price]);
    }
  }
  return { em, casas, precos };
}

/** Tira a margem pela potência: dividir por igual dava hipóteses a mais a quem quase não as tem. */
function withoutMargin(raw: number[]): number[] {
  let low = 0.5, high = 3;
  for (let i = 0; i < 40; i++) { const k = (low + high) / 2; if (raw.reduce((s, v) => s + v ** k, 0) > 1) low = k; else high = k; }
  const all = raw.map((v) => v ** low), sum = all.reduce((s, v) => s + v, 0);
  return all.map((v) => v / sum);
}
/** Hipótese justa de um conjunto de resultados que se excluem, sem a margem das casas. `null` com menos de uma casa completa. */
export function fairOf(table: PriceTable, keys: string[]): number[] | null {
  const byBook = new Map<number, number[]>();
  keys.forEach((key, i) => { for (const [book, odd] of table.precos[key] ?? []) { const row = byBook.get(book) ?? []; row[i] = 1 / odd; byBook.set(book, row); } });
  const full = [...byBook.values()].filter((r) => keys.every((_, i) => r[i] > 0)).map(withoutMargin);
  return full.length ? keys.map((_, i) => full.reduce((s, r) => s + r[i], 0) / full.length) : null;
}
/** A hipótese que as casas dão a uma aposta, já sem a margem delas. `null` quando falta o outro lado do mercado. */
export function fairChance(table: PriceTable, key: string, draws = true): number | null {
  // Nas combinadas falta o outro lado da conta.
  if (key.includes("&") || key.startsWith("nil")) return null;
  const three = () => fairOf(table, ["1", "X", "2"]), sum = (...at: number[]) => { const fair = three(); return fair ? at.reduce((s, i) => s + fair[i], 0) : null; };
  if (key === "1" || key === "2") { const at = key === "1" ? 0 : 2; return draws ? sum(at) : fairOf(table, ["1", "2"])?.[at / 2] ?? null; }
  if (key === "X") return sum(1);
  if (key === "1X") return sum(0, 1);
  if (key === "X2") return sum(1, 2);
  if (key === "12") return sum(0, 2);
  const line = /^h([12]):(.+)$/.exec(key), other = line ? `h${line[1] === "1" ? 2 : 1}:${-Number(line[2])}`
    : key.startsWith("btts:") ? (key === "btts:sim" ? "btts:nao" : "btts:sim")
      : /over:/.test(key) ? key.replace("over:", "under:") : /under:/.test(key) ? key.replace("under:", "over:") : null;
  return other ? fairOf(table, [key, other])?.[0] ?? null : null;
}
export const averageOdds = (table: PriceTable, key: string): number | null => { const list = table.precos[key]; return list?.length ? Number((list.reduce((s, [, o]) => s + o, 0) / list.length).toFixed(2)) : null; };
/** A linha em que os dois lados estão mais perto de meio por meio. */
export function mainLine(table: PriceTable): number | null {
  let best: number | null = null, gap = Infinity;
  for (const key of Object.keys(table.precos)) {
    const value = Number(/^over:(\d+\.5)$/.exec(key)?.[1] ?? NaN), fair = Number.isFinite(value) ? fairOf(table, [key, `under:${value}`]) : null;
    if (fair && Math.abs(fair[0] - 0.5) < gap) { gap = Math.abs(fair[0] - 0.5); best = value; }
  }
  return best;
}

const number = (text: string) => Number(text.replace(",", "."));
/** Que preço procurar para uma aposta da app. `null` quando as casas não têm esse mercado na fonte. */
export function priceKey(bet: { market: string; title: string; selection?: string }, home: string, away: string): string | null {
  const code = bet.market.split(" · ")[0].trim(), lone = /^(1|X|2|1X|X2|12)$/.exec(code);
  if (lone) return lone[1];
  if (/^BTTS.*sim$/i.test(bet.market)) return "btts:sim";
  if (/^BTTS.*n[ãa]o$/i.test(bet.market)) return "btts:nao";
  const goals = /^(over|under) (\d+(?:[.,]\d+)?)$/i.exec(bet.market) ?? null;
  if (goals) return `${goals[1].toLowerCase()}:${number(goals[2])}`;
  const mixed = /^(Casa|Fora|BTTS) & Over (\d+(?:[.,]\d+)?)$/i.exec(bet.market);
  if (mixed) return `${/^btts$/i.test(mixed[1]) ? "btts" : /^casa$/i.test(mixed[1]) ? "r1" : "r2"}&over:${number(mixed[2])}`;
  const nil = /^(Casa|Fora) vence sem sofrer$/.exec(bet.market), margin = /^AH (Casa|Fora) ([+-]\d+(?:[.,]\d+)?)$/.exec(bet.market);
  if (nil) return `nil${nil[1] === "Casa" ? 1 : 2}`;
  if (margin) return `h${margin[1] === "Casa" ? 1 : 2}:${number(margin[2])}`;
  const own = /^(Casa|Fora) (over|under) (\d+(?:[.,]\d+)?)$/i.exec(bet.market);
  if (own) return `t${own[1] === "Casa" ? 1 : 2}-${own[2].toLowerCase()}:${number(own[3])}`;
  const total = /^(?:Parciais · )?(Mais|Menos) de (\d+(?:,\d+)?)( sets)?$/.exec(bet.market);
  if (total) return `${total[3] ? "sets-" : ""}${total[1] === "Mais" ? "over" : "under"}:${number(total[2])}`;
  const winner = /^Vencedor · (.+)$/.exec(bet.market);
  if (winner) return winner[1] === home ? "1" : winner[1] === away ? "2" : null;
  const team = /^(?:Parciais · )?Handicap (.+)$/.exec(bet.market)?.[1], which = team === home ? "1" : team === away ? "2" : null;
  if (which) {
    const by = /vence por (\d+) ou mais/.exec(bet.title), safe = /não perde por (\d+) ou mais/.exec(bet.title);
    return by ? `h${which}:${-(Number(by[1]) - 0.5)}` : safe ? `h${which}:${Number(safe[1]) - 0.5}` : null;
  }
  return null;
}
export type BookPrice = { casa: string; odd: number; licenca: boolean };
/** Do melhor preço para o pior. */
export const pricesFor = (table: PriceTable, key: string): BookPrice[] =>
  (table.precos[key] ?? []).map(([at, odd]) => ({ casa: table.casas[at], odd, licenca: LICENSED.has(table.casas[at]) })).sort((a, b) => b.odd - a.odd || Number(b.licenca) - Number(a.licenca));

type LiveBet = { name?: string; values?: Array<{ value?: string | number; odd?: string | number; handicap?: string | number | null; suspended?: boolean }> };
export type LivePrices = { golos: [number, number] | null; precos: Record<string, number> };
/** Preços com o jogo a decorrer. Aqui a linha vem à parte ("handicap") e um mercado suspenso não conta. */
export function readLivePrices(row: { teams?: { home?: { goals?: number | null }; away?: { goals?: number | null } }; status?: { stopped?: boolean; blocked?: boolean; finished?: boolean }; odds?: LiveBet[] }): LivePrices {
  const h = row.teams?.home?.goals, a = row.teams?.away?.goals, precos: Record<string, number> = {};
  const golos: LivePrices["golos"] = Number.isInteger(h) && Number.isInteger(a) ? [h!, a!] : null;
  if (row.status?.stopped || row.status?.blocked || row.status?.finished) return { golos, precos };
  for (const bet of row.odds ?? []) {
    const name = (bet.name ?? "").toLowerCase().trim(), total = /^(match goals|over\/under line|goals over\/under|over\/under)$/.test(name), own = /^(home|away) team (?:total )?goals$/.exec(name)?.[1];
    const fulltime = /^(fulltime result|match winner|1x2)$/.test(name), both = name === "both teams to score", double = name === "double chance";
    if (!total && !own && !fulltime && !both && !double) continue;
    for (const { value, odd, handicap, suspended } of bet.values ?? []) {
      const price = Number(odd), v = String(value ?? "").toLowerCase().trim(), seen = /^(over|under)(?:\s+(\d+(?:\.\d+)?))?$/.exec(v), at = Number(seen?.[2] ?? handicap ?? NaN);
      if (suspended || !(price > 1.01 && price < 100)) continue;
      const key = (total || own) && seen && Number.isFinite(at) ? `${own ? `t${own === "home" ? 1 : 2}-` : ""}${seen[1]}:${at}`
        : fulltime ? side(v) : both ? (v === "yes" ? "btts:sim" : v === "no" ? "btts:nao" : null)
          : double ? ({ "home or draw": "1X", "home/draw": "1X", "draw or away": "X2", "away or draw": "X2", "draw/away": "X2", "home or away": "12", "home/away": "12" } as Record<string, string>)[v] ?? null : null;
      if (key && !precos[key]) precos[key] = price;
    }
  }
  return { golos, precos };
}
