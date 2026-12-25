/** Aprendizagem diária do conselho (src/lib/conselho.ts): repete os jogos por ordem, aprende e põe à prova. */
import type { ClubElo } from "../src/lib/club-elo.ts";
import { COUNCIL_VERSION, CouncilState, groupOf, GROUPS, learnGroup, type CouncilFile, type CouncilGroup, type CouncilRow, type CouncilStates, gameLoss, type GroupLesson } from "../src/lib/conselho.ts";
import { blendMarket, MarketRatings, type MarketFile, type MarketGroup, type MarketTest, type PriceRow } from "../src/lib/market-strength.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "../src/lib/football.ts";
import { seasonXg } from "../src/lib/season-strength.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";

const DAY = 86_400_000, SEASON_BREAK = 45 * DAY, MIN_GAMES = 5, KEEP_DAYS = 400;
export const blank = (leagueId: string, g: Pick<HistoricalMatchResult, "home" | "away" | "kickoff">): MatchView => ({
  id: "x", league: leagueId, leagueId, home: g.home, away: g.away, kickoff: g.kickoff, phase: "pre", detail: "", homeScore: null, awayScore: null, formHome: "", formAway: "",
  model: { home: 0.4, draw: 0.3, away: 0.3, over25: 0.5, btts: 0.5 }, modelRaw: { home: 0.4, draw: 0.3, away: 0.3 }, markets: [], homeXg: 1.4, awayXg: 1.2, odds: null, book: null, modelSource: "recent-form", historicalMatches: 0,
});

const MARKET_MIN_TEST = 300, MARKET_FULL_TEST = 3000;
type Pair = { row: CouncilRow; mixed: CouncilRow | null };
/**
 * Mede as odds dos jogos anteriores com os jogos da app. Entram com a prova de 22 716 jogos feita fora daqui;
 * com poucos jogos próprios só saem se ficar provado que pioram, e com 3000 têm mesmo de melhorar.
 */
export function testMarket(pairs: readonly Pair[]): MarketTest {
  const diffs: number[] = [];
  let before = 0;
  for (const { row, mixed } of pairs) if (mixed) {
    const base = gameLoss(row.gap, row.total, row.h, row.a);
    before += base; diffs.push(gameLoss(mixed.gap, mixed.total, mixed.h, mixed.a) - base);
  }
  const n = diffs.length, mean = diffs.reduce((s, v) => s + v, 0) / Math.max(1, n);
  const margin = n > 1 ? 1.96 * Math.sqrt(diffs.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) / n) : 0, round = (v: number) => Number(v.toFixed(5));
  const worse = n >= MARKET_FULL_TEST ? mean >= 0 : n >= MARKET_MIN_TEST && mean - margin > 0;
  return { ativa: !worse, jogos: n, antes: round(before / Math.max(1, n)), depois: round(before / Math.max(1, n) + mean), de: round(mean - margin), a: round(mean + margin) };
}

export function learnCouncil(options: {
  /** Histórico de cada campeonato. Os `abertos` usam o modelo da época em vez do histórico de remates. */
  leagues: ReadonlyMap<string, HistoricalMatchResult[]>; open: ReadonlySet<string>;
  /** Elo de clubes tal como era antes de cada jogo. */
  eloBefore: (g: HistoricalMatchResult) => ClubElo | null;
  /** Elo de agora, para os jogos por disputar. */
  eloAfter?: (leagueId: string, home: string, away: string) => ClubElo | null;
  /** Odds conhecidas de cada campeonato, também de jogos por disputar. */
  prices?: (leagueId: string) => readonly PriceRow[];
  before: CouncilFile | null; now: string;
}): { file: CouncilFile; states: CouncilStates; market: Record<MarketGroup, MarketTest>; ratings: MarketFile["ligas"]; odds: number } {
  const nowMs = Date.parse(options.now), data: Record<CouncilGroup, Pair[]> = { campeonatos: [], novos: [], tacas: [] }, states: CouncilStates = {}, ligas: MarketFile["ligas"] = {};
  let odds = 0;
  for (const [leagueId, list] of options.leagues) {
    const games = list.filter((g) => Date.parse(g.kickoff) < nowMs).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)), open = options.open.has(leagueId), state = new CouncilState();
    const cup = groupOf(leagueId) === "tacas", ratings = new MarketRatings(), prices = new Map((cup ? [] : options.prices?.(leagueId) ?? []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]));
    let start = 0;
    /** Previsão do modelo para um jogo só com os `i` anteriores, sem conselho nem odds: é a que os dois têm de melhorar. */
    const forecast = (g: Pick<HistoricalMatchResult, "home" | "away" | "kickoff">, i: number, elo: ClubElo | null) => {
      const match = blank(leagueId, g);
      match.clubElo = elo;
      if (open) {
        const past = games.slice(start, i).filter((x) => x.kickoff.slice(0, 10) < g.kickoff.slice(0, 10)), of = (team: string) => past.filter((x) => x.home === team || x.away === team).length;
        if (past.length >= 8) match.season = { xg: seasonXg(past.map((x) => ({ home: x.home, away: x.away, hg: x.homeGoals, ag: x.awayGoals })), g.home, g.away), base: [past.length, of(g.home), of(g.away)] };
      }
      const m = applyHistoricalStrengthToMatch(match, open ? [] : games.slice(0, i));
      return m.modelSource === "historical-strength" ? { gap: m.homeXg - m.awayXg, total: m.homeXg + m.awayXg, xg: [m.homeXg, m.awayXg] as const } : null;
    };
    const learnPrice = (row: PriceRow | undefined, model: { gap: number; total: number } | null) => {
      if (row && row[3] !== null && model) ratings.add(row[1], row[2], { gap: row[3], total: row[4] }, model);
    };
    games.forEach((g, i) => {
      const at = Date.parse(g.kickoff);
      if (i && at - Date.parse(games[i - 1].kickoff) > SEASON_BREAK) start = i;
      if (Math.min(state.games(g.home), state.games(g.away)) >= MIN_GAMES && nowMs - at < KEEP_DAYS * DAY) {
        const elo = open ? null : options.eloBefore(g), model = forecast(g, i, elo);
        if (model) {
          const row: CouncilRow = { at, gap: model.gap, total: model.total, raw: state.read(g.home, g.away, at, elo?.gap ?? null), h: g.homeGoals, a: g.awayGoals };
          const view = ratings.read(g.home, g.away), xg = view && blendMarket(...model.xg, view);
          data[groupOf(leagueId)].push({ row, mixed: xg && { ...row, gap: xg[0] - xg[1], total: xg[0] + xg[1] } });
          learnPrice(prices.get(`${g.kickoff}|${g.home}|${g.away}`), model);
        }
      }
      state.add(g);
    });
    // As odds dos próximos jogos já dizem alguma coisa sobre os que vêm depois.
    for (const row of [...prices.values()].filter((r) => Date.parse(r[0]) >= nowMs).sort((x, y) => Date.parse(x[0]) - Date.parse(y[0]))) {
      const game = { kickoff: row[0], home: row[1], away: row[2] };
      learnPrice(row, forecast(game, games.length, open ? null : options.eloAfter?.(leagueId, game.home, game.away) ?? null));
    }
    if (ratings.games) { ligas[leagueId] = ratings.save(); odds += ratings.games; }
    const saved = state.save(nowMs);
    if (Object.keys(saved.equipas).length) states[leagueId] = saved;
  }
  const market: Record<MarketGroup, MarketTest> = { campeonatos: testMarket(data.campeonatos), novos: testMarket(data.novos) };
  // O conselho aprende em cima da previsão que está mesmo em uso.
  const grupos = Object.fromEntries(GROUPS.map(({ id }) => [id, learnGroup(data[id].map(({ row, mixed }) => (mixed && id !== "tacas" && market[id].ativa ? mixed : row)))])) as Record<CouncilGroup, GroupLesson>;
  const dia = options.now.slice(0, 10), known = options.before?.v === COUNCIL_VERSION && Array.isArray(options.before.diario) ? options.before.diario : [];
  const today = GROUPS.map(({ id }) => ({ dia, grupo: id, ativa: grupos[id].ativa, ganho: grupos[id].teste ? Number((grupos[id].teste!.antes - grupos[id].teste!.depois).toFixed(5)) : 0 }));
  return { file: { v: COUNCIL_VERSION, em: options.now, grupos, diario: [...known.filter((x) => x.dia !== dia), ...today].slice(-GROUPS.length * 180) }, states, market, ratings: ligas, odds };
}
