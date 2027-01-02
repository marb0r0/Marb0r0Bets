/** Pontos esperados em cada liga, medidos em jogos que o modelo não conhecia, e escolhas do dia das modalidades. */
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { APP_URL } from "../src/lib/app-url.ts";
import { betOutcome, buildSportTiers, normalCdf, type SportTierBet } from "../src/lib/apostas-modalidades.ts";
import { gridView, isGoalSport, learnSetShape, learnShape, setGrid, teamView, type SetSample, type SetShape } from "../src/lib/distribuicoes.ts";
import { worldEvent, worldSeason, type WorldGame } from "../src/lib/basquete-mundo.ts";
import { Calendar, TENNIS_PACE } from "./calendario.ts";
import { cappedScore, councilLearn, councilSeason, councilValues, learnCouncil, newCalendar, newCouncil, publishCouncil, type CouncilRow, type CouncilState } from "../src/lib/conselho-modalidades.ts";
import { gameShare, learnChances, logit, newTennis, publishTennis, tennisLearn, tennisValues, TENNIS_EXPERTS, type ChanceCouncil, type ChanceRow, type PublishedTennis } from "../src/lib/conselho-tenis.ts";
import { newVolley, pointsPerSet, publishVolley, VOLLEY_EXPERTS, volleyLearn, volleyValues, type PublishedVolley, type VolleyState } from "../src/lib/conselho-voleibol.ts";
import { ELO_START, eloKey, runElo, setElo, tennisSurface, type EloFile, type EloGame } from "../src/lib/elo.ts";
import { updateDayBets, type DayBets } from "../src/lib/apostas-dia.ts";
import { sportTiers } from "../src/lib/sport-card.ts";
import { updateSportPicks, type PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import { leaguesOf, TEAM_GROUPS } from "../src/lib/ligas-modalidades.ts";
import { loadMultiSportEventsForDateStr } from "../src/lib/multi-sport.ts";
import { deviations, learnGame, newPointsModel, publishModel, setPoints, WORLD, type PointsFile, type PointsGame, type PointsLeague, type PointsModel } from "../src/lib/pontos.ts";
import type { SportRow } from "./recolher-modalidades.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; fetcher?: typeof fetch };
export type Tally = Record<string, { n: number; previsto: number; certo: number }>;
const DAY = 86_400_000, VERSION = 4, WORLD_VERSION = 4;
const APP = `${APP_URL}/api/modalidades?dia=`;
/** Andebol e voleibol pedem uma chave que só o servidor tem. */
const ELSEWHERE = ["handball", "volleyball"] as const;

export function countBets(tally: Tally, tiers: Record<string, SportTierBet[]>, game: { home: string; away: string; hs: number; as: number; parciais?: readonly [number, number] | null }): void {
  for (const [tier, bets] of Object.entries(tiers)) for (const bet of bets) {
    const won = betOutcome(bet, game);
    if (won === null) continue;
    const row = (tally[`${bet.kind} ${tier}`] ??= { n: 0, previsto: 0, certo: 0 });
    row.n += 1; row.previsto += bet.probability; row.certo += won ? 1 : 0;
  }
}
export const shares = (tally: Tally): PointsLeague["medido"] =>
  Object.fromEntries(Object.entries(tally).map(([key, t]) => [key, { n: t.n, previsto: Number((t.previsto / t.n).toFixed(4)), certo: Number((t.certo / t.n).toFixed(4)) }]));
const error = (m: PointsModel) => (m.erros.total + m.erros.margem) / Math.max(1, m.erros.n);

const inside = (p: number) => Math.min(0.97, Math.max(0.03, p));
/**
 * Escolhe o ritmo com os 60% mais antigos e mede as apostas nos 40% mais recentes. Pelo caminho os especialistas
 * dizem o que viam antes de cada jogo; as apostas medem-se já com a correção dos que estão em uso.
 */
export function buildPoints(group: string, parts: Array<[league: string, rows: SportRow[]]>, elo: EloFile | null): PointsLeague | null {
  const games = parts.flatMap(([league, rows]) => rows.map(([, at, home, away, hs, as, season, extra, , , basebol]): PointsGame => ({ league, at, home, away, hs, as, season, ...(extra === 1 ? { neutral: true } : {}), ...(basebol ? { titulares: basebol.l, batidas: basebol.b } : {}) }))).sort((a, b) => a.at - b.at);
  if (games.length < 200) return null;
  const cut = Math.floor(games.length * 0.6);
  let best = { k: 0.05, carry: 0.5, value: Infinity }, sd = { total: 0, margem: 0, equipa: 0 };
  for (const k of [0.01, 0.02, 0.03, 0.05, 0.08]) for (const carry of [0.5, 0.75, 1]) {
    const model = newPointsModel(k, carry);
    for (const game of games.slice(0, cut)) learnGame(model, game);
    if (error(model) < best.value) { best = { k, carry, value: error(model) }; sd = deviations(model); }
  }
  const params = elo?.ligas[group]?.parametros, sport = leaguesOf(group)[0].sport;
  const chances = params ? runElo(group, games.map((g): EloGame => ({ at: g.at, home: g.home, away: g.away, homeScore: g.hs, awayScore: g.as, season: g.season, neutral: g.neutral })), params).previsoes.map((f) => f.p) : null;
  const model = newPointsModel(best.k, best.carry), council = newCouncil(), calendar = new Calendar(), notes = (council.calendario = newCalendar()), capped = new Calendar(), cappedNotes = (council.travado = newCalendar()), base = { sd: { margem: sd.margem, total: sd.total }, elo: ELO_START[group] ?? ELO_START.nba };
  const rows: CouncilRow[] = [], known: Array<{ i: number; home: number; away: number; mean: number }> = [], seasons = new Map<string, string>();
  games.forEach((game, i) => {
    for (const team of [game.home, game.away]) { const last = seasons.get(team); if (last !== undefined && last !== game.season) councilSeason(council, team, best.carry); seasons.set(team, game.season); }
    const mean = (model.ligas[game.league]?.media ?? 0) * 2, edge = model.casa, seen = learnGame(model, game);
    if (!seen) return;
    calendar.notes(game.at, notes); capped.notes(game.at, cappedNotes);
    const before = { ...base, home: seen.home, away: seen.away, mean: mean || seen.home + seen.away, edge };
    if (seen.games >= 8) {
      rows.push({ x: councilValues(council, game, before), m: game.hs - game.as - seen.home + seen.away, t: game.hs + game.as - seen.home - seen.away });
      known.push({ i, home: seen.home, away: seen.away, mean: before.mean });
    }
    councilLearn(council, game, before);
    calendar.add(eloKey(game.home), eloKey(game.away), game.hs, game.as, game.at, game.neutral);
    capped.add(eloKey(game.home), eloKey(game.away), ...cappedScore(game.hs, game.as, sd.margem), game.at, game.neutral);
  });
  // O que se publica já conhece o último dia.
  calendar.notes(games[games.length - 1].at + DAY, notes); capped.notes(games[games.length - 1].at + DAY, cappedNotes);
  const { conselho, shifts } = learnCouncil(rows, sport), tally: Tally = {};
  // A forma dos resultados aprende-se só com os jogos anteriores aos da prova.
  const shapeOf = (from: number, to: number) => (isGoalSport(sport) ? learnShape(known.filter((k) => k.i >= from && k.i < to).map((k) => ({ home: k.home, away: k.away, hs: games[k.i].hs, as: games[k.i].as }))) : undefined);
  const older = shapeOf(0, cut);
  known.forEach((seen, at) => {
    if (seen.i < cut) return;
    const game = games[seen.i], total = seen.home + seen.away + shifts[at][1], byPoints = normalCdf((seen.home - seen.away + shifts[at][0]) / sd.margem);
    const p = inside(chances ? (byPoints + chances[seen.i]) / 2 : byPoints);
    const mean = { home: seen.home + (shifts[at][1] + shifts[at][0]) / 2, away: seen.away + (shifts[at][1] - shifts[at][0]) / 2 };
    countBets(tally, buildSportTiers({ home: game.home, away: game.away, unit: "pontos", pHome: p, over: total >= seen.mean, view: teamView(sport, mean, p, sd, older) }), game);
  });
  const oldest = games[games.length - 1].at - 400 * DAY;
  return { ...publishModel(model, shares(tally), oldest), conselho: publishCouncil(sport, conselho, council, base, games[games.length - 1].at - 300 * DAY), ...(isGoalSport(sport) ? { forma: shapeOf(Math.floor(games.length * 0.2), games.length) } : {}) };
}

const setsOnly = (medido: Tally, sets: PointsLeague["sets"]): PointsLeague => ({ k: 0, carry: 1, casa: 0, ligas: {}, equipas: {}, desvio: { total: 0, margem: 0, equipa: 0 }, medido: shares(medido), sets });
/** Um encontro por sets que já acabou, com a hipótese que havia antes. */
type SetMatch = { home: string; away: string; p: number; toWin: 2 | 3; sets: readonly [number, number]; inner: readonly [number, number] | null; place: string };
/** Mede as apostas de sets, jogos e pontos: a forma dos sets aprende-se na metade antiga e a prova faz-se na recente. */
function measureSets(sport: "tenis" | "voleibol", unit: string, matches: SetMatch[]): { medido: Tally; sets: PointsLeague["sets"] } {
  const learn = (list: SetMatch[]) => {
    const out: Partial<Record<string, SetShape>> = {};
    const samples = (own: SetMatch[]): SetSample[] => own.flatMap((m) => (m.inner ? [{ p: m.p, toWin: m.toWin, straight: Math.min(...m.sets) === 0, total: m.inner[0] + m.inner[1] }] : []));
    for (const place of ["todos", ...new Set(list.map((m) => m.place))]) { const shape = learnSetShape(sport, samples(place === "todos" ? list : list.filter((m) => m.place === place))); if (shape) out[place] = shape; }
    return out;
  };
  const cut = Math.floor(matches.length / 2), older = learn(matches.slice(0, cut)), medido: Tally = {};
  for (const m of matches.slice(cut)) {
    const shape = older[m.place] ?? older.todos;
    if (!shape || !m.inner) continue;
    const cells = setGrid(sport, m.p, m.toWin, shape), view = gridView(cells);
    countBets(medido, buildSportTiers({ home: m.home, away: m.away, unit, pHome: m.p, view, over: Math.abs(m.p - 0.5) < 0.15, sets: { toWin: m.toWin, cells } }), { home: m.home, away: m.away, hs: m.sets[0], as: m.sets[1], parciais: m.inner });
  }
  return { medido, sets: learn(matches) };
}

/**
 * O voleibol joga-se à melhor de cinco sets: as apostas saem da hipótese que havia antes de cada jogo. Homens e mulheres
 * ensinam os mesmos especialistas; as apostas medem-se em cada prova, já com a correção deles quando está em uso.
 */
export function buildVolley(circuits: Array<[group: string, rows: SportRow[]]>, elo: EloFile | null): { voleibol: PublishedVolley; ligas: Record<string, PointsLeague> } | null {
  const lines: Array<ChanceRow & { at: number; group: string; row: SportRow }> = [], states: Record<string, VolleyState> = {};
  for (const [group, rows] of circuits) {
    const params = elo?.ligas[group]?.parametros, sorted = rows.filter((r) => Math.max(r[4], r[5]) === 3).sort((a, b) => a[1] - b[1]);
    if (!params || sorted.length < 400) continue;
    const seen = runElo(group, sorted.map(([, at, home, away, homeScore, awayScore, season, extra]): EloGame => ({ at, home, away, homeScore, awayScore, season, neutral: extra === 1 })), params).previsoes;
    if (seen.length !== sorted.length) continue;
    const state = (states[group] = newVolley()), calendar = new Calendar(), points = new Calendar(), pointNotes = (state.pontos ??= newCalendar());
    sorted.forEach((row, i) => {
      const [, at, home, away, hs, as, , extra] = row, match = { at, home, away, neutral: extra === 1 }, p = inside(seen[i].p);
      calendar.notes(at, state.calendario); points.notes(at, pointNotes);
      if (seen[i].matches >= 15) lines.push({ x: volleyValues(state, match, p), y: hs > as ? 1 : 0, base: logit(p), at, group, row });
      volleyLearn(state, { ...match, hs, as, pontos: row[9] });
      const each = pointsPerSet(row[9], hs + as);
      if (each) points.add(eloKey(home), eloKey(away), ...each, at, match.neutral);
      calendar.add(eloKey(home), eloKey(away), hs, as, at, match.neutral);
    });
    calendar.notes(sorted[sorted.length - 1][1] + DAY, state.calendario); points.notes(sorted[sorted.length - 1][1] + DAY, pointNotes);
  }
  if (!lines.length) return null;
  lines.sort((a, b) => a.at - b.at);
  const { conselho, bases } = learnChances(lines, VOLLEY_EXPERTS.length), ligas: Record<string, PointsLeague> = {};
  for (const group of Object.keys(states)) {
    const matches = lines.flatMap(({ row, group: from }, i): SetMatch[] => (from !== group ? [] : [{ home: row[2], away: row[3], p: inside(1 / (1 + Math.exp(-bases[i]))), toWin: 3, sets: [row[4], row[5]], inner: row[9] ?? null, place: "todos" }]));
    const { medido, sets } = measureSets("voleibol", "pontos", matches);
    ligas[group] = setsOnly(medido, sets);
  }
  return { voleibol: publishVolley(conselho, states), ligas };
}

/** Os especialistas são os mesmos, mas cada circuito aprende os seus pesos: os das mulheres não serviam aos homens. */
export function buildTennis(circuits: Array<[league: string, rows: SportRow[]]>, elo: EloFile | null): { tenis: PublishedTennis; ligas: Record<string, PointsLeague> } | null {
  const lines: Array<ChanceRow & { at: number; league: string; row: SportRow }> = [], state = newTennis();
  let last = 0;
  for (const [league, rows] of circuits) {
    const params = elo?.ligas[league]?.parametros, sorted = [...rows].sort((a, b) => a[1] - b[1]);
    if (!params || sorted.length < 400) continue;
    const seen = runElo(league, sorted.map(([, at, home, away, homeScore, awayScore, season, extra]): EloGame => ({ at, home, away, homeScore, awayScore, season, surface: tennisSurface(String(extra), at) })), params).previsoes;
    // `runElo` salta um jogo de alguém contra si próprio, que não existe no ténis.
    if (seen.length !== sorted.length) continue;
    const men = league === "atp", calendar = new Calendar(TENNIS_PACE), notes = state.jogos![men ? "h" : "m"].notas;
    sorted.forEach((row, i) => {
      const match = { at: row[1], home: row[2], away: row[3], tournament: String(row[7]) }, p = seen[i].p, share = gameShare(row[9]);
      calendar.notes(row[1], notes);
      if (seen[i].matches >= 15) lines.push({ x: tennisValues(state, match, p, men), y: row[4] > row[5] ? 1 : 0, base: logit(p), at: row[1], league, row });
      tennisLearn(state, { ...match, won: row[4] > row[5], sets: row[8] ?? undefined, jogos: row[9] }, p, men);
      if (share) calendar.add(eloKey(row[2]), eloKey(row[3]), ...share, row[1], true);
    });
    calendar.notes(sorted[sorted.length - 1][1] + DAY, notes);
    last = Math.max(last, sorted[sorted.length - 1][1]);
  }
  if (!lines.length) return null;
  lines.sort((a, b) => a.at - b.at);
  const ligas: Record<string, PointsLeague> = {}, councils: Record<string, ChanceCouncil> = {};
  for (const league of ["wta", "atp"]) {
    const own = lines.filter((l) => l.league === league), { conselho, bases } = learnChances(own, TENNIS_EXPERTS.length);
    councils[league] = conselho;
    if (!own.length) continue;
    const matches = own.flatMap(({ row }, i): SetMatch[] => (!row[8] ? [] : [{
      home: row[2], away: row[3], p: inside(1 / (1 + Math.exp(-bases[i]))), toWin: Math.max(...row[8]) >= 3 ? 3 : 2, sets: row[8], inner: row[9] ?? null, place: tennisSurface(String(row[7]), row[1]),
    }]));
    const { medido, sets } = measureSets("tenis", "jogos", matches);
    ligas[league] = setsOnly(medido, sets);
  }
  return { tenis: publishTennis(councils.wta, state, last - 75 * DAY, councils.atp), ligas };
}

type WorldState = { v: number; dia: string; modelos: PointsModel[]; medido: Tally; conselho: CouncilState; linhas: CouncilRow[] };
/** Medidas de partida para os especialistas: desvios do modelo na Europa e o passo do Elo. */
const WORLD_BASE = { sd: { margem: 13.3, total: 18.3 }, elo: { k: 14, home: 60 } }, WORLD_ROWS = 6000;
const WORLD_START_DAYS = 115, DAYS_PER_RUN = 20;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Aprende os dias já fechados do basquetebol europeu. Guarda só as notas das equipas, nunca os jogos. */
export async function learnWorld({ read, write, now, log, fetcher = fetch }: Tools): Promise<WorldState> {
  const before = read<WorldState | null>("mundo-basquete.json", null);
  const state: WorldState = before?.v === WORLD_VERSION ? before : { v: WORLD_VERSION, dia: isoDay(now.getTime() - WORLD_START_DAYS * DAY), modelos: [newPointsModel(0.06, 0.5)], medido: {}, conselho: newCouncil(), linhas: [] };
  // Pesos aprendidos só com o que já estava guardado: os jogos desta volta não os conhecem.
  const { conselho } = learnCouncil(state.linhas, "basketball"), push = (x: number[], part: "margem" | "total") => (conselho[part].ativo ? x.reduce((s, v, i) => s + v * conselho[part].pesos[i], 0) : 0);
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
      const best = state.modelos[0], edge = best.casa, sd = deviations(best), known = best.erros.n >= 150, mean = (best.ligas[g.liga]?.media ?? 0) * 2;
      const seen = learnGame(best, game);
      games += 1;
      let x: number[] | null = null;
      if (seen) {
        const base = { ...WORLD_BASE, home: seen.home, away: seen.away, mean: mean || seen.home + seen.away, edge }, short = (v: number) => Number(v.toPrecision(3));
        if (seen.games >= 8) { x = councilValues(state.conselho, game, base); state.linhas.push({ x: x.map(short), m: short(game.hs - game.as - seen.home + seen.away), t: short(game.hs + game.as - seen.home - seen.away) }); }
        councilLearn(state.conselho, game, base);
      }
      if (!known || !seen || seen.games < 8) continue;
      const total = seen.home + seen.away + (x ? push(x, "total") : 0), margin = seen.home - seen.away + (x ? push(x, "margem") : 0);
      countBets(state.medido, buildSportTiers({ home: g.casa, away: g.fora, unit: "pontos", pHome: inside(normalCdf(margin / sd.margem)), over: total >= mean, view: teamView("basketball", { home: total / 2, away: total / 2 }, inside(normalCdf(margin / sd.margem)), sd) }), { home: g.casa, away: g.fora, hs: game.hs, as: game.as });
    }
    state.dia = day; days += 1;
  }
  state.linhas = state.linhas.slice(-WORLD_ROWS);
  if (days) write("mundo-basquete.json", state);
  const best = state.modelos[0], sd = deviations(best);
  log(`basquetebol europeu: ${days} dias e ${games} jogos lidos, até ${state.dia}; ${best.jogos} no total, desvio ${sd.total} no total e ${sd.margem} na margem`);
  return state;
}

export async function collectPoints(tools: Tools): Promise<void> {
  const { read, write, now, log } = tools;
  const before = read<(PointsFile & { elo?: string; v?: number }) | null>("pontos.json", null), elo = read<EloFile | null>("elo.json", null);
  const file = { v: VERSION, em: now.toISOString(), elo: elo?.em ?? "", ligas: { ...(before?.ligas ?? {}) }, tenis: before?.tenis, voleibol: before?.voleibol };
  // O histórico só muda quando o Elo muda: escusa de se medir tudo de meia em meia hora.
  if (before?.v !== VERSION || before.elo !== file.elo) {
    const rows = (slug: string) => read<SportRow[]>(`modalidades/${slug}.json`, []);
    const tiers = (built: PointsLeague) => Object.entries(built.medido).map(([key, m]) => `${key} ${Math.round(m!.previsto * 100)}/${Math.round(m!.certo * 100)}`).join(", ");
    const proof = (c: { ativo: boolean; n: number; ganho: number; intervalo: [number, number] }) => `${c.ganho}% [${c.intervalo.join(" a ")}] em ${c.n}${c.ativo ? ", em uso" : ""}`;
    const isVolley = (group: string) => leaguesOf(group)[0].sport === "volleyball";
    for (const group of TEAM_GROUPS.filter((g) => !isVolley(g))) {
      const parts = leaguesOf(group).map((l): [string, SportRow[]] => [l.slug, rows(l.slug)]);
      const built = buildPoints(group, parts, elo);
      if (!built) continue;
      file.ligas[group] = built;
      log(`pontos ${group}: ${tiers(built)}`);
      if (built.conselho) log(`especialistas ${group}: margem ${proof(built.conselho.resultado.margem)}; total ${proof(built.conselho.resultado.total)}`);
    }
    const volley = buildVolley(TEAM_GROUPS.filter(isVolley).map((g): [string, SportRow[]] => [g, rows(leaguesOf(g)[0].slug)]), elo);
    if (volley) {
      file.voleibol = volley.voleibol; Object.assign(file.ligas, volley.ligas);
      log(`especialistas voleibol: ${proof(volley.voleibol.conselho)}; ${Object.entries(volley.ligas).map(([id, built]) => `${id} ${tiers(built)}`).join("; ")}`);
    }
    const tennis = buildTennis([["atp", rows("atp")], ["wta", rows("wta")]], elo);
    if (tennis) {
      file.tenis = tennis.tenis; Object.assign(file.ligas, tennis.ligas);
      log(`especialistas ténis: mulheres ${proof(tennis.tenis.conselho)}; homens ${proof(tennis.tenis.homens ?? tennis.tenis.conselho)}; ${Object.entries(tennis.ligas).map(([id, built]) => `${id} ${tiers(built)}`).join("; ")}`);
    }
  }
  const world = await learnWorld(tools);
  const best = world.modelos[0];
  // Enquanto ainda está a apanhar os dias em falta, fica o que já estava publicado.
  const caughtUp = now.getTime() - Date.parse(`${world.dia}T00:00:00Z`) < 5 * DAY;
  if (best.erros.n >= 150 && (caughtUp || !file.ligas[WORLD])) {
    const { conselho } = learnCouncil(world.linhas, "basketball");
    file.ligas[WORLD] = { ...publishModel(best, shares(world.medido), now.getTime() - 200 * DAY), conselho: publishCouncil("basketball", conselho, world.conselho, WORLD_BASE, now.getTime() - 60 * DAY) };
    log(`especialistas basquetebol europeu: margem ${conselho.margem.ganho}% [${conselho.margem.intervalo.join(" a ")}] em ${conselho.margem.n}; total ${conselho.total.ganho}% [${conselho.total.intervalo.join(" a ")}]`);
  }
  // O ritmo ao vivo mede-se noutro passo (medir-vivo.ts); aqui só não se perde.
  for (const [id, league] of Object.entries(before?.ligas ?? {})) if ((league.ritmo || league.golos) && file.ligas[id]) file.ligas[id] = { ...file.ligas[id], ...(league.ritmo ? { ritmo: league.ritmo } : {}), ...(league.golos ? { golos: league.golos } : {}) };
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
    const [american, world, ...others] = await Promise.all([
      loadMultiSportEventsForDateStr(day),
      fetcher(APP + day, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(50_000) }).then(async (r) => (r.ok ? ((await r.json()) as { jogos?: WorldGame[] }).jogos ?? [] : [])).catch(() => []),
      ...ELSEWHERE.map((sport) => fetcher(`${APP_URL}/api/multi-sport?sport=${sport}&date=${day}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(50_000) }).then(async (r) => (r.ok ? ((await r.json()) as { events?: MultiSportEvent[] }).events ?? [] : [])).catch((): MultiSportEvent[] => [])),
    ]);
    log(`jogos de ${day}: ${ELSEWHERE.map((sport, i) => `${sport} ${others[i].length}, ${others[i].filter((e) => e.odds).length} com odds`).join("; ")}`);
    return [...american, ...world.map(worldEvent), ...others.flat()];
  };
  const before = read<PublicSportPicks | null>("escolhas-modalidades.json", null);
  const pending = new Set((before?.escolhas ?? []).filter((p) => p.won === undefined && Date.parse(p.kickoff) < now.getTime()).map((p) => p.day));
  const todayEvents = await board(today), events = [...todayEvents];
  for (const day of [...pending].filter((d) => d !== today).slice(-3)) events.push(...await board(day));
  // Depois da meia-noite ainda há jogos americanos do dia anterior por começar.
  write("apostas-dia.json", updateDayBets(read<DayBets | null>("apostas-dia.json", null), todayEvents, sportTiers, now.getTime()));
  const escolhas = updateSportPicks(before?.escolhas ?? [], events, today, { now: now.getTime(), keepDays: KEEP, board: hour >= CHOOSE_HOUR ? todayEvents : null });
  if (escolhas.length || before) write("escolhas-modalidades.json", { em: now.toISOString(), desde: before?.desde ?? now.toISOString(), escolhas } satisfies PublicSportPicks);
  const own = escolhas.filter((p) => p.day === today), done = escolhas.filter((p) => p.won !== undefined);
  log(`escolhas das modalidades: ${own.length} para hoje, ${done.filter((p) => p.won).length} certas em ${done.length}`);
}
