/** Pontos esperados em cada liga, medidos em jogos que o modelo não conhecia, e escolhas do dia das modalidades. */
import { betOutcome, buildSportTiers, normalCdf, type SportTierBet } from "../src/lib/apostas-modalidades.ts";
import { worldEvent, worldSeason, type WorldGame } from "../src/lib/basquete-mundo.ts";
import { isTennis, runElo, setElo, tennisSurface, type EloFile, type EloGame } from "../src/lib/elo.ts";
import { updateSportPicks, type PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import { loadMultiSportEventsForDateStr } from "../src/lib/multi-sport.ts";
import { deviations, learnGame, newPointsModel, publishModel, setPoints, WORLD, type PointsFile, type PointsGame, type PointsLeague, type PointsModel } from "../src/lib/pontos.ts";
import type { SportRow } from "./recolher-modalidades.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; fetcher?: typeof fetch };
type Tally = Record<string, { n: number; previsto: number; certo: number }>;
const DAY = 86_400_000, VERSION = 1, WORLD_VERSION = 2;
const APP = "https://marb0r0-bets.vercel.app/api/modalidades?dia=";
const TEAM_LEAGUES = ["nba", "wnba", "nfl", "nhl", "mlb"];

function count(tally: Tally, tiers: Record<string, SportTierBet[]>, game: { home: string; away: string; hs: number; as: number }, kinds?: ReadonlySet<string>): void {
  for (const [tier, bets] of Object.entries(tiers)) for (const bet of bets) {
    const won = kinds && !kinds.has(bet.kind) ? null : betOutcome(bet, game);
    if (won === null) continue;
    const row = (tally[`${bet.kind} ${tier}`] ??= { n: 0, previsto: 0, certo: 0 });
    row.n += 1; row.previsto += bet.probability; row.certo += won ? 1 : 0;
  }
}
const shares = (tally: Tally): PointsLeague["medido"] =>
  Object.fromEntries(Object.entries(tally).map(([key, t]) => [key, { n: t.n, previsto: Number((t.previsto / t.n).toFixed(4)), certo: Number((t.certo / t.n).toFixed(4)) }]));
const error = (m: PointsModel) => (m.erros.total + m.erros.margem) / Math.max(1, m.erros.n);

/** Escolhe o ritmo com os 60% mais antigos e mede as apostas nos 40% mais recentes. */
export function buildPoints(league: string, rows: SportRow[], elo: EloFile | null): PointsLeague | null {
  const games = [...rows].sort((a, b) => a[1] - b[1]).map(([, at, home, away, hs, as, season, extra]): PointsGame => ({ league, at, home, away, hs, as, season, ...(extra === 1 ? { neutral: true } : {}) }));
  if (games.length < 400) return null;
  const cut = Math.floor(games.length * 0.6);
  let best = { k: 0.05, carry: 0.5, value: Infinity };
  for (const k of [0.01, 0.02, 0.03, 0.05, 0.08]) for (const carry of [0.5, 0.75, 1]) {
    const model = newPointsModel(k, carry);
    for (const game of games.slice(0, cut)) learnGame(model, game);
    if (error(model) < best.value) best = { k, carry, value: error(model) };
  }
  const params = elo?.ligas[league]?.parametros;
  const chances = params ? runElo(league, games.map((g): EloGame => ({ at: g.at, home: g.home, away: g.away, homeScore: g.hs, awayScore: g.as, season: g.season, neutral: g.neutral })), params).previsoes.map((f) => f.p) : null;
  const model = newPointsModel(best.k, best.carry), tally: Tally = {};
  let sd = deviations(model);
  games.forEach((game, i) => {
    if (i === cut) sd = deviations(model);
    const mean = (model.ligas[league]?.media ?? 0) * 2, seen = learnGame(model, game);
    if (i < cut || !seen || seen.games < 8) return;
    const byPoints = normalCdf((seen.home - seen.away) / sd.margem), total = seen.home + seen.away;
    const p = Math.min(0.97, Math.max(0.03, chances ? (byPoints + chances[i]) / 2 : byPoints));
    count(tally, buildSportTiers({ home: game.home, away: game.away, unit: "pontos", pHome: p, marginSd: sd.margem, teamSd: sd.equipa, total: { mean: total, sd: sd.total, over: total >= mean } }), game);
  });
  return publishModel(model, shares(tally), games[games.length - 1].at - 400 * DAY);
}

/** Mede as apostas de sets com a hipótese que o Elo dava antes de cada encontro. */
export function buildSets(league: string, rows: SportRow[], elo: EloFile | null): PointsLeague | null {
  const params = elo?.ligas[league]?.parametros, sorted = [...rows].sort((a, b) => a[1] - b[1]);
  if (!params || sorted.filter((r) => r[8]).length < 400) return null;
  const seen = runElo(league, sorted.map(([, at, home, away, homeScore, awayScore, season, extra]): EloGame => ({ at, home, away, homeScore, awayScore, season, surface: tennisSurface(String(extra), at) })), params).previsoes;
  // `runElo` salta um jogo de alguém contra si próprio, que não existe no ténis.
  if (seen.length !== sorted.length) return null;
  const tally: Tally = {}, kinds = new Set(["sets"]), cut = Math.floor(sorted.length * 0.4);
  sorted.forEach((row, i) => {
    const sets = row[8];
    if (i < cut || !sets || seen[i].matches < 15) return;
    const p = Math.min(0.97, Math.max(0.03, seen[i].p));
    count(tally, buildSportTiers({ home: row[2], away: row[3], unit: "sets", pHome: p, sets: Math.max(...sets) >= 3 ? 3 : 2 }), { home: row[2], away: row[3], hs: sets[0], as: sets[1] }, kinds);
  });
  return { k: 0, carry: 1, casa: 0, ligas: {}, equipas: {}, desvio: { total: 0, margem: 0, equipa: 0 }, medido: shares(tally) };
}

type WorldState = { v: number; dia: string; modelos: PointsModel[]; medido: Tally };
const WORLD_START_DAYS = 115, DAYS_PER_RUN = 20;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Aprende os dias já fechados do basquetebol europeu. Guarda só as notas das equipas, nunca os jogos. */
export async function learnWorld({ read, write, now, log, fetcher = fetch }: Tools): Promise<WorldState> {
  const before = read<WorldState | null>("mundo-basquete.json", null);
  const state: WorldState = before?.v === WORLD_VERSION ? before : { v: WORLD_VERSION, dia: isoDay(now.getTime() - WORLD_START_DAYS * DAY), modelos: [0.03, 0.06, 0.1].map((k) => newPointsModel(k, 0.5)), medido: {} };
  // Um dia só fecha às 6 da manhã seguinte, para nenhum jogo da noite ficar de fora.
  const last = isoDay(now.getTime() - DAY - 6 * 3_600_000);
  let days = 0, games = 0;
  while (state.dia < last && days < DAYS_PER_RUN) {
    const day = isoDay(Date.parse(`${state.dia}T00:00:00Z`) + DAY);
    const response = await fetcher(APP + day, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(50_000) });
    if (!response.ok) { log(`basquetebol europeu: HTTP ${response.status} em ${day}: ${(await response.text()).slice(0, 160)}`); break; }
    const { jogos = [] } = await response.json() as { jogos?: WorldGame[] };
    for (const g of jogos.filter((x) => x.fase === "post" && x.pontos && x.pontos[0] !== x.pontos[1]).sort((a, b) => a.inicio.localeCompare(b.inicio))) {
      const game: PointsGame = { league: g.liga, at: Date.parse(g.inicio), home: g.casa, away: g.fora, hs: g.pontos![0], as: g.pontos![1], season: worldSeason(g.inicio) };
      const best = [...state.modelos].sort((a, b) => error(a) - error(b))[0], sd = deviations(best), known = best.erros.n >= 150, mean = (best.ligas[g.liga]?.media ?? 0) * 2;
      const seen = new Map(state.modelos.map((m) => [m, learnGame(m, game)])).get(best);
      games += 1;
      if (!known || !seen || seen.games < 8) continue;
      const total = seen.home + seen.away;
      count(state.medido, buildSportTiers({ home: g.casa, away: g.fora, unit: "pontos", pHome: Math.min(0.97, Math.max(0.03, normalCdf((seen.home - seen.away) / sd.margem))), marginSd: sd.margem, teamSd: sd.equipa, total: { mean: total, sd: sd.total, over: total >= mean } }), { home: g.casa, away: g.fora, hs: game.hs, as: game.as });
    }
    state.dia = day; days += 1;
  }
  if (days) write("mundo-basquete.json", state);
  const best = [...state.modelos].sort((a, b) => error(a) - error(b))[0], sd = deviations(best);
  log(`basquetebol europeu: ${days} dias e ${games} jogos lidos, até ${state.dia}; ${best.jogos} no total, desvio ${sd.total} no total e ${sd.margem} na margem`);
  return state;
}

export async function collectPoints(tools: Tools): Promise<void> {
  const { read, write, now, log } = tools;
  const before = read<(PointsFile & { elo?: string; v?: number }) | null>("pontos.json", null), elo = read<EloFile | null>("elo.json", null);
  const file = { v: VERSION, em: now.toISOString(), elo: elo?.em ?? "", ligas: { ...(before?.ligas ?? {}) } };
  // O histórico só muda quando o Elo muda: escusa de se medir tudo de meia em meia hora.
  if (before?.v !== VERSION || before.elo !== file.elo) for (const league of [...TEAM_LEAGUES, "atp", "wta"]) {
    const rows = read<SportRow[]>(`modalidades/${league}.json`, []);
    const built = isTennis(league) ? buildSets(league, rows, elo) : buildPoints(league, rows, elo);
    if (!built) continue;
    file.ligas[league] = built;
    log(`pontos ${league}: ${Object.entries(built.medido).map(([key, m]) => `${key} ${Math.round(m!.previsto * 100)}/${Math.round(m!.certo * 100)}`).join(", ")}`);
  }
  const world = await learnWorld(tools);
  const best = [...world.modelos].sort((a, b) => error(a) - error(b))[0];
  if (best.erros.n >= 150) file.ligas[WORLD] = publishModel(best, shares(world.medido), now.getTime() - 200 * DAY);
  write("pontos.json", file);
}

const KEEP = 60;
/** A partir das 8 da manhã em Portugal escolhe-se o dia; antes disso faltam odds e baixas. */
const CHOOSE_HOUR = 8;
export async function collectSportPicks({ read, write, now, log, fetcher = fetch }: Tools): Promise<void> {
  setElo(read<EloFile | null>("elo.json", null));
  setPoints(read<PointsFile | null>("pontos.json", null));
  const lisbon = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", ...options }).format(now);
  const today = lisbon({ year: "numeric", month: "2-digit", day: "2-digit" }), hour = Number(lisbon({ hour: "2-digit", hourCycle: "h23" }));
  const board = async (day: string) => {
    const [american, world] = await Promise.all([
      loadMultiSportEventsForDateStr(day),
      fetcher(APP + day, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(50_000) }).then(async (r) => (r.ok ? ((await r.json()) as { jogos?: WorldGame[] }).jogos ?? [] : [])).catch(() => []),
    ]);
    return [...american, ...world.map(worldEvent)];
  };
  const before = read<PublicSportPicks | null>("escolhas-modalidades.json", null);
  const pending = new Set((before?.escolhas ?? []).filter((p) => p.won === undefined && Date.parse(p.kickoff) < now.getTime()).map((p) => p.day));
  const todayEvents = await board(today), events = [...todayEvents];
  for (const day of [...pending].filter((d) => d !== today).slice(-3)) events.push(...await board(day));
  const escolhas = updateSportPicks(before?.escolhas ?? [], events, today, { now: now.getTime(), keepDays: KEEP, board: hour >= CHOOSE_HOUR ? todayEvents : null });
  if (escolhas.length || before) write("escolhas-modalidades.json", { em: now.toISOString(), desde: before?.desde ?? now.toISOString(), escolhas } satisfies PublicSportPicks);
  const own = escolhas.filter((p) => p.day === today), done = escolhas.filter((p) => p.won !== undefined);
  log(`escolhas das modalidades: ${own.length} para hoje, ${done.filter((p) => p.won).length} certas em ${done.length}`);
}
