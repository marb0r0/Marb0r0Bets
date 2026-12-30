import assert from "node:assert/strict";
import test from "node:test";
import { betOutcome, buildSportTiers, innerTotals } from "./apostas-modalidades.ts";
import { goalGrid, gridView, learnSetShape, learnShape, normalView, PLAIN_SHAPE, setGrid } from "./distribuicoes.ts";
import { pickSports, pickWideSports, settleSportPick, toSavedSportPick, updateSportPicks } from "./escolhas-modalidades.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { forecastPoints, learnGame, newPointsModel, pointsView, publishModel, setPoints, teamForm, type PointsGame } from "./pontos.ts";
import { mulberry32 } from "./prng.ts";

const NOW = Date.parse("2026-12-25T10:00:00Z"), DAY = 86_400_000;
const rand = mulberry32(7);
const TEAMS = ["Forte", "Médio", "Fraco", "Igual"], EDGE: Record<string, number> = { Forte: 6, "Médio": 0, Fraco: -6, Igual: 0 };
const games: PointsGame[] = Array.from({ length: 600 }, (_, i) => {
  const home = TEAMS[i % 4], away = TEAMS[(i + 1 + (i % 3)) % 4], noise = () => (rand() + rand() + rand() - 1.5) * 14;
  return { league: "euroleague", at: NOW - (600 - i) * DAY / 4, home, away, hs: Math.round(82 + EDGE[home] + noise()), as: Math.round(78 + EDGE[away] + noise()), season: "2027" };
}).filter((g) => g.home !== g.away && g.hs !== g.as);

test("aprende o ataque, a defesa e a vantagem de jogar em casa sem ver o futuro", () => {
  const model = newPointsModel(0.05, 0.5);
  assert.equal(learnGame(model, games[0])!.games, 0);
  for (const g of games.slice(1)) learnGame(model, g);
  const strong = forecastPoints(model, "euroleague", "Forte", "Fraco")!, weak = forecastPoints(model, "euroleague", "Fraco", "Forte")!;
  assert.ok(strong.home - strong.away > 10 && strong.home > weak.home + 6);
  assert.ok(model.casa > 2 && model.casa < 6.5);
  assert.equal(forecastPoints(model, "euroleague", "Forte", "Ninguém"), null);
  const file = publishModel(model, {}, 0);
  setPoints({ em: "", ligas: { basquete: file } });
  assert.ok(pointsView("euroleague", "Forte", "Fraco"));
  assert.equal(pointsView("liga-desconhecida", "Forte", "Fraco"), null);
  assert.equal(teamForm("euroleague", "Forte")?.forma.length, 5);
  setPoints(null);
});

test("cada aposta lê-se de volta e fecha com o resultado certo", () => {
  const tiers = buildSportTiers({ home: "Benfica", away: "FC Porto", unit: "pontos", pHome: 0.7, view: normalView(0.7, 160, { total: 16, margin: 12, team: 10 }), over: true });
  const all = Object.values(tiers).flat();
  assert.deepEqual([...new Set(all.map((b) => b.kind))].sort(), ["handicap", "limite", "mais", "marca", "menos", "protecao", "vence-mais", "vence-menos", "vencedor"]);
  // Vitória larga com muitos pontos, e derrota larga com poucos: cada tipo tem de dar o resultado certo.
  const wins = { big: ["vencedor", "handicap", "mais", "marca", "vence-mais"], small: ["menos", "limite", "protecao"] };
  for (const bet of all) {
    assert.equal(betOutcome(bet, { home: "Benfica", away: "FC Porto", hs: 150, as: 105 }), wins.big.includes(bet.kind), bet.title);
    assert.equal(betOutcome(bet, { home: "Benfica", away: "FC Porto", hs: 20, as: 45 }), wins.small.includes(bet.kind), bet.title);
  }
  for (const list of Object.values(tiers)) assert.ok(list.length >= 4);
  assert.equal(betOutcome({ market: "Handicap Benfica", selection: "Benfica não perde por 3 ou mais pontos" }, { home: "Benfica", away: "FC Porto", hs: 80, as: 82 }), true);
  assert.equal(betOutcome({ market: "Handicap Benfica", selection: "Benfica não perde por 3 ou mais pontos" }, { home: "Benfica", away: "FC Porto", hs: 80, as: 83 }), false);
  assert.equal(betOutcome({ market: "Sets Sinner", selection: "" }, { home: "Nadal", away: "Sinner", hs: 0, as: 2 }), true);
  assert.equal(betOutcome({ market: "Cantos", selection: "" }, { home: "A", away: "B", hs: 1, as: 0 }), null);
});

test("cada resultado possível soma um e respeita a hipótese de vitória", () => {
  const sum = (cells: Array<{ p: number }>) => cells.reduce((s, c) => s + c.p, 0);
  const goals = goalGrid(3.2, 2.9, { ...PLAIN_SHAPE, empate: 0.3 }, 0.6), won = goals.reduce((s, c) => s + (c.h > c.a ? c.p : 0), 0), lost = goals.reduce((s, c) => s + (c.h < c.a ? c.p : 0), 0);
  assert.ok(Math.abs(sum(goals) - 1) < 1e-6 && Math.abs(won / (won + lost) - 0.6) < 1e-6);
  assert.ok(Math.abs(gridView(goals).mean.total - 6.1) < 0.25);
  for (const [sport, toWin, low, high] of [["tenis", 2, 18, 27], ["voleibol", 3, 140, 190]] as const) {
    const cells = setGrid(sport, 0.7, toWin, sport === "tenis" ? { nivel: 0.8, dia: 0.4 } : { nivel: 0, dia: 0.1 }), view = gridView(cells);
    assert.ok(Math.abs(sum(cells) - 1) < 1e-6);
    assert.ok(Math.abs(cells.reduce((s, c) => s + (c.sh! > c.sa! ? c.p : 0), 0) - 0.7) < 0.01);
    assert.ok(view.mean.total > low && view.mean.total < high);
    assert.ok(cells.every((c) => Math.max(c.sh!, c.sa!) === toWin));
  }
});

test("a forma dos resultados recupera-se dos jogos", () => {
  const cells = goalGrid(3, 3, { espalha: 0, empate: 0.5, margens: PLAIN_SHAPE.margens }), games: Array<{ home: number; away: number; hs: number; as: number }> = [];
  for (const c of cells) for (let i = 0; i < Math.round(c.p * 4000); i++) games.push({ home: 3, away: 3, hs: c.h, as: c.a });
  const shape = learnShape(games);
  assert.ok(Math.abs(shape.empate - 0.5) < 0.05 && shape.espalha < 0.05 && shape.margens.slice(0, 5).every((m) => Math.abs(m - 1) < 0.12), JSON.stringify(shape));
  const truth = { nivel: 0.75, dia: 0.36 }, samples = setGrid("tenis", 0.65, 2, truth).flatMap((c) => Array.from({ length: Math.round(c.p * 3000) }, () => ({ p: 0.65, toWin: 2 as const, straight: Math.min(c.sh!, c.sa!) === 0, total: c.h + c.a })));
  const learnt = learnSetShape("tenis", samples)!;
  assert.ok(Math.abs(learnt.nivel - truth.nivel) < 0.03 && Math.abs(learnt.dia - truth.dia) < 0.13, JSON.stringify(learnt));
  assert.equal(learnSetShape("tenis", samples.slice(0, 20)), null);
});

test("no ténis os jogos fecham com os jogos e quem vence com os sets", () => {
  const cells = setGrid("tenis", 0.7, 2, { nivel: 0.8, dia: 0.4 });
  const all = Object.values(buildSportTiers({ home: "Borges", away: "Faria", unit: "jogos", pHome: 0.7, view: gridView(cells), over: false, sets: { toWin: 2, cells } })).flat();
  const at = (kind: string) => all.filter((b) => b.kind === kind);
  // Ganhou 2-1 em sets com menos jogos do que o adversário.
  const game = { home: "Borges", away: "Faria", hs: 2, as: 1, parciais: [15, 16] as [number, number] };
  assert.ok(at("vencedor").every((b) => betOutcome(b, game) === true) && at("sets-menos").every((b) => betOutcome(b, game) === false));
  assert.ok(at("j-mais").length && at("j-mais").every((b) => betOutcome(b, game) === (31 > Number(/ ([\d,]+)$/.exec(b.market)![1].replace(",", ".")))));
  assert.ok(at("j-handicap").filter((b) => / vence por /.test(b.title)).every((b) => betOutcome(b, game) === false));
  assert.ok(all.filter((b) => b.kind.startsWith("j-")).every((b) => betOutcome(b, { ...game, parciais: null }) === null));
  assert.deepEqual(innerTotals({ sport: "tennis", homeScore: "2", awayScore: "1", linescores: { home: ["6", "3", "6"], away: ["4", "6", "2"] } }), [15, 12]);
  assert.equal(innerTotals({ sport: "tennis", homeScore: "2", awayScore: "0", detail: "Retired", linescores: { home: ["6", "3"], away: ["4", "1"] } }), null);
  assert.equal(innerTotals({ sport: "basketball", homeScore: "2", awayScore: "0", linescores: { home: ["1"], away: ["1"] } }), null);
});

const event = (id: string, extra: Partial<MultiSportEvent> = {}): MultiSportEvent => ({
  id, sport: "basketball", competition: "EuroLiga", leagueKey: "euroleague", home: "Forte", away: "Fraco", start: "2026-12-25T19:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null, odds: null, analysis: null, ...extra,
});
test("as escolhas gravadas não mudam, fecham com o resultado e um jogo adiado sai", () => {
  const model = newPointsModel(0.05, 0.5);
  for (const g of games) learnGame(model, g);
  setPoints({ em: "", ligas: { basquete: publishModel(model, {}, 0) } });
  const board = Array.from({ length: 6 }, (_, i) => event(`j${i}`));
  const first = updateSportPicks([], board, "2026-12-25", { now: NOW, keepDays: 60, board });
  assert.ok(!first.some((p) => p.mais), "sem prova nesse campeonato não sai mais nenhuma");
  for (const tier of ["cautelosas", "normais", "arriscadas"]) {
    const own = first.filter((p) => p.tier === tier);
    assert.equal(new Set(own.map((p) => p.matchId)).size, own.length, "um jogo só aparece uma vez em cada nível");
    assert.ok(own.length >= 3);
  }
  const again = updateSportPicks(first, board.map((e) => ({ ...e, home: "Fraco", away: "Forte" })), "2026-12-25", { now: NOW + 3_600_000, keepDays: 60, board });
  assert.deepEqual(again.slice(0, first.length), first);
  const later = updateSportPicks(first, [event("j0", { phase: "post", homeScore: "120", awayScore: "60" }), event("j1", { phase: "post", detail: "Adiado" })], "2026-12-26", { now: NOW + DAY, keepDays: 60, board: null });
  assert.ok(later.filter((p) => p.matchId === "j0").every((p) => p.won !== undefined && p.score === "120–60"));
  assert.ok(!later.some((p) => p.matchId === "j1"));
  assert.equal(pickSports([event("tarde", { start: "2026-12-25T10:05:00Z" })], { now: NOW }).cautelosas.length, 0, "nada em cima da hora");
  const tennis = toSavedSportPick({ event: event("t", { sport: "tennis" }), tier: "normais", bet: { id: "1", kind: "vencedor", market: "Vencedor · Forte", title: "", selection: "Forte", probability: 0.7, fairOdds: 1.43, bookOdds: null } }, "2026-12-25");
  assert.equal(settleSportPick(tennis, event("t", { sport: "tennis", phase: "post", homeScore: "1", awayScore: "0" })).won, undefined, "uma desistência não conta");
  setPoints(null);
});

test("mais jogos: nas outras modalidades só entram tipos provados nesse campeonato, um por jogo", () => {
  const model = newPointsModel(0.05, 0.5);
  for (const g of games) learnGame(model, g);
  const cells = (certo: number) => Object.fromEntries(["vencedor", "handicap", "mais", "menos", "marca", "limite", "vence-mais", "vence-menos"].flatMap((k) => ["normais", "arriscadas"].map((t) => [`${k} ${t}`, { n: 900, previsto: 0.57, certo }])));
  const at = (certo: number) => { const own = publishModel(model, {}, 0); setPoints({ em: "", ligas: { basquete: { ...own, medido: cells(certo) } } }); return pickWideSports(Array.from({ length: 9 }, (_, i) => event(`w${i}`)), { now: NOW, taken: [{ matchId: "w0" }] }); };
  const good = at(0.57);
  assert.ok(good.length > 0 && good.length <= 6 && good.every((p) => p.mais && p.event.id !== "w0" && (p.bet.bookOdds ?? p.bet.fairOdds) >= 1.495));
  assert.equal(new Set(good.map((p) => p.event.id)).size, good.length);
  assert.equal(at(0.52).length, 0);
});
