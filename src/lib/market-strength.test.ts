import assert from "node:assert/strict";
import test from "node:test";
import { collectPrices, impliedGoals, notePrices, readEspnOdds, type EspnOdds, type PriceState } from "../../scripts/mercado.ts";
import { blank, learnCouncil, testMarket } from "../../scripts/aprender.ts";
import { applyHistoricalStrengthToMatch } from "./football.ts";
import { blendMarket, MarketRatings, MARKET_VERSION, marketFor, setMarketRatings, type MarketFile, type PriceRow } from "./market-strength.ts";
import type { MonthGame } from "./espn-month.ts";
import type { OpenGame } from "./open-leagues.ts";

const price = (decimal: number) => ({ moneyLine: { decimal } });
const totals = (line: string, over: number, under: number, draw: number) => ({ total: { american: line }, over: { decimal: over }, under: { decimal: under }, draw: { decimal: draw } });
const espn = (home: [number, number], away: [number, number], open: ReturnType<typeof totals>, close: ReturnType<typeof totals>): EspnOdds => ({
  homeTeamOdds: { open: price(home[0]), close: price(home[1]) }, awayTeamOdds: { open: price(away[0]), close: price(away[1]) }, open, close,
});

test("o desvio aproxima-se do que as odds dizem a mais do que o modelo", () => {
  const ratings = new MarketRatings(), model = { gap: 0.4, total: 2.6 };
  assert.equal(ratings.read("A", "B"), null);
  ratings.add("A", "B", { gap: 1, total: null }, model);
  const first = ratings.read("A", "B")!;
  // Uma odd só já conta, mas não de uma vez.
  assert.ok(first.gap > 0.2 && first.gap < 0.4 && first.total === 0, JSON.stringify(first));
  for (let i = 0; i < 25; i++) ratings.add("A", "B", { gap: 1, total: 3 }, model);
  const view = ratings.read("A", "B")!;
  assert.ok(Math.abs(view.gap - 0.6) < 0.03 && Math.abs(view.total - 0.4) < 0.05, JSON.stringify(view));
  assert.deepEqual(view.jogos, [26, 26]);
  assert.equal(ratings.read("A", "C"), null);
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

test("a aprendizagem só usa odds de jogos anteriores e conta também as dos próximos", () => {
  const teams = ["A", "B", "C", "D"], start = Date.parse("2026-08-01T15:00Z"), games = Array.from({ length: 60 }, (_, i) => {
    const home = teams[i % 4], away = teams[(i + 1 + (i >> 2) % 3) % 4];
    return { leagueId: "por.1", kickoff: new Date(start + i * 2 * 86_400_000).toISOString(), home, away, homeGoals: (i * 7) % 3, awayGoals: (i * 5) % 3 };
  });
  const row = (g: (typeof games)[number], gap: number): PriceRow => [g.kickoff, g.home, g.away, gap, 2.7, 1];
  const run = (rows: PriceRow[]) => learnCouncil({ leagues: new Map([["por.1", games]]), open: new Set(), eloBefore: () => null, prices: () => rows, before: null, now: "2026-12-25T00:00:00.000Z" });
  assert.deepEqual(run([]).ratings, {});
  const last = run([row(games[59], 3)]);
  assert.equal(last.odds, 1);
  // A odd do próprio jogo não entra na previsão dele.
  assert.equal(last.market.campeonatos.jogos, 0);
  const next: PriceRow = ["2026-12-28T20:00Z", "A", "B", 2.5, 3, 0];
  assert.ok(run([next]).ratings["por.1"].equipas.A[0] > 0.2);
});

const file = (ativa: boolean): MarketFile => {
  const t = { ativa, jogos: 0, antes: 0, depois: 0, de: 0, a: 0 };
  return { v: MARKET_VERSION, em: "2026-12-25T00:00:00Z", odds: 10, grupos: { campeonatos: t, novos: t }, ligas: { "por.1": { base: [0.1, 0], equipas: { Porto: [0.3, 0.1, 8], Tondela: [-0.2, 0, 8] } } } };
};
test("os desvios só saem onde o teste as mantém em uso, e nunca nas taças", () => {
  setMarketRatings(file(true));
  assert.deepEqual(marketFor("por.1", "campeonatos", "Porto", "Tondela"), { gap: 0.6, total: 0.1, jogos: [8, 8] });
  assert.equal(marketFor("por.1", "tacas", "Porto", "Tondela"), null);
  assert.equal(marketFor("por.1", "campeonatos", "Porto", "constructor"), null);
  setMarketRatings(file(false));
  assert.equal(marketFor("por.1", "campeonatos", "Porto", "Tondela"), null);
  setMarketRatings(null);
});

test("a previsão usa as odds anteriores só enquanto o jogo não tem as suas", () => {
  const match = { ...blank("por.1", { home: "Porto", away: "Tondela", kickoff: "2026-12-30T20:00Z" }), season: { xg: [1.4, 1.2] as [number, number], base: [60, 12, 12] as [number, number, number] } };
  const mercado = { gap: 0.9, total: 0.2, jogos: [8, 8] as [number, number] };
  const plain = applyHistoricalStrengthToMatch(match, []), fed = applyHistoricalStrengthToMatch({ ...match, mercado }, []);
  assert.ok(fed.model.home > plain.model.home + 0.1);
  const odds = { home: 1.9, draw: 3.5, away: 4.1 };
  assert.deepEqual(applyHistoricalStrengthToMatch({ ...match, mercado, odds }, []), { ...applyHistoricalStrengthToMatch({ ...match, odds }, []), mercado });
  const [h, a] = blendMarket(1.4, 1.2, mercado);
  assert.ok(h > a && a > 0.1);
});

test("o teste próprio tira as odds de uso quando pioram a previsão", () => {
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
