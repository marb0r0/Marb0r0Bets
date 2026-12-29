/** Junta ao quadro da ESPN os campeonatos que ela não publica. */
import { applyLive, needsLiveCover, WAITING, type FinalsFile, type LiveState } from "../src/lib/ao-vivo.ts";
import { crestPath } from "../src/lib/emblemas.ts";
import { applyHistoricalStrengthToMatch, boardFromEvents, fetchFootballBoardByDateDirect, fetchStillLive, footballDateKey, type Board, type EspnEvent, type TeamIdentity } from "../src/lib/football.ts";
import { lisbonDay as dayInLisbon } from "../src/lib/hora.ts";
import type { OpenGame } from "../src/lib/open-leagues.ts";
import { liveStates, waitingState } from "./ao-vivo.ts";
import { withAbsentees } from "./baixas-jogo.ts";
import { loadAbsenceWeight, loadFinals, loadOpenGames, loadProfiles, primeClubElo } from "./dados.ts";
import { apiFootballKey } from "./env.ts";

const american = (odds: number) => (odds >= 2 ? `+${Math.round((odds - 1) * 100)}` : `-${Math.round(100 / (odds - 1))}`);
const lisbonDay = (iso: string) => dayInLisbon(iso).replace(/-/g, "");

type States = ReadonlyMap<string, LiveState>;
export function openEvent(game: OpenGame, now: number, live?: LiveState): { league: string; event: EspnEvent } {
  // O resultado oficial manda; até lá vale o que a fonte ao vivo disser.
  const passed = Date.parse(live?.inicio ?? game.inicio) <= now;
  const state = live && !(live.fase === "pre" && passed) ? live : passed ? waitingState(live?.inicio ?? game.inicio, now) : { fase: "pre" as const, detalhe: "", golos: null };
  const [home, away] = game.resultado ?? state.golos ?? [];
  const status = game.resultado ? { state: "post", completed: true, detail: "FT" }
    : { state: state.fase, ...(state.detalhe === "FT" ? { completed: true } : {}), ...(state.detalhe === "Adiado" ? { name: "STATUS_POSTPONED" } : state.detalhe === "Cancelado" ? { name: "STATUS_CANCELED" } : state.detalhe === "Interrompido" ? { name: "STATUS_ABANDONED" } : {}), detail: state.detalhe };
  const playing = status.state === "in", started = status.state === "post";
  // Durante o jogo ficam só os preços de partida, que servem de base à previsão ao vivo.
  const line = (value: number) => ({ [playing ? "open" : "close"]: { odds: american(value) } });
  return { league: game.liga, event: {
    id: game.id, date: live?.inicio ?? game.inicio, status: { type: { ...status, shortDetail: status.detail } },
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

export function addOpenGames(board: Board, games: OpenGame[], date: string, now = Date.now(), live?: States): Board {
  // Sem ESPN o servidor tem outra reserva: estes jogos sozinhos escondiam a falha.
  if (board.feedStatus === "unavailable") return board;
  const today = games.filter((g) => lisbonDay(g.inicio) === date), byId = new Map(today.map((g) => [g.id, g]));
  const extra = boardFromEvents(today.map((g) => openEvent(g, now, live?.get(g.id))), "").matches.map((raw) => {
    const { xg, base } = byId.get(raw.id) ?? {}, fonte = live?.get(raw.id)?.fonte;
    const m = fonte ? { ...raw, aoVivo: fonte } : raw;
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

/** Os emblemas que ainda faltam vêm da lista de jogos do dia, quando já foi lida. */
async function fillCrests(board: Board, date: string): Promise<Board> {
  const done = addCrests(board);
  if (done.matches.every((m) => m.homeTeam?.logo && m.awayTeam?.logo)) return done;
  try {
    const { dayCrests } = await import("./handlers/casas.ts"), find = await dayCrests(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`);
    return { ...done, matches: done.matches.map((m) => {
      if (m.homeTeam?.logo && m.awayTeam?.logo) return m;
      const [home, away] = find(m.home, m.away, Date.parse(m.kickoff)), fill = (team: TeamIdentity | null | undefined, logo: string | null) => (team?.logo || !logo ? team : { id: team?.id ?? "", logo });
      return { ...m, homeTeam: fill(m.homeTeam, home), awayTeam: fill(m.awayTeam, away) };
    }) };
  } catch { return done; }
}

/** Junta os resultados que a recolha já fechou e a fonte principal ainda não publicou. */
export const withFinals = (games: OpenGame[], finals: FinalsFile | null): OpenGame[] =>
  games.map((g) => {
    const saved = g.resultado || !finals?.jogos || !Object.hasOwn(finals.jogos, g.id) ? null : finals.jogos[g.id];
    return saved ? { ...g, resultado: saved.golos } : g;
  });

const wanted = (g: OpenGame) => ({ id: g.id, liga: g.liga, inicio: g.inicio, casa: g.casa, fora: g.fora });
/** Jogos abertos do dia com o estado atual. Sem a fonte ao vivo ficam como estavam. */
export async function openDay(date: string, now = Date.now()): Promise<{ games: OpenGame[]; live: Map<string, LiveState> }> {
  const [open, finals] = await Promise.all([loadOpenGames().catch(() => null), loadFinals().catch(() => null)]);
  const games = withFinals((Array.isArray(open?.jogos) ? open.jogos : []).filter((g) => lisbonDay(g.inicio) === date), finals);
  const live = await liveStates(games.filter((g) => !g.resultado).map(wanted), { now, leagues: finals?.ligas }).catch(() => new Map<string, LiveState>());
  // O detalhe do jogo continua disponível depois de o resultado ficar fechado.
  for (const g of games) {
    const saved = g.resultado && finals?.jogos && Object.hasOwn(finals.jogos, g.id) ? finals.jogos[g.id] : null;
    if (saved?.fonte) live.set(g.id, { fonte: saved.fonte, fase: "post", detalhe: "FT", golos: saved.golos, inicio: g.inicio });
  }
  return { games, live };
}

/** Quando a ESPN falha num campeonato ou deixa um jogo parado, a outra fonte dá o resultado. */
export async function coverGaps<T extends Board>(board: T, now = Date.now()): Promise<T> {
  const failed = new Set(board.failedLeagues), stale = board.feedStatus === "unavailable" || board.fromCache;
  const gaps = board.matches.filter((m) => needsLiveCover(m, now, stale || failed.has(m.league)));
  if (!gaps.length) return board;
  const live = await liveStates(gaps.map((m) => ({ id: m.id, liga: m.leagueId, inicio: m.kickoff, casa: m.home, fora: m.away })), { now, perLeague: 4 }).catch(() => new Map<string, LiveState>());
  return { ...board, matches: board.matches.map((m) => {
    const state = live.get(m.id);
    return state && state.fase !== "pre" ? applyLive(m, state) : m;
  }) };
}

const lisbonHour = (now: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now));
/** Perto do jogo já há onze oficial, que vale mais do que as notícias de lesões. */
async function noteLineups(matches: Board["matches"], date: string): Promise<Board["matches"]> {
  if (date !== footballDateKey(0)) return matches;
  try { return await (await import("./onzes.ts")).withLineups(matches); } catch { return matches; }
}
const isPlaying = (m: Board["matches"][number]) => m.phase === "in" || (m.phase === "post" && m.detail === WAITING);

/** Lesões e castigos só interessam hoje e amanhã. Uma falha aqui deixa o quadro como estava. */
async function noteAbsentees(matches: Board["matches"], date: string): Promise<Board["matches"]> {
  if (!apiFootballKey() || ![footballDateKey(0), footballDateKey(1)].includes(date) || !matches.some((m) => m.phase === "pre")) return matches;
  try {
    // Só o servidor precisa disto: a recolha do dia usa este ficheiro sem pacotes instalados.
    const { absencesOf } = await import("./baixas.ts"), day = await absencesOf(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`, { key: apiFootballKey() });
    if ("error" in day) return matches;
    const ids = matches.flatMap((m) => (m.phase === "pre" ? [m.homeTeam?.id, m.awayTeam?.id] : [])).filter((id): id is string => Boolean(id));
    const [profiles, peso] = await Promise.all([loadProfiles(ids), loadAbsenceWeight().catch(() => null)]);
    return withAbsentees(matches, day.faltas, profiles, peso);
  } catch { return matches; }
}

export async function loadServerBoard(date: string): Promise<Board> {
  await primeClubElo();
  const night = date === footballDateKey(0) && lisbonHour(Date.now()) < 5, before = footballDateKey(-1);
  const [board, day, lateEspn, lateOpen] = await Promise.all([
    fetchFootballBoardByDateDirect(date, [], { quiet: true }), openDay(date),
    night ? fetchStillLive(before) : [], night ? openDay(before) : null,
  ]);
  const full = addOpenGames(board, day.games, date, Date.now(), day.live);
  full.matches = await noteLineups(await noteAbsentees(full.matches, date), date);
  if (!night || full.feedStatus === "unavailable") return fillCrests(full, date);
  // Um jogo que começou antes da meia-noite continua à vista até acabar.
  const empty = { ...board, feedStatus: "empty" as const, matches: [] }, seen = new Set(full.matches.map((m) => m.id));
  const late = [...lateEspn, ...(lateOpen ? addOpenGames(empty, lateOpen.games, before, Date.now(), lateOpen.live).matches.filter(isPlaying) : [])].filter((m) => !seen.has(m.id));
  return fillCrests({ ...full, feedStatus: late.length && full.feedStatus === "empty" ? "available" : full.feedStatus, matches: [...late, ...full.matches] }, date);
}
