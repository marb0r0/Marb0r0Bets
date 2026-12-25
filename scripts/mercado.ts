/**
 * Odds dos jogos já disputados, convertidas em golos, para as notas das equipas (src/lib/market-strength.ts).
 *
 * A ESPN guarda as odds de cada jogo durante mais de um ano. Cada recolha lê primeiro os jogos recentes e usa o que
 * sobra do limite para recuar mês a mês. Só se guarda a diferença e o total de golos que a odd implica.
 */
import { anchorMatchToMarket, impliedTotalGoals, type MarketOdds, type MarketTotal, type MatchView } from "../src/lib/football.ts";
import { MarketRatings, type MarketView, type PriceRow } from "../src/lib/market-strength.ts";
import { parseMonth, type MonthGame } from "../src/lib/espn-month.ts";
import type { OpenGame } from "../src/lib/open-leagues.ts";
import { performanceGoals } from "../src/lib/shot-strength.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";
import { blank } from "./aprender.ts";

const DAY = 86_400_000, KEEP_DAYS = 420, MONTHS_BACK = 12, WORKERS = 5;
/** Com tantos jogos seguidos sem odds, o campeonato não as tem: volta a tentar passadas duas semanas. */
const GIVE_UP = 12, RETRY = 14 * DAY;
/** DraftKings e, nos jogos mais antigos, ESPN BET. A Bet365 da ESPN só mostra preços do fim do jogo. */
const BOOKS = ["100", "58"];
/** Um preço de fecho tão longe do de abertura foi gravado com o jogo a decorrer. */
const LIVE_JUMP = 0.9;

export type PriceState = { meses: Record<string, string>; semOdds: Record<string, string> };

/** Diferença e total de golos que explicam as odds. */
export function impliedGoals(odds: MarketOdds, total: MarketTotal | null): { gap: number; total: number | null } | null {
  if (!odds) return null;
  const match = anchorMatchToMarket({ ...blank("x", { home: "a", away: "b", kickoff: "" }), odds, marketTotal: total });
  if (!match.consensus) return null;
  const goals = impliedTotalGoals(total);
  return { gap: Number((match.homeXg - match.awayXg).toFixed(3)), total: goals === null ? null : Number(goals.toFixed(3)) };
}

type Price = { decimal?: number };
type Moment = { moneyLine?: Price };
type Totals = { over?: Price; under?: Price; draw?: Price; total?: { american?: string } };
export type EspnOdds = { homeTeamOdds?: Partial<Record<"open" | "close" | "current", Moment>>; awayTeamOdds?: Partial<Record<"open" | "close" | "current", Moment>>; open?: Totals; close?: Totals; current?: Totals };
/** Lê o fecho; usa a abertura quando o fecho falta, não faz sentido ou já é de jogo a decorrer. */
export function readEspnOdds(item: EspnOdds): { gap: number; total: number | null } | null {
  const at = (when: "open" | "close" | "current") => {
    const [home, draw, away] = [item.homeTeamOdds?.[when]?.moneyLine?.decimal, item[when]?.draw?.decimal, item.awayTeamOdds?.[when]?.moneyLine?.decimal].map(Number);
    // A linha vem arredondada às décimas: 2.3 é 2,25 e 2.8 é 2,75.
    const line = Math.round(Number(item[when]?.total?.american) * 4) / 4, over = Number(item[when]?.over?.decimal), under = Number(item[when]?.under?.decimal);
    if (![home, draw, away].every((p) => p > 1)) return null;
    return impliedGoals({ home, draw, away }, line > 0 && over > 1 && under > 1 ? { line, over, under } : null);
  };
  const open = at("open"), close = at("close") ?? at("current");
  if (!close || !open) return close ?? open;
  if (Math.abs(close.gap - open.gap) > LIVE_JUMP || (close.total !== null && open.total !== null && Math.abs(close.total - open.total) > LIVE_JUMP)) return open;
  return { gap: close.gap, total: close.total ?? open.total };
}

const keyOf = (g: { kickoff: string; home: string; away: string }) => `${g.kickoff}|${g.home}|${g.away}`;
type Store = Map<string, Map<string, PriceRow>>;

export async function collectPrices(options: {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void;
  leagues: readonly string[]; recent: readonly MonthGame[]; state: PriceState; now: number; budget: number; log: (line: string) => void; fetcher?: typeof fetch;
}): Promise<Store> {
  const { read, write, leagues, state, now, log } = options, fetcher = options.fetcher ?? fetch;
  const store: Store = new Map(leagues.map((id) => [id, new Map(read<PriceRow[]>(`mercado/${id}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]))]));
  let left = options.budget, asked = 0, found = 0, failures = 0;
  const touched = new Set<string>(), misses = new Map<string, number>();
  const silent = (league: string) => now - Date.parse(state.semOdds[league] ?? "") < RETRY;
  const get = async (url: string): Promise<unknown | null> => {
    left -= 1; asked += 1;
    const response = await fetcher(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (response.status === 404 || response.status === 400) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  const pending = (g: MonthGame) => store.has(g.leagueId) && !silent(g.leagueId) && store.get(g.leagueId)!.get(keyOf(g))?.[5] !== 1 && now - Date.parse(g.kickoff) < KEEP_DAYS * DAY;
  /** Devolve se todos os jogos ficaram tratados. */
  const run = async (games: MonthGame[]): Promise<boolean> => {
    const queue = games.filter(pending).sort((a, b) => b.kickoff.localeCompare(a.kickoff));
    let complete = true;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      for (let game = queue.shift(); game; game = queue.shift()) {
        if (left <= 0 || failures > 15) { complete = false; return; }
        if (silent(game.leagueId)) continue;
        try {
          let goals: ReturnType<typeof readEspnOdds> = null;
          for (const book of BOOKS) {
            const item = await get(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${game.leagueId}/events/${game.id}/competitions/${game.id}/odds/${book}`);
            goals = item ? readEspnOdds(item as EspnOdds) : null;
            if (goals) break;
          }
          const rows = store.get(game.leagueId)!, old = rows.get(keyOf(game));
          // Uma odd guardada antes do jogo vale mais do que nenhuma.
          rows.set(keyOf(game), [game.kickoff, game.home, game.away, goals?.gap ?? old?.[3] ?? null, goals?.total ?? old?.[4] ?? null, 1]);
          touched.add(game.leagueId);
          if (goals) { found += 1; misses.set(game.leagueId, -Infinity); }
          else {
            const n = (misses.get(game.leagueId) ?? 0) + 1;
            misses.set(game.leagueId, n);
            if (n >= GIVE_UP && ![...rows.values()].some((r) => r[3] !== null)) state.semOdds[game.leagueId] = new Date(now).toISOString();
          }
        } catch { failures += 1; complete = false; }
      }
    }));
    return complete;
  };
  await run([...options.recent]);
  const today = new Date(now);
  for (let back = 2; back <= MONTHS_BACK && left > 0 && failures <= 15; back++) {
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
    for (const league of leagues) {
      const key = `${league}:${month}`;
      if (state.meses[key] || silent(league) || left <= 0 || failures > 15) continue;
      try {
        const page = await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${month.replace("-", "")}&limit=400`);
        if (await run(page ? parseMonth(page, league).jogos : [])) state.meses[key] = new Date(now).toISOString();
      } catch { failures += 1; }
    }
  }
  for (const league of touched) savePrices(write, league, store.get(league)!, now);
  log(`odds passadas: ${asked} pedidos, ${found} jogos com odds, ${failures} falhas; ${[...store.values()].reduce((n, rows) => n + [...rows.values()].filter((r) => r[3] !== null).length, 0)} guardados`);
  return store;
}
const savePrices = (write: (name: string, value: unknown) => void, league: string, rows: Map<string, PriceRow>, now: number) =>
  write(`mercado/${league}.json`, [...rows.values()].filter((r) => now - Date.parse(r[0]) < KEEP_DAYS * DAY).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])));

/** Guarda as odds vistas antes do jogo. Nos campeonatos novos é a única altura em que elas existem. */
export function notePrices(options: { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; games: readonly MatchView[]; open: readonly OpenGame[]; now: number }): number {
  const { read, write, now } = options, byLeague = new Map<string, PriceRow[]>();
  const put = (league: string, kickoff: string, home: string, away: string, odds: MarketOdds, total: MarketTotal | null) => {
    const goals = impliedGoals(odds, total);
    if (goals && Number.isFinite(Date.parse(kickoff))) byLeague.set(league, [...(byLeague.get(league) ?? []), [kickoff, home, away, goals.gap, goals.total, 0]]);
  };
  for (const m of options.games) if (m.phase === "pre" && m.odds) put(m.leagueId, m.kickoff, m.home, m.away, m.odds, m.marketTotal ?? null);
  for (const g of options.open) if (g.odds && !g.resultado) put(g.liga, g.inicio, g.casa, g.fora, { home: g.odds[0], draw: g.odds[1], away: g.odds[2] }, g.golos ? { line: 2.5, over: g.golos[0], under: g.golos[1] } : null);
  let noted = 0;
  for (const [league, fresh] of byLeague) {
    const rows = new Map(read<PriceRow[]>(`mercado/${league}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]));
    let changed = false;
    for (const row of fresh) {
      const key = `${row[0]}|${row[1]}|${row[2]}`, old = rows.get(key);
      if (old?.[5] === 1 || (old && old[3] === row[3] && old[4] === row[4])) continue;
      rows.set(key, row); changed = true; noted += 1;
    }
    if (changed) savePrices(write, league, rows, now);
  }
  return noted;
}

/** Percorre os jogos com odds por ordem. `before` diz o que as notas sabiam antes de cada jogo do histórico. */
export function walkPrices(rows: readonly PriceRow[], history: readonly HistoricalMatchResult[]): { ratings: MarketRatings; before: Map<string, MarketView>; games: number } {
  const ratings = new MarketRatings(), before = new Map<string, MarketView>(), prices = new Map(rows.map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]));
  const played = new Map(history.map((g) => [keyOf(g), g]));
  const all = new Map([...rows.map((r) => ({ kickoff: r[0], home: r[1], away: r[2] })), ...history].map((g) => [keyOf(g), Date.parse(g.kickoff)]));
  // Jogos à mesma hora não sabem uns dos outros.
  const order = [...all].filter(([, at]) => Number.isFinite(at)).sort((a, b) => a[1] - b[1]);
  let games = 0;
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && order[j][1] === order[i][1]) j += 1;
    const slot = order.slice(i, j).map(([key]) => key);
    for (const key of slot) { const g = played.get(key), view = g && ratings.read(g.home, g.away); if (view) before.set(key, view); }
    for (const key of slot) {
      const row = prices.get(key), g = played.get(key);
      if (!row || row[3] === null) continue;
      const home = g && performanceGoals(g.homeGoals, g.homeShotsOnTarget, g.homeTotalShots), away = g && performanceGoals(g.awayGoals, g.awayShotsOnTarget, g.awayTotalShots);
      ratings.add(row[1], row[2], row[3], row[4], home !== undefined && away !== undefined ? { gap: home - away, total: home + away } : null);
      games += 1;
    }
    i = j;
  }
  return { ratings, before, games };
}
