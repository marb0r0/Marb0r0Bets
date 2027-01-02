import assert from "node:assert/strict";
import test from "node:test";
import { betsOfGame, followBet, updateDayBets } from "./apostas-dia.ts";
import type { SportTierBet } from "./apostas-modalidades.ts";
import { periodOf, periods, spanKey, spanRange, sportsIn, updateCounts } from "./contagem.ts";
import type { SavedPick } from "./day-picks.ts";
import { liveGoals, livePoints, PLAIN_SHAPE, setGrid, type Cell } from "./distribuicoes.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";

const NOW = Date.parse("2026-12-25T18:00:00Z");
const event = (extra: Partial<MultiSportEvent> = {}): MultiSportEvent => ({ id: "1", sport: "basketball", competition: "NBA", espnSlug: "nba", home: "Lakers", away: "Celtics", start: "2026-12-25T20:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null, odds: null, analysis: null, ...extra });
const bet = (market: string, title: string): SportTierBet => ({ id: title, kind: "vencedor", market, title, selection: title, probability: 0.8, fairOdds: 1.25, bookOdds: null });
const follow = (market: string, selection: string, e: MultiSportEvent, cells: Cell[]) => followBet({ market, selection }, e, cells);

test("as apostas de um jogo ficam fechadas quando ele começa", () => {
  const tiers = (name: string) => () => ({ cautelosas: [bet(`Vencedor · ${name}`, `${name} vence`)], normais: [], arriscadas: [] });
  const first = updateDayBets(null, [event()], tiers("Lakers"), NOW), later = updateDayBets(first, [event()], tiers("Celtics"), NOW + 60_000);
  assert.deepEqual(betsOfGame(later, "1").map((b) => [b.tier, b.selection, b.title]), [["cautelosas", "Celtics", "Celtics vence"]]);
  const started = updateDayBets(later, [event({ phase: "in" }), event({ id: "2", start: "2026-12-25T10:00:00Z" })], tiers("Lakers"), NOW + 3 * 3_600_000);
  assert.deepEqual([betsOfGame(started, "1")[0].selection, betsOfGame(started, "2").length], ["Celtics", 0]);
  assert.deepEqual(Object.keys(updateDayBets(started, [], tiers("x"), NOW + 60 * 3_600_000).jogos), []);
  assert.deepEqual(betsOfGame(null, "1"), []);
});

test("durante o jogo cada aposta diz se já está decidida ou a que hipótese vai", () => {
  const live = event({ phase: "in", homeScore: "90", awayScore: "70" }), cells = livePoints({ margin: 2, total: 220 }, { total: 18, margem: 13 }, [90, 70], 0.25);
  assert.ok(Math.abs(cells.reduce((s, c) => s + c.p, 0) - 1) < 1e-6 && cells.every((c) => c.h >= 90 && c.a >= 70 && c.h !== c.a));
  assert.deepEqual(follow("Mais de 159,5", "Mais de 159,5 pontos", live, cells), { state: "ganha" });
  assert.deepEqual(follow("Menos de 159,5", "Menos de 159,5 pontos", live, cells), { state: "perdida" });
  assert.deepEqual(follow("Pontos Lakers", "Lakers marca no máximo 88 pontos", live, cells), { state: "perdida" });
  assert.deepEqual(follow("Vence e total · Lakers", "Lakers vence e há menos de 150,5 pontos", live, cells), { state: "perdida" });
  const win = follow("Vencedor · Lakers", "Lakers", live, cells), loses = follow("Vencedor · Celtics", "Celtics", live, cells);
  assert.ok(win?.state === "aberta" && win.probability > 0.97, "a ganhar por muito, mas ainda não acabou");
  assert.ok(loses?.state === "aberta" && loses.probability < 0.03);
  const half = follow("Mais de 214,5", "", live, cells);
  assert.ok(half?.state === "aberta" && half.probability > 0.4 && half.probability < 0.65);
  assert.equal(follow("Cantos", "", live, cells), null);
  const over = event({ phase: "post", homeScore: "100", awayScore: "98" }), end = [{ h: 100, a: 98, p: 1 }];
  assert.deepEqual([follow("Vencedor · Lakers", "Lakers", over, end)?.state, follow("Handicap Lakers", "Lakers vence por 5 ou mais pontos", over, end)?.state], ["ganha", "perdida"]);
});

test("golos e sets contam a partir do marcador de agora", () => {
  const goals = liveGoals(3, 3, PLAIN_SHAPE, [2, 1], 1 / 3), ahead = goals.reduce((s, c) => s + (c.h > c.a ? c.p : 0), 0);
  assert.ok(goals.every((c) => c.h >= 2 && c.a >= 1 && c.h !== c.a) && ahead > 0.7 && ahead < 0.9);
  const shape = { nivel: 0.8, dia: 0.4 }, won = (cells: Cell[]) => cells.reduce((s, c) => s + (c.sh! > c.sa! ? c.p : 0), 0);
  const start = won(setGrid("tenis", 0.5, 2, shape)), up = setGrid("tenis", 0.5, 2, shape, { sets: [1, 0], inner: [6, 4], current: [3, 1] });
  assert.ok(Math.abs(start - 0.5) < 0.01 && won(up) > 0.8);
  assert.ok(up.every((c) => c.h >= 9 && c.a >= 5 && Math.max(c.sh!, c.sa!) === 2));
  const tennis = event({ sport: "tennis", phase: "in", homeScore: "1", awayScore: "0" });
  assert.deepEqual(follow("Set Lakers", "Lakers ganha pelo menos um set", tennis, up), { state: "ganha" });
  assert.equal(follow("Sets Celtics", "Celtics vence sem perder sets", tennis, up)?.state, "perdida");
  assert.deepEqual(follow("Parciais · Mais de 12,5", "", tennis, up), { state: "ganha" });
  assert.equal(follow("Parciais · Mais de 22,5", "", tennis, up)?.state, "aberta");
  const volley = setGrid("voleibol", 0.5, 3, { nivel: 1, dia: 0.1 }, { sets: [2, 0], inner: [50, 40], current: [20, 10] });
  assert.ok(won(volley) > 0.97 && volley.every((c) => c.h >= 60));
});

const pick = (day: string, won?: boolean): SavedPick => ({ day, tier: "normais", matchId: day, match: "", kickoff: `${day}T12:00:00Z`, market: "1", title: "", probability: 0.7, odds: 1.4, ...(won === undefined ? {} : { won }) });
test("a contagem junta por dia, semana, mês e ano e não perde os dias antigos", () => {
  const old = updateCounts(null, [pick("2026-10-01", true), pick("2026-10-01", false)], [], Date.parse("2026-10-02T12:00:00Z"));
  const now = updateCounts(old, [pick("2026-12-25", true), pick("2026-12-25", false), pick("2026-12-26")], [pick("2026-12-25", true)], NOW);
  assert.deepEqual({ ...now.dias["2026-10-01"], g: undefined, gd: undefined }, { f: [2, 1, 1, 1.4], g: undefined, gd: undefined, d: { football: [2, 1, 1, 1.4] } });
  assert.equal(now.dias["2026-10-01"].g?.f?.[0], 2, "o lucro conta as mesmas apostas");
  // Um dia que já só está a meio no registo fica como estava.
  assert.deepEqual(updateCounts(now, [pick("2026-10-01", true)], [], NOW).dias["2026-10-01"], now.dias["2026-10-01"]);
  const of = (span: "dia" | "semana" | "mes" | "ano", sport: "tudo" | "f" | "m" = "tudo") => periods(now, span, sport, "2026-12-25").map((p) => [p.label, p.launched, p.won, p.lost, p.open]);
  assert.deepEqual(of("dia"), [["Dia 26/12, por jogar", 1, 0, 0, 1], ["Hoje", 3, 2, 1, 0], ["Dia 1/10", 2, 1, 1, 0]]);
  assert.deepEqual(of("semana"), [["Esta semana", 4, 2, 1, 1], ["28/9 a 4/10", 2, 1, 1, 0]]);
  assert.deepEqual(of("mes"), [["Este mês", 4, 2, 1, 1], ["outubro de 2026", 2, 1, 1, 0]]);
  assert.deepEqual(of("ano", "m"), [["Este ano", 1, 1, 0, 0]]);
  assert.equal(spanKey("2026-12-27", "semana"), "2026-12-21");
  assert.deepEqual(periods(null, "dia", "tudo", "2026-12-25").map((p) => p.launched), [0]);
});

test("a contagem diz quantas se esperava acertar e soma o mesmo por tipo e por desporto", () => {
  const day = "2026-12-25", legs = { day, pernas: [{ probability: 0.8 }, { probability: 0.5 }, { probability: 0.9, nula: true }] };
  const file = updateCounts(null, [pick(day, true), pick(day, false), pick(day)], [{ ...pick(day, true), sport: "basketball" }], NOW, 60, [], [{ ...legs, won: false }]);
  const all = periodOf(file, "dia", day, "tudo", day), parts = (["f", "m", "v", "e", "x"] as const).map((id) => periodOf(file, "dia", day, id, day)), sports = [...sportsIn(file, "dia", day, "d"), periodOf(file, "dia", day, "x", day)];
  assert.deepEqual([all.launched, all.won, all.lost, all.open, Number(all.expected?.toFixed(3))], [5, 2, 2, 1, 2.5]);
  for (const key of ["launched", "won", "lost", "open"] as const) for (const rows of [parts, sports]) assert.equal(rows.reduce((s, r) => s + r[key], 0), all[key], key);
  // Uma contagem antiga não tem o previsto: fica por dizer, não a zero.
  assert.equal(periodOf({ em: "", dias: { [day]: { f: [2, 1, 1] } } }, "sempre", "sempre", "tudo", day).expected, null);
  assert.deepEqual([spanRange("2026-12-21", "semana"), spanRange("2026-02", "mes")], [["2026-12-21", "2026-12-27"], ["2026-02-01", "2026-02-28"]]);
});
