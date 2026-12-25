import assert from "node:assert/strict";
import test from "node:test";
import { betOutcome, buildSportTiers, setChance } from "./apostas-modalidades.ts";
import { pickSports, settleSportPick, toSavedSportPick, updateSportPicks } from "./escolhas-modalidades.ts";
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
  const tiers = buildSportTiers({ home: "Benfica", away: "FC Porto", unit: "pontos", pHome: 0.7, marginSd: 12, teamSd: 10, total: { mean: 160, sd: 16, over: true } });
  const all = Object.values(tiers).flat();
  assert.deepEqual([...new Set(all.map((b) => b.kind))].sort(), ["equipa", "handicap", "total", "vencedor"]);
  for (const bet of all) {
    assert.equal(betOutcome(bet, { home: "Benfica", away: "FC Porto", hs: 130, as: 90 }), true, bet.title);
    assert.equal(betOutcome(bet, { home: "Benfica", away: "FC Porto", hs: 50, as: 90 }), false, bet.title);
  }
  assert.equal(betOutcome({ market: "Handicap Benfica", selection: "Benfica não perde por 3 ou mais pontos" }, { home: "Benfica", away: "FC Porto", hs: 80, as: 82 }), true);
  assert.equal(betOutcome({ market: "Handicap Benfica", selection: "Benfica não perde por 3 ou mais pontos" }, { home: "Benfica", away: "FC Porto", hs: 80, as: 83 }), false);
  assert.equal(betOutcome({ market: "Sets Sinner", selection: "" }, { home: "Nadal", away: "Sinner", hs: 0, as: 2 }), true);
  assert.equal(betOutcome({ market: "Cantos", selection: "" }, { home: "A", away: "B", hs: 1, as: 0 }), null);
  const s = setChance(0.7, 2);
  assert.ok(Math.abs(s * s * (3 - 2 * s) - 0.7) < 1e-6);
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
