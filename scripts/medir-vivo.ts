/**
 * Mede as apostas ao vivo em jogos já acabados, minuto a minuto, com o que se sabia antes de cada jogo.
 * Guarda os minutos dos golos (`minutos/`) e os pontos por período (`periodos/`) aos poucos, e publica `vivo-medida.json`,
 * que decide sozinho que tipos de aposta a app pode enviar em cada altura do jogo.
 */
import { resolveBinaryMarketOutcome } from "../src/lib/calibration.ts";
import { highChoices, liveChoices, longChoices } from "../src/lib/conversa.ts";
import { groupOfLeague, leaguesOf } from "../src/lib/ligas-modalidades.ts";
import { sportChoices, type SportMoment } from "../src/lib/conversa-outras.ts";
import { betOutcome } from "../src/lib/apostas-modalidades.ts";
import { bucketOf, LIVE_LEAGUES, type LiveMeasure, type MeasureCell } from "../src/lib/vivo-medida.ts";
import { isGoalSport, leadUnit, learnRhythm, learnScoreRhythm, learnShape, liveGrid, PLAIN_SHAPE, setGrid, type Rhythm, type RhythmSample, type ScoreRhythm, type ScoreSample } from "../src/lib/distribuicoes.ts";
import { parseMonth } from "../src/lib/espn-month.ts";
import { calculateLiveForecast, type MatchView } from "../src/lib/football.ts";
import type { PriceRow } from "../src/lib/market-strength.ts";
import { deviations, learnGame, MIN_TEAM_GAMES, newPointsModel, type PointsFile, type PointsLeague } from "../src/lib/pontos.ts";
import { readSetLines, type SportRow } from "./recolher-modalidades.ts";
import { ELO_START, runElo, tennisSurface, type EloFile, type EloGame, type EloParams } from "../src/lib/elo.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; pause: () => Promise<unknown>; leagues: string[]; budget?: number; fetcher?: typeof fetch };
/** Um jogo: início, casa, fora, golos e expulsões como [minuto, lado]. */
export type MinuteRow = [kickoff: string, home: string, away: string, goals: Array<[number, 0 | 1]>, reds: Array<[number, 0 | 1]>];
type PeriodRow = [id: string, home: number[], away: number[]];
/** Muda quando muda a conta, para se medir logo de novo. */
const EDITION = 9;
type State = { meses: Record<string, string>; medido?: string; v?: number };

/** Encontros por sets a medir: os mais recentes chegam e a conta de cada um é pesada. */
const RECENT = 5000;
export const MOMENTS = [20, 30, 45, 55, 65, 75] as const;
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
      const plain = calculateLiveForecast(footballAt(g.row, g.total, g.diff, minute, g.league));
      if (!plain) continue;
      const forecast = { ...plain, intervalo: minute === 45 };
      for (const c of liveChoices(forecast)) { const won = resolveBinaryMarketOutcome(c.market, g.final[0], g.final[1]); if (won !== null) { add(cells, `${bucketOf("football", minute)}|${c.group}`, c.probability, won); break; } }
      for (const c of liveChoices(forecast)) { const won = resolveBinaryMarketOutcome(c.market, g.final[0], g.final[1]); if (won !== null) add(cells, `tudo|${bucketOf("football", minute)}|${c.group}`, c.probability, won); }
      for (const c of [...highChoices(forecast), ...longChoices(forecast)]) { const won = resolveBinaryMarketOutcome(c.market, g.final[0], g.final[1]); if (won !== null) add(cells, `tudo|${bucketOf("football", minute)}|${c.group}`, c.probability, won); }
    }
  }
  return cells;
}

/**
 * Cada previsão só conhece os jogos anteriores. O ritmo que se usa a medir um jogo também só foi aprendido em jogos mais
 * antigos; o que se publica aprende com todos.
 */
export function measureSport(sport: SportMoment["sport"], league: string, rows: readonly SportRow[], periods: ReadonlyMap<string, PeriodRow>, count: number, params: { k: number; carry: number }, only: ReadonlySet<string> | null = null): { celulas: Record<string, MeasureCell>; ritmo: Rhythm | null; golos: ScoreRhythm | null } {
  const cells: Record<string, MeasureCell> = {}, model = newPointsModel(params.k, params.carry), past: Array<{ home: number; away: number; hs: number; as: number }> = [], samples: RhythmSample[] = [], scores: ScoreSample[] = [], byScore = isGoalSport(sport) || sport === "american-football", unit = leadUnit(sport), start = Math.floor(rows.length / 4);
  let shape = PLAIN_SHAPE, rhythm: Rhythm | null = null, pace: ScoreRhythm | null = null, learnedAt = 0;
  rows.forEach(([id, at, home, away, hs, as, season, extra], i) => {
    const mean = (model.ligas[league]?.media ?? 0) * 2, seen = learnGame(model, { league, at, home, away, hs, as, season, ...(extra === 1 ? { neutral: true } : {}) });
    if (!seen || seen.games < MIN_TEAM_GAMES) return;
    const own = periods.get(id), sd = deviations(model), pre = { margin: seen.home - seen.away, total: seen.home + seen.away };
    const usable = own && own[1].length >= count && own[2].length >= count ? own : null;
    const after = (done: number): [number, number] => { const sum = (list: number[]) => list.slice(0, done).reduce((s, v) => s + v, 0); return [sum(usable![1]), sum(usable![2])]; };
    if (byScore && scores.length - learnedAt >= 600) { pace = learnScoreRhythm(scores, unit); learnedAt = scores.length; }
    if (!byScore && samples.length - learnedAt >= (count === 2 ? 300 : 600)) { rhythm = learnRhythm(samples); learnedAt = samples.length; }
    if (usable && (!only || only.has(id)) && i >= start && past.length > 150 && (pace || rhythm)) for (let done = 1; done < count; done++) {
      const now = after(done), left = 1 - done / count;
      const view = liveGrid(sport, seen, { total: sd.total, margem: sd.margem }, now, left, { forma: shape, ritmo: rhythm ?? undefined, golos: pace ?? undefined });
      const moment = { sport, home, away, cells: view, mean: mean || pre.total };
      for (const high of [false, true]) sportChoices(moment, high).forEach((bet, order) => {
        const won = betOutcome(bet, { home, away, hs, as });
        if (won === null) return;
        const where = bucketOf(sport, (done / count) * 100);
        if (order === 0) add(cells, `${where}|${bet.group}`, bet.probability, won);
        add(cells, `tudo|${where}|${bet.group}`, bet.probability, won);
      });
    }
    if (usable && past.length > 60 && byScore) for (let done = 1; done < count; done++) { const now = after(done); scores.push({ left: 1 - done / count, lead: now[0] - now[1], pre: [seen.home, seen.away], rest: [hs - now[0], as - now[1]] }); }
    if (usable && past.length > 60 && !byScore) for (let done = 1; done < count; done++) { const now = after(done), left = 1 - done / count; samples.push({ left, lead: now[0] - now[1], pre, sd: { total: sd.total, margem: sd.margem }, rest: { margin: hs - as - (now[0] - now[1]), total: hs + as - now[0] - now[1] } }); }
    past.push({ home: seen.home, away: seen.away, hs, as });
    if (isGoalSport(sport) && past.length % 400 === 0) shape = learnShape(past);
  });
  return { celulas: cells, ritmo: byScore ? null : learnRhythm(samples), golos: byScore ? learnScoreRhythm(scores, unit) : null };
}

/** Ténis e voleibol: depois de cada set, com a hipótese que o Elo dava antes do encontro. */
export function measureSets(sport: "tennis" | "volleyball", league: string, rows: readonly SportRow[], periods: ReadonlyMap<string, PeriodRow>, shapes: PointsLeague["sets"], params: EloParams = ELO_START[league]): Record<string, MeasureCell> {
  const cells: Record<string, MeasureCell> = {}, tennis = sport === "tennis";
  const games = rows.map(([, at, home, away, homeScore, awayScore, season, extra]): EloGame => ({ at, home, away, homeScore, awayScore, season, ...(typeof extra === "string" ? { surface: tennisSurface(extra, at) } : extra ? { neutral: true } : {}) }));
  const seen = runElo(league, games, params).previsoes;
  rows.forEach((row, i) => {
    const [id, at, home, away] = row, before = seen[i], own = periods.get(id);
    if (!own || !before || before.matches < 15 || i < rows.length - RECENT) return;
    const won = own[1].map((h, k) => (h > own[2][k] ? 1 : 0)), hs = won.reduce<number>((s, w) => s + w, 0), as = won.length - hs, need = Math.max(hs, as) >= 3 ? 3 : 2;
    if (Math.max(hs, as) !== need || (!tennis && need !== 3)) return;
    const place = tennis && typeof row[7] === "string" ? tennisSurface(row[7], at) : "todos", shape = shapes?.[place] ?? shapes?.todos;
    if (!shape) return;
    for (let done = 1; done < won.length; done++) {
      const h = won.slice(0, done).reduce<number>((s, w) => s + w, 0), sum = (list: number[]) => list.slice(0, done).reduce((s, v) => s + v, 0);
      const grid = setGrid(tennis ? "tenis" : "voleibol", Math.min(0.97, Math.max(0.03, before.p)), need, shape, { sets: [h, done - h], inner: [sum(own[1]), sum(own[2])], current: [0, 0] });
      const where = bucketOf(sport, (done / (need * 2 - 1)) * 100);
      [false, true].forEach((high) => sportChoices({ sport, home, away, cells: grid, mean: 0, sets: need }, high).forEach((bet, order) => {
        const right = betOutcome(bet, { home, away, hs, as });
        if (right === null) return;
        if (order === 0) add(cells, `${where}|${bet.group}`, bet.probability, right);
        add(cells, `tudo|${where}|${bet.group}`, bet.probability, right);
      }));
    }
  });
  return cells;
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
  for (const s of LIVE_LEAGUES) {
    const rows = new Map(read<PeriodRow[]>(`periodos/${s.slug}.json`, []).map((r) => [r[0], r])), before = rows.size;
    for (let back = 0; back < s.meses; back++) {
      const when = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
      const body = await month(`${s.slug}:${when}`, `https://site.api.espn.com/apis/site/v2/sports/${s.path}/scoreboard?dates=${when.replace("-", "")}&limit=1000${s.extra ? `&${s.extra}` : ""}`);
      for (const row of s.sets ? readSetLines(s.slug, body) : readPeriods(body, s.periodos)) rows.set(row[0], row);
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
    const rhythms: Record<string, Pick<PointsLeague, "ritmo" | "golos">> = {};
    for (const s of LIVE_LEAGUES) {
      const periods = new Map(read<PeriodRow[]>(`periodos/${s.slug}.json`, []).map((r) => [r[0], r])), group = groupOfLeague(s.slug), points = read<{ ligas?: Record<string, PointsLeague> }>("pontos.json", {}).ligas?.[group];
      if (!points || periods.size < 200) continue;
      file.jogos[s.slug] = periods.size;
      if (s.sets) {
        const rows = [...read<SportRow[]>(`modalidades/${s.slug}.json`, [])].sort((a, b) => a[1] - b[1]);
        file.desportos[s.slug] = closed(measureSets(s.sport as "tennis" | "volleyball", s.slug, rows, periods, points.sets, read<EloFile | null>("elo.json", null)?.ligas[s.slug]?.parametros));
        continue;
      }
      // As equipas que se cruzam em várias provas aprendem com todas; só se medem os jogos desta.
      const rows = leaguesOf(group).flatMap((l) => read<SportRow[]>(`modalidades/${l.slug}.json`, [])).sort((a, b) => a[1] - b[1]);
      // Aprende-se com os parciais de todo o grupo; medem-se só os jogos desta prova.
      const together = new Map(leaguesOf(group).flatMap((l) => (l.slug === s.slug ? [...periods.values()] : read<PeriodRow[]>(`periodos/${l.slug}.json`, []))).map((r) => [r[0], r]));
      const pooled = s.sport === "rugby" ? rugbyHalves(together, rows) : together;
      const { celulas, ritmo, golos } = measureSport(s.sport, s.slug, rows, pooled, s.periodos, points, new Set(periods.keys()));
      file.desportos[s.slug] = closed(celulas);
      if (ritmo || golos) rhythms[group] = { ...(ritmo ? { ritmo } : {}), ...(golos ? { golos } : {}) };
    }
    const published = read<PointsFile | null>("pontos.json", null);
    if (published && Object.keys(rhythms).length) {
      for (const [id, own] of Object.entries(rhythms)) if (published.ligas[id]) published.ligas[id] = { ...published.ligas[id], ...own };
      write("pontos.json", published);
      log(`ritmo ao vivo: ${Object.entries(rhythms).map(([id, r]) => `${id} ${r.golos?.n ?? r.ritmo?.n} momentos`).join(", ")}`);
    }
    write("vivo-medida.json", file);
    state.medido = now.toISOString(); state.v = EDITION;
    log(`apostas ao vivo medidas: ${Object.entries(file.jogos).map(([k, n]) => `${k} ${n} jogos`).join(", ")}`);
  }
  write("minutos/estado.json", state);
}

/**
 * No râguebi a fonte ora dá os pontos de cada parte, ora o marcador ao intervalo e no fim, ora deixa a 1.ª parte a zeros.
 * Só ficam os jogos em que as partes batem certo com o resultado.
 */
export function rugbyHalves(rows: ReadonlyMap<string, PeriodRow>, results: readonly SportRow[]): Map<string, PeriodRow> {
  const out = new Map<string, PeriodRow>();
  for (const [id, , , , hs, as] of results) {
    const own = rows.get(id);
    if (!own || own[1].length !== 2 || own[1][0] + own[2][0] === 0) continue;
    if (own[1][0] + own[1][1] === hs && own[2][0] + own[2][1] === as) out.set(id, own);
    else if (own[1][1] === hs && own[2][1] === as && own[1][0] <= hs && own[2][0] <= as) out.set(id, [id, [own[1][0], hs - own[1][0]], [own[2][0], as - own[2][0]]]);
  }
  return out;
}

type Competitor = { homeAway?: string; linescores?: Array<{ value?: number }> };
export function readPeriods(body: unknown, least = 3): PeriodRow[] {
  type Event = { id?: string; status?: { type?: { completed?: boolean } }; competitions?: Array<{ competitors?: Competitor[] }> };
  return ((body as { events?: Event[] } | null)?.events ?? []).flatMap((e): PeriodRow[] => {
    const list = e.competitions?.[0]?.competitors, line = (side: string) => (list?.find((c) => c.homeAway === side)?.linescores ?? []).map((x) => Number(x.value ?? NaN));
    const h = line("home"), a = line("away");
    return e.id && e.status?.type?.completed && h.length >= least && h.length === a.length && [...h, ...a].every(Number.isInteger) ? [[e.id, h, a]] : [];
  });
}
