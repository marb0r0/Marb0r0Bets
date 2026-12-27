/**
 * Mede as apostas ao vivo em jogos já acabados, minuto a minuto, com o que se sabia antes de cada jogo.
 * Guarda os minutos dos golos (`minutos/`) e os pontos por período (`periodos/`) aos poucos, e publica `vivo-medida.json`,
 * que decide sozinho que tipos de aposta a app pode enviar em cada altura do jogo.
 */
import { resolveBinaryMarketOutcome } from "../src/lib/calibration.ts";
import { liveChoices } from "../src/lib/conversa.ts";
import { sportChoices, type SportMoment } from "../src/lib/conversa-outras.ts";
import { betOutcome } from "../src/lib/apostas-modalidades.ts";
import { bucketOf, type LiveMeasure, type MeasureCell } from "../src/lib/vivo-medida.ts";
import { liveGoals, livePoints, learnRhythm, learnShape, PLAIN_SHAPE, type Rhythm, type RhythmSample } from "../src/lib/distribuicoes.ts";
import { parseMonth } from "../src/lib/espn-month.ts";
import { calculateLiveForecast, type MatchView } from "../src/lib/football.ts";
import type { PriceRow } from "../src/lib/market-strength.ts";
import { deviations, learnGame, MIN_TEAM_GAMES, newPointsModel, type PointsFile } from "../src/lib/pontos.ts";
import type { SportRow } from "./recolher-modalidades.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; pause: () => Promise<unknown>; leagues: string[]; budget?: number; fetcher?: typeof fetch };
/** Um jogo: início, casa, fora, golos e expulsões como [minuto, lado]. */
export type MinuteRow = [kickoff: string, home: string, away: string, goals: Array<[number, 0 | 1]>, reds: Array<[number, 0 | 1]>];
type PeriodRow = [id: string, home: number[], away: number[]];
/** Muda quando muda a conta, para se medir logo de novo. */
const EDITION = 2;
type State = { meses: Record<string, string>; medido?: string; v?: number };

export const MOMENTS = [20, 30, 45, 55, 65, 75] as const;
/** Provas com relógio certo e pontos por período na ESPN. */
export const LIVE_SPORTS = [
  { slug: "nba", sport: "basketball", path: "basketball/nba", periods: 4, meses: 30 },
  { slug: "wnba", sport: "basketball", path: "basketball/wnba", periods: 4, meses: 30 },
  { slug: "nhl", sport: "hockey", path: "hockey/nhl", periods: 3, meses: 30 },
  { slug: "nfl", sport: "american-football", path: "football/nfl", periods: 4, meses: 40 },
] as const;
const monthsOf = (rows: readonly PriceRow[]) => [...new Set(rows.map((r) => r[0].slice(0, 7)))].sort().reverse();

function add(cells: Record<string, MeasureCell>, key: string, p: number, won: boolean): void {
  const own = (cells[key] ??= { n: 0, previsto: 0, certo: 0 });
  own.n += 1; own.previsto += p; own.certo += won ? 1 : 0;
}
const closed = (cells: Record<string, MeasureCell>): Record<string, MeasureCell> =>
  Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, { n: c.n, previsto: Number((c.previsto / c.n).toFixed(4)), certo: Number((c.certo / c.n).toFixed(4)) }]));

/** O jogo tal como estava ao minuto pedido. `diff` e `total` vêm das odds antes do jogo. */
export function footballAt(row: MinuteRow, total: number, diff: number, minute: number, leagueId: string): MatchView {
  const until = (list: MinuteRow[3], side: 0 | 1) => list.filter(([m, s]) => m <= minute && s === side).length;
  return {
    id: "x", leagueId, league: leagueId, home: row[1], away: row[2], kickoff: row[0], phase: "in", detail: minute === 45 ? "HT" : `${minute}'`, homeScore: until(row[3], 0), awayScore: until(row[3], 1),
    homeXg: (total + diff) / 2, awayXg: (total - diff) / 2, priorSource: "odds", vermelhos: [until(row[4], 0), until(row[4], 1)], odds: null, marketTotal: null, markets: [], formHome: "", formAway: "", historicalMatches: 30,
  } as unknown as MatchView;
}
export function measureFootball(games: ReadonlyArray<{ league: string; row: MinuteRow; total: number; diff: number; final: [number, number] }>): Record<string, MeasureCell> {
  const cells: Record<string, MeasureCell> = {};
  for (const g of games) {
    // Se os golos com minuto não batem certo com o resultado, o jogo não serve.
    if (g.row[3].filter(([, s]) => s === 0).length !== g.final[0] || g.row[3].filter(([, s]) => s === 1).length !== g.final[1]) continue;
    for (const minute of MOMENTS) {
      const forecast = calculateLiveForecast(footballAt(g.row, g.total, g.diff, minute, g.league));
      if (!forecast) continue;
      for (const c of liveChoices(forecast)) { const won = resolveBinaryMarketOutcome(c.market, g.final[0], g.final[1]); if (won !== null) { add(cells, `${bucketOf("football", minute)}|${c.group}`, c.probability, won); break; } }
      for (const c of liveChoices(forecast)) { const won = resolveBinaryMarketOutcome(c.market, g.final[0], g.final[1]); if (won !== null) add(cells, `tudo|${bucketOf("football", minute)}|${c.group}`, c.probability, won); }
    }
  }
  return cells;
}

/**
 * Cada previsão só conhece os jogos anteriores. O ritmo que se usa a medir um jogo também só foi aprendido em jogos mais
 * antigos; o que se publica aprende com todos.
 */
export function measureSport(sport: SportMoment["sport"], league: string, rows: readonly SportRow[], periods: ReadonlyMap<string, PeriodRow>, count: number, params: { k: number; carry: number }): { celulas: Record<string, MeasureCell>; ritmo: Rhythm | null } {
  const cells: Record<string, MeasureCell> = {}, model = newPointsModel(params.k, params.carry), past: Array<{ home: number; away: number; hs: number; as: number }> = [], samples: RhythmSample[] = [], start = Math.floor(rows.length / 4);
  let shape = PLAIN_SHAPE, rhythm: Rhythm | null = null, learnedAt = 0;
  rows.forEach(([id, at, home, away, hs, as, season, extra], i) => {
    const mean = (model.ligas[league]?.media ?? 0) * 2, seen = learnGame(model, { league, at, home, away, hs, as, season, ...(extra === 1 ? { neutral: true } : {}) });
    if (!seen || seen.games < MIN_TEAM_GAMES) return;
    const own = periods.get(id), sd = deviations(model), pre = { margin: seen.home - seen.away, total: seen.home + seen.away };
    const usable = own && own[1].length >= count && own[2].length >= count ? own : null;
    const after = (done: number): [number, number] => { const sum = (list: number[]) => list.slice(0, done).reduce((s, v) => s + v, 0); return [sum(usable![1]), sum(usable![2])]; };
    if (sport !== "hockey" && samples.length - learnedAt >= 600) { rhythm = learnRhythm(samples); learnedAt = samples.length; }
    if (usable && i >= start && past.length > 150 && (sport === "hockey" || rhythm)) for (let done = 1; done < count; done++) {
      const now = after(done), left = 1 - done / count;
      const view = sport === "hockey" ? liveGoals(seen.home, seen.away, shape, now, left) : livePoints(pre, { total: sd.total, margem: sd.margem }, now, left, rhythm!);
      const choices = sportChoices({ sport, home, away, cells: view, mean: mean || pre.total });
      choices.forEach((bet, order) => {
        const won = betOutcome(bet, { home, away, hs, as });
        if (won === null) return;
        const where = bucketOf(sport, (done / count) * 100);
        if (order === 0) add(cells, `${where}|${bet.group}`, bet.probability, won);
        add(cells, `tudo|${where}|${bet.group}`, bet.probability, won);
      });
    }
    if (usable && past.length > 60) for (let done = 1; done < count; done++) { const now = after(done), left = 1 - done / count; samples.push({ left, lead: now[0] - now[1], pre, sd: { total: sd.total, margem: sd.margem }, rest: { margin: hs - as - (now[0] - now[1]), total: hs + as - now[0] - now[1] } }); }
    past.push({ home: seen.home, away: seen.away, hs, as });
    if (sport === "hockey" && past.length % 400 === 0) shape = learnShape(past);
  });
  return { celulas: cells, ritmo: sport === "hockey" ? null : learnRhythm(samples) };
}

export async function measureLive({ read, write, now, log, pause, leagues, budget = 260, fetcher = fetch }: Tools): Promise<void> {
  const state = read<State>("minutos/estado.json", { meses: {} }), nowMs = now.getTime();
  let asked = 0, failed = 0, fresh = 0;
  const month = async (key: string, url: string): Promise<unknown> => {
    const closesAt = Date.UTC(Number(key.split(":")[1].slice(0, 4)), Number(key.split(":")[1].slice(5, 7)), 3), seen = Date.parse(state.meses[key] ?? "");
    // Um mês acabado lê-se uma vez; o de agora, de dois em dois dias.
    if (seen > closesAt || nowMs - seen < 2 * 86_400_000 || asked >= budget || failed >= 8) return null;
    asked += 1;
    try {
      const response = await fetcher(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) { if (response.status === 400 || response.status === 404) state.meses[key] = now.toISOString(); throw new Error(`HTTP ${response.status}`); }
      const body = await response.json() as unknown;
      state.meses[key] = now.toISOString(); fresh += 1;
      return body;
    } catch (error) { failed += 1; if (failed <= 3) log(`minutos ${key}: ${error instanceof Error ? error.message : error}`); return null; }
    finally { await pause(); }
  };
  const priced = leagues.map((id) => [id, read<PriceRow[]>(`mercado/${id}.json`, [])] as const).filter(([, rows]) => rows.length);
  const minutes = new Map<string, Map<string, MinuteRow>>();
  for (const [id] of priced) minutes.set(id, new Map(read<MinuteRow[]>(`minutos/${id}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r])));
  const touched = new Set<string>(), depth = Math.max(0, ...priced.map(([, rows]) => monthsOf(rows).length));
  // Os desportos primeiro, porque são poucos pedidos.
  for (const s of LIVE_SPORTS) {
    const rows = new Map(read<PeriodRow[]>(`periodos/${s.slug}.json`, []).map((r) => [r[0], r])), before = rows.size;
    for (let back = 0; back < s.meses; back++) {
      const when = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
      const body = await month(`${s.slug}:${when}`, `https://site.api.espn.com/apis/site/v2/sports/${s.path}/scoreboard?dates=${when.replace("-", "")}&limit=1000`);
      for (const row of readPeriods(body)) rows.set(row[0], row);
    }
    if (rows.size !== before) write(`periodos/${s.slug}.json`, [...rows.values()]);
  }
  for (let back = 0; back < depth; back++) for (const [id, rows] of priced) {
    const when = monthsOf(rows)[back];
    if (!when) continue;
    const body = await month(`${id}:${when}`, `https://site.api.espn.com/apis/site/v2/sports/soccer/${id}/scoreboard?dates=${when.replace("-", "")}&limit=400`);
    if (!body) continue;
    for (const g of parseMonth(body, id).jogos) if (!g.prolongamento) { minutes.get(id)!.set(`${g.kickoff}|${g.home}|${g.away}`, [g.kickoff, g.home, g.away, g.golos, g.vermelhos]); touched.add(id); }
  }
  for (const id of touched) write(`minutos/${id}.json`, [...minutes.get(id)!.values()].sort((a, b) => a[0].localeCompare(b[0])));
  log(`minutos dos golos: ${asked} pedidos, ${failed} falhas`);
  if (fresh || state.v !== EDITION || !state.medido || nowMs - Date.parse(state.medido) > 7 * 86_400_000) {
    const games = priced.flatMap(([league, rows]) => {
      const results = new Map(read<Array<[string, string, string, number, number]>>(`historico/${league}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]));
      return rows.flatMap((r) => {
        const key = `${r[0]}|${r[1]}|${r[2]}`, row = minutes.get(league)!.get(key), result = results.get(key);
        return row && result && r[3] !== null && r[4] !== null ? [{ league, row, diff: r[3], total: r[4], final: [result[3], result[4]] as [number, number] }] : [];
      });
    });
    const file: LiveMeasure = { em: now.toISOString(), jogos: { football: games.length }, desportos: { football: closed(measureFootball(games)) } };
    const rhythms: Record<string, Rhythm> = {};
    for (const s of LIVE_SPORTS) {
      const periods = new Map(read<PeriodRow[]>(`periodos/${s.slug}.json`, []).map((r) => [r[0], r])), points = read<{ ligas?: Record<string, { k: number; carry: number }> }>("pontos.json", {}).ligas?.[s.slug];
      if (!points || periods.size < 200) continue;
      const rows = [...read<SportRow[]>(`modalidades/${s.slug}.json`, [])].sort((a, b) => a[1] - b[1]);
      file.jogos[s.slug] = periods.size;
      const { celulas, ritmo } = measureSport(s.sport, s.slug, rows, periods, s.periods, points);
      file.desportos[s.slug] = closed(celulas);
      if (ritmo) rhythms[s.slug] = ritmo;
    }
    const published = read<PointsFile | null>("pontos.json", null);
    if (published && Object.keys(rhythms).length) {
      for (const [id, ritmo] of Object.entries(rhythms)) if (published.ligas[id]) published.ligas[id] = { ...published.ligas[id], ritmo };
      write("pontos.json", published);
      log(`ritmo ao vivo: ${Object.entries(rhythms).map(([id, r]) => `${id} volta ${r.volta} em ${r.n}`).join(", ")}`);
    }
    write("vivo-medida.json", file);
    state.medido = now.toISOString(); state.v = EDITION;
    log(`apostas ao vivo medidas: ${Object.entries(file.jogos).map(([k, n]) => `${k} ${n} jogos`).join(", ")}`);
  }
  write("minutos/estado.json", state);
}

type Competitor = { homeAway?: string; linescores?: Array<{ value?: number }> };
export function readPeriods(body: unknown): PeriodRow[] {
  type Event = { id?: string; status?: { type?: { completed?: boolean } }; competitions?: Array<{ competitors?: Competitor[] }> };
  return ((body as { events?: Event[] } | null)?.events ?? []).flatMap((e): PeriodRow[] => {
    const list = e.competitions?.[0]?.competitors, line = (side: string) => (list?.find((c) => c.homeAway === side)?.linescores ?? []).map((x) => Number(x.value ?? NaN));
    const h = line("home"), a = line("away");
    return e.id && e.status?.type?.completed && h.length >= 3 && h.length === a.length && [...h, ...a].every(Number.isInteger) ? [[e.id, h, a]] : [];
  });
}
