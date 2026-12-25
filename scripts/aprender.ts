/** Aprendizagem diária do conselho (src/lib/conselho.ts): repete os jogos por ordem, aprende e põe à prova. */
import type { ClubElo } from "../src/lib/club-elo.ts";
import { COUNCIL_VERSION, CouncilState, groupOf, GROUPS, learnGroup, type CouncilFile, type CouncilGroup, type CouncilRow, type CouncilStates, gameLoss, type GroupLesson } from "../src/lib/conselho.ts";
import { blendMarket, type MarketGroup, type MarketTest, type MarketView } from "../src/lib/market-strength.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "../src/lib/football.ts";
import { seasonXg } from "../src/lib/season-strength.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";

const DAY = 86_400_000, SEASON_BREAK = 45 * DAY, MIN_GAMES = 5, KEEP_DAYS = 400;
export const blank = (leagueId: string, g: Pick<HistoricalMatchResult, "home" | "away" | "kickoff">): MatchView => ({
  id: "x", league: leagueId, leagueId, home: g.home, away: g.away, kickoff: g.kickoff, phase: "pre", detail: "", homeScore: null, awayScore: null, formHome: "", formAway: "",
  model: { home: 0.4, draw: 0.3, away: 0.3, over25: 0.5, btts: 0.5 }, modelRaw: { home: 0.4, draw: 0.3, away: 0.3 }, markets: [], homeXg: 1.4, awayXg: 1.2, odds: null, book: null, modelSource: "recent-form", historicalMatches: 0,
});

const MARKET_MIN_TEST = 300;
type Pair = { row: CouncilRow; mixed: CouncilRow | null };
/**
 * Mede as notas pelas odds com os jogos da app. Entram com a prova de 22 716 jogos feita fora daqui;
 * com jogos próprios que cheguem, ficam só enquanto o erro médio for menor do que sem elas.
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
  return { ativa: n < MARKET_MIN_TEST || mean < 0, jogos: n, antes: round(before / Math.max(1, n)), depois: round(before / Math.max(1, n) + mean), de: round(mean - margin), a: round(mean + margin) };
}

export function learnCouncil(options: {
  /** Histórico de cada campeonato. Os `abertos` usam o modelo da época em vez do histórico de remates. */
  leagues: ReadonlyMap<string, HistoricalMatchResult[]>; open: ReadonlySet<string>;
  /** Elo de clubes tal como era antes de cada jogo. */
  eloBefore: (g: HistoricalMatchResult) => ClubElo | null;
  /** Notas pelas odds tal como eram antes de cada jogo. */
  marketBefore?: (g: HistoricalMatchResult) => MarketView | null;
  before: CouncilFile | null; now: string;
}): { file: CouncilFile; states: CouncilStates; market: Record<MarketGroup, MarketTest> } {
  const nowMs = Date.parse(options.now), data: Record<CouncilGroup, Pair[]> = { campeonatos: [], novos: [], tacas: [] }, states: CouncilStates = {};
  for (const [leagueId, list] of options.leagues) {
    const games = list.filter((g) => Date.parse(g.kickoff) < nowMs).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)), open = options.open.has(leagueId), state = new CouncilState();
    let start = 0;
    games.forEach((g, i) => {
      const at = Date.parse(g.kickoff);
      if (i && at - Date.parse(games[i - 1].kickoff) > SEASON_BREAK) start = i;
      if (Math.min(state.games(g.home), state.games(g.away)) >= MIN_GAMES && nowMs - at < KEEP_DAYS * DAY) {
        const match = blank(leagueId, g), elo = open ? null : options.eloBefore(g);
        match.clubElo = elo;
        if (open) {
          const past = games.slice(start, i).filter((x) => x.kickoff.slice(0, 10) < g.kickoff.slice(0, 10)), of = (team: string) => past.filter((x) => x.home === team || x.away === team).length;
          if (past.length >= 8) match.season = { xg: seasonXg(past.map((x) => ({ home: x.home, away: x.away, hg: x.homeGoals, ag: x.awayGoals })), g.home, g.away), base: [past.length, of(g.home), of(g.away)] };
        }
        // Só com o passado, e sem conselho: é a previsão que ele tem de melhorar.
        const m = applyHistoricalStrengthToMatch(match, open ? [] : games.slice(0, i));
        if (m.modelSource === "historical-strength") {
          const row: CouncilRow = { at, gap: m.homeXg - m.awayXg, total: m.homeXg + m.awayXg, raw: state.read(g.home, g.away, at, elo?.gap ?? null), h: g.homeGoals, a: g.awayGoals };
          const view = groupOf(leagueId) === "tacas" ? null : options.marketBefore?.(g) ?? null, xg = view && blendMarket(m.homeXg, m.awayXg, view);
          data[groupOf(leagueId)].push({ row, mixed: xg && { ...row, gap: xg[0] - xg[1], total: xg[0] + xg[1] } });
        }
      }
      state.add(g);
    });
    const saved = state.save(nowMs);
    if (Object.keys(saved.equipas).length) states[leagueId] = saved;
  }
  const market: Record<MarketGroup, MarketTest> = { campeonatos: testMarket(data.campeonatos), novos: testMarket(data.novos) };
  // O conselho aprende em cima da previsão que está mesmo em uso.
  const grupos = Object.fromEntries(GROUPS.map(({ id }) => [id, learnGroup(data[id].map(({ row, mixed }) => (mixed && id !== "tacas" && market[id].ativa ? mixed : row)))])) as Record<CouncilGroup, GroupLesson>;
  const dia = options.now.slice(0, 10), known = options.before?.v === COUNCIL_VERSION && Array.isArray(options.before.diario) ? options.before.diario : [];
  const today = GROUPS.map(({ id }) => ({ dia, grupo: id, ativa: grupos[id].ativa, ganho: grupos[id].teste ? Number((grupos[id].teste!.antes - grupos[id].teste!.depois).toFixed(5)) : 0 }));
  return { file: { v: COUNCIL_VERSION, em: options.now, grupos, diario: [...known.filter((x) => x.dia !== dia), ...today].slice(-GROUPS.length * 180) }, states, market };
}
