/** Junta ao quadro da ESPN os campeonatos que ela não publica. */
import { crestPath } from "../src/lib/emblemas.ts";
import { applyHistoricalStrengthToMatch, boardFromEvents, fetchFootballBoardByDateDirect, type Board, type EspnEvent, type TeamIdentity } from "../src/lib/football.ts";
import type { OpenGame } from "../src/lib/open-leagues.ts";
import { loadOpenGames, primeClubElo } from "./dados.ts";

const american = (odds: number) => (odds >= 2 ? `+${Math.round((odds - 1) * 100)}` : `-${Math.round(100 / (odds - 1))}`);
const lisbonDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" }).replace(/-/g, "");

export function openEvent(game: OpenGame, now: number): { league: string; event: EspnEvent } {
  const started = Date.parse(game.inicio) <= now, [home, away] = game.resultado ?? [];
  const status = !started ? { state: "pre", detail: "" } : game.resultado ? { state: "post", completed: true, detail: "FT" } : { state: "post", detail: "Resultado por publicar" };
  const line = (value: number) => ({ close: { odds: american(value) } });
  return { league: game.liga, event: {
    id: game.id, date: game.inicio, status: { type: { ...status, shortDetail: status.detail } },
    competitions: [{
      competitors: [
        { homeAway: "home", form: game.formaCasa, score: home === undefined ? undefined : String(home), team: { displayName: game.casa } },
        { homeAway: "away", form: game.formaFora, score: away === undefined ? undefined : String(away), team: { displayName: game.fora } },
      ],
      ...(game.odds && !started ? { odds: [{ provider: { name: `Mediana de ${game.casas} casas` }, moneyline: { home: line(game.odds[0]), draw: line(game.odds[1]), away: line(game.odds[2]) },
        ...(game.golos ? { overUnder: 2.5, total: { over: line(game.golos[0]), under: line(game.golos[1]) } } : {}) }] } : {}),
    }],
  } };
}

export function addOpenGames(board: Board, games: OpenGame[], date: string, now = Date.now()): Board {
  // Sem ESPN o servidor tem outra reserva: estes jogos sozinhos escondiam a falha.
  if (board.feedStatus === "unavailable") return board;
  const today = games.filter((g) => lisbonDay(g.inicio) === date), byId = new Map(today.map((g) => [g.id, g]));
  const extra = boardFromEvents(today.map((g) => openEvent(g, now)), "").matches.map((m) => {
    const { xg, base } = byId.get(m.id) ?? {};
    return xg && base ? applyHistoricalStrengthToMatch({ ...m, season: { xg, base } }, []) : m;
  });
  if (!extra.length) return board;
  const rank = { in: 0, pre: 1, post: 2 };
  return {
    ...board, feedStatus: board.feedStatus === "empty" ? "available" : board.feedStatus,
    matches: [...board.matches, ...extra].sort((a, b) => rank[a.phase] - rank[b.phase] || a.kickoff.localeCompare(b.kickoff)),
  };
}

/** Dá emblema a quem vem sem ele. Sem número da ESPN o id fica vazio. */
export function addCrests(board: Board): Board {
  const crest = (league: string, name: string, team: TeamIdentity | null | undefined) => {
    const logo = team?.logo ? null : crestPath(league, name);
    return logo ? { id: team?.id ?? "", logo } : team;
  };
  return { ...board, matches: board.matches.map((m) => ({ ...m, homeTeam: crest(m.leagueId, m.home, m.homeTeam), awayTeam: crest(m.leagueId, m.away, m.awayTeam) })) };
}

export async function loadServerBoard(date: string): Promise<Board> {
  await primeClubElo();
  const [board, open] = await Promise.all([fetchFootballBoardByDateDirect(date, []), loadOpenGames().catch(() => null)]);
  return addCrests(addOpenGames(board, Array.isArray(open?.jogos) ? open.jogos : [], date));
}
