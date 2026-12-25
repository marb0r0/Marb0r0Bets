import assert from "node:assert/strict";
import test from "node:test";
import { collectPrices, impliedGoals, notePrices, readEspnOdds, walkPrices, type EspnOdds, type PriceState } from "../../scripts/mercado.ts";
import { blank, testMarket } from "../../scripts/aprender.ts";
import { applyHistoricalStrengthToMatch } from "./football.ts";
import { blendMarket, MarketRatings, MARKET_VERSION, marketFor, setMarketRatings, type MarketFile, type PriceRow } from "./market-strength.ts";
import type { MonthGame } from "./espn-month.ts";
import type { OpenGame } from "./open-leagues.ts";

const price = (decimal: number) => ({ moneyLine: { decimal } });
const totals = (line: string, over: number, under: number, draw: number) => ({ total: { american: line }, over: { decimal: over }, under: { decimal: under }, draw: { decimal: draw } });
const espn = (home: [number, number], away: [number, number], open: ReturnType<typeof totals>, close: ReturnType<typeof totals>): EspnOdds => ({
  homeTeamOdds: { open: price(home[0]), close: price(home[1]) }, awayTeamOdds: { open: price(away[0]), close: price(away[1]) }, open, close,
});

test("as notas aproximam-se do que as odds dizem e só respondem com as duas equipas conhecidas", () => {
  const ratings = new MarketRatings();
  assert.equal(ratings.read("A", "B"), null);
  for (let i = 0; i < 12; i++) { ratings.add("A", "B", 1.4, 3, null); ratings.add("B", "A", -0.8, 3, null); }
  const view = ratings.read("A", "B")!;
  assert.ok(Math.abs(view.gap - 1.4) < 0.25 && Math.abs(view.total - 3) < 0.2, JSON.stringify(view));
  assert.deepEqual(view.jogos, [24, 24]);
  assert.equal(ratings.read("A", "C"), null);
});

test("ganhar por mais do que a odd esperava sobe um pouco a nota", () => {
  const plain = new MarketRatings(), surprised = new MarketRatings();
  plain.add("A", "B", 0.3, 2.6, null);
  surprised.add("A", "B", 0.3, 2.6, { gap: 3, total: 5 });
  const lift = surprised.read("A", "B")!.gap - plain.read("A", "B")!.gap;
  assert.ok(lift > 0.05 && lift < 0.4, String(lift));
});

test("o fecho gravado com o jogo a decorrer é trocado pela abertura", () => {
  const fair = readEspnOdds(espn([2.05, 1.9], [3.45, 4.1], totals("2.5", 1.86, 1.76, 3.35), totals("2.5", 1.86, 1.86, 3.5)))!;
  assert.ok(fair.gap > 0.4 && fair.gap < 0.9 && fair.total! > 2.3 && fair.total! < 3, JSON.stringify(fair));
  const open = readEspnOdds(espn([2.05, 1.02], [3.45, 50], totals("2.5", 1.86, 1.86, 3.35), totals("4.5", 1.8, 1.9, 15)))!;
  assert.ok(open.gap < 0.7, JSON.stringify(open));
  // Bournemouth, dezembro de 2025: o fecho dos golos (5,5 e 3,8) nem é um mercado; fica o da abertura, linha 2,25.
  const mixed = readEspnOdds(espn([2, 2.2], [3.8, 3.35], totals("2.3", 1.66, 2.05, 3.3), totals("4.5", 5.5, 3.8, 3.4)))!;
  assert.ok(mixed.total! > 2.2 && mixed.total! < 3.1, JSON.stringify(mixed));
  assert.equal(readEspnOdds({}), null);
  assert.equal(impliedGoals({ home: 1.1, draw: 1.1, away: 1.1 }, null), null);
});

test("cada jogo só vê as odds anteriores, e os marcados para a mesma hora não se veem", () => {
  const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}T15:00Z`;
  const rows: PriceRow[] = [[day(1), "A", "B", 1, 2.8, 1], [day(8), "B", "A", -1, 2.8, 1], [day(8), "A", "C", 2, 3, 1], [day(20), "A", "B", 1, 2.8, 0]];
  const game = (kickoff: string, home: string, away: string) => ({ leagueId: "x.1", kickoff, home, away, homeGoals: 1, awayGoals: 0 });
  const { before, ratings, games } = walkPrices(rows, [game(day(1), "A", "B"), game(day(8), "B", "A"), game(day(8), "A", "C")]);
  assert.equal(before.has(`${day(1)}|A|B`), false);
  assert.deepEqual(before.get(`${day(8)}|B|A`)!.jogos, [1, 1]);
  assert.equal(before.has(`${day(8)}|A|C`), false);
  assert.equal(games, 4);
  assert.ok(ratings.read("A", "B")!.gap > 0.5);
});

const file = (ativa: boolean): MarketFile => {
  const t = { ativa, jogos: 0, antes: 0, depois: 0, de: 0, a: 0 };
  return { v: MARKET_VERSION, em: "2026-12-25T00:00:00Z", odds: 10, grupos: { campeonatos: t, novos: t }, ligas: { "por.1": { base: [0.3, 2.6], equipas: { Porto: [0.9, 0.1, 8], Tondela: [-0.6, 0, 8] } } } };
};
test("as notas só saem onde o teste as mantém em uso, e nunca nas taças", () => {
  setMarketRatings(file(true));
  assert.deepEqual(marketFor("por.1", "campeonatos", "Porto", "Tondela"), { gap: 1.8, total: 2.7, jogos: [8, 8] });
  assert.equal(marketFor("por.1", "tacas", "Porto", "Tondela"), null);
  assert.equal(marketFor("por.1", "campeonatos", "Porto", "constructor"), null);
  setMarketRatings(file(false));
  assert.equal(marketFor("por.1", "campeonatos", "Porto", "Tondela"), null);
  setMarketRatings(null);
});

test("a previsão usa as odds anteriores só enquanto o jogo não tem as suas", () => {
  const match = { ...blank("por.1", { home: "Porto", away: "Tondela", kickoff: "2026-12-30T20:00Z" }), season: { xg: [1.4, 1.2] as [number, number], base: [60, 12, 12] as [number, number, number] } };
  const mercado = { gap: 1.8, total: 2.9, jogos: [8, 8] as [number, number] };
  const plain = applyHistoricalStrengthToMatch(match, []), fed = applyHistoricalStrengthToMatch({ ...match, mercado }, []);
  assert.ok(fed.model.home > plain.model.home + 0.15);
  const odds = { home: 1.9, draw: 3.5, away: 4.1 };
  assert.deepEqual(applyHistoricalStrengthToMatch({ ...match, mercado, odds }, []), { ...applyHistoricalStrengthToMatch({ ...match, odds }, []), mercado });
  const [h, a] = blendMarket(1.4, 1.2, mercado);
  assert.ok(h > a && a > 0.1);
});

test("o teste próprio tira as notas de uso quando pioram a previsão", () => {
  const row = { at: 0, gap: 0.5, total: 2.6, raw: [], h: 2, a: 0 }, good = { ...row, gap: 1.2 }, bad = { ...row, gap: -1.2 };
  const many = (mixed: typeof row) => testMarket(Array.from({ length: 300 }, () => ({ row, mixed })));
  assert.equal(many(good).ativa, true);
  assert.equal(many(bad).ativa, false);
  assert.equal(testMarket([{ row, mixed: bad }]).ativa, true);
});

test("a recolha lê as odds dos jogos, não repete pedidos e desiste de campeonatos sem odds", async () => {
  const disk = new Map<string, unknown>(), read = <T>(name: string, fallback: T) => (disk.get(name) as T) ?? fallback, write = (name: string, value: unknown) => { disk.set(name, value); };
  const game = (leagueId: string, n: number) => ({ id: `${n}`, leagueId, kickoff: `2026-12-${String(n).padStart(2, "0")}T15:00Z`, home: `H${n}`, away: `A${n}`, homeGoals: 1, awayGoals: 0 }) as MonthGame;
  const recent = [game("por.1", 1), game("por.1", 2), ...Array.from({ length: 20 }, (_, i) => game("ind.1", i + 1))];
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    const ok = url.includes("/por.1/") && url.endsWith("/100");
    return ok ? new Response(JSON.stringify(espn([2, 1.9], [3.5, 4.1], totals("2.5", 1.9, 1.9, 3.4), totals("2.5", 1.9, 1.9, 3.5)))) : new Response("", { status: 404 });
  }) as unknown as typeof fetch;
  const state: PriceState = { meses: {}, semOdds: {} }, options = { read, write, leagues: ["por.1", "ind.1"], recent, state, now: Date.parse("2026-12-25T12:00Z"), budget: 200, log: () => {}, fetcher };
  await collectPrices(options);
  assert.equal((disk.get("mercado/por.1.json") as PriceRow[]).filter((r) => r[3] !== null && r[5] === 1).length, 2);
  assert.ok(state.semOdds["ind.1"]);
  assert.ok(state.meses["por.1:2026-10"]);
  asked.length = 0;
  await collectPrices(options);
  assert.equal(asked.length, 0);
});

test("um erro da ESPN não marca o jogo como lido", async () => {
  const disk = new Map<string, unknown>(), state: PriceState = { meses: {}, semOdds: {} };
  const recent = [{ id: "1", leagueId: "por.1", kickoff: "2026-12-20T15:00Z", home: "A", away: "B", homeGoals: 1, awayGoals: 0 } as MonthGame];
  await collectPrices({ read: (_n, fallback) => fallback, write: (n, v) => { disk.set(n, v); }, leagues: ["por.1"], recent, state, now: Date.parse("2026-12-25T12:00Z"), budget: 50, log: () => {}, fetcher: (async () => new Response("", { status: 503 })) as unknown as typeof fetch });
  assert.equal(disk.size, 0);
  assert.deepEqual(state.meses, {});
});

test("as odds vistas antes do jogo ficam guardadas até haver fecho", () => {
  const disk = new Map<string, unknown>([["mercado/por.1.json", [["2026-12-20T15:00Z", "A", "B", 0.7, 2.5, 1]] satisfies PriceRow[]]]);
  const io = { read: <T>(name: string, fallback: T) => (disk.get(name) as T) ?? fallback, write: (name: string, value: unknown) => { disk.set(name, value); }, now: Date.parse("2026-12-25T12:00Z") };
  const match = (kickoff: string) => ({ ...blank("por.1", { home: "A", away: "B", kickoff }), odds: { home: 1.9, draw: 3.5, away: 4.1 }, marketTotal: null });
  const open: OpenGame[] = [{ id: "x", liga: "tha.1", inicio: "2026-12-30T11:00:00.000Z", casa: "C", fora: "D", formaCasa: "", formaFora: "", odds: [2, 3.4, 3.6], casas: 4, golos: [1.9, 1.9] }];
  assert.equal(notePrices({ ...io, games: [match("2026-12-20T15:00Z"), match("2026-12-27T15:00Z")], open }), 2);
  assert.equal((disk.get("mercado/por.1.json") as PriceRow[])[0][3], 0.7);
  assert.equal((disk.get("mercado/tha.1.json") as PriceRow[])[0][5], 0);
  assert.equal(notePrices({ ...io, games: [match("2026-12-27T15:00Z")], open }), 0);
});
