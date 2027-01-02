import assert from "node:assert/strict";
import test from "node:test";
import { cappedScore, councilLearn, councilValues, learnCouncil, newCalendar, newCouncil, publishCouncil, sportExperts } from "../src/lib/conselho-modalidades.ts";
import { gameShare, learnChances, logit, newTennis, publishTennis, TENNIS_EXPERTS, tennisLearn, tennisValues, tennisView, type ChanceRow } from "../src/lib/conselho-tenis.ts";
import { newVolley, publishVolley, VOLLEY_EXPERTS, volleyLearn, volleyValues, volleyView } from "../src/lib/conselho-voleibol.ts";
import { Calendar, TENNIS_PACE } from "./calendario.ts";
import { readSportRows } from "./recolher-modalidades.ts";

const DAY = 86_400_000, T0 = Date.UTC(2026, 9, 1);
const base = { home: 4.5, away: 4.5, mean: 9, edge: 0.2, sd: { margem: 4.4, total: 4.4 }, elo: { k: 4, home: 24 } };
function noise(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

test("o calendário dá mais valor a quem ganhou a equipas fortes", () => {
  const calendar = new Calendar(), notes = newCalendar();
  // Forte e Fraca ganham os dois jogos por 10; só que a Forte jogou com uma equipa que bate toda a gente.
  for (let i = 0; i < 6; i++) { calendar.add("campea", `outra${i}`, 90, 60, T0 + i * DAY); calendar.add(`outra${i}`, "ultima", 90, 60, T0 + i * DAY, true); }
  calendar.add("forte", "campea", 80, 70, T0 + 7 * DAY, true); calendar.add("fraca", "ultima", 80, 70, T0 + 7 * DAY, true);
  calendar.notes(T0 + 8 * DAY, notes);
  const value = (k: string) => notes.equipas[k][0] - notes.equipas[k][1];
  assert.ok(value("forte") > value("fraca") + 2, `${value("forte")} contra ${value("fraca")}`);
});

test("as notas do dia não conhecem os jogos desse dia", () => {
  const calendar = new Calendar(), notes = newCalendar();
  calendar.add("a", "b", 100, 80, T0); calendar.notes(T0 + DAY, notes);
  const before = JSON.stringify(notes);
  calendar.add("a", "b", 50, 120, T0 + DAY); calendar.notes(T0 + DAY + 3_600_000, notes);
  assert.equal(JSON.stringify(notes), before);
  calendar.notes(T0 + 2 * DAY, notes);
  assert.notEqual(JSON.stringify(notes), before);
});

test("um lançador melhor do que o habitual puxa pela equipa dele e baixa as corridas", () => {
  const state = newCouncil(), at = (id: string) => sportExperts("baseball").findIndex((e) => e.id === id), game = (i: number, ace: boolean) => ({ league: "mlb", at: T0 + i * DAY, home: "Ases", away: `Rival ${i % 5}`, titulares: [ace ? "1" : "2", `r${i}`] as const });
  for (let i = 0; i < 60; i++) { const ace = i % 5 === 0; councilLearn(state, { ...game(i, ace), hs: 4, as: ace ? 1 : 5, batidas: [8, ace ? 4 : 9] }, base); }
  const good = councilValues(state, game(61, true), base), usual = councilValues(state, game(61, false), base);
  assert.ok(good[at("titular")] > 0.5 && good[at("titular-t")] < -0.5);
  assert.ok(Math.abs(usual[at("titular")]) < good[at("titular")]);
  assert.equal(councilValues(state, { ...game(61, true), titulares: null }, base)[at("titular")], 0, "sem lançador anunciado não há correção");
  assert.ok(!sportExperts("hockey").some((e) => e.id.startsWith("titular")), "no hóquei o titular não se provou");
});

test("o que o calendário sabe só se publica quando está em uso", () => {
  const state = newCouncil(), index = sportExperts("basketball").findIndex((e) => e.id === "calendario"), next = noise(5);
  state.calendario = { media: 80, casa: 3, equipas: { a: [5, -2], b: [-1, 1] } };
  for (const [home, away] of [["A", "B"], ["B", "A"]]) councilLearn(state, { league: "nba", at: T0, home, away, hs: 90, as: 80 }, base);
  const width = councilValues(state, { league: "nba", at: T0 + DAY, home: "A", away: "B" }, base).length;
  const rows = Array.from({ length: 2000 }, () => { const x = new Array<number>(width).fill(0); x[index] = next() * 10 - 5; return { x, m: 0.5 * x[index] + next() * 8 - 4, t: next() * 8 - 4 }; });
  const on = learnCouncil(rows, "basketball").conselho;
  assert.equal(on.margem.ativo, true);
  assert.deepEqual(publishCouncil("basketball", on, state, base, 0).estado?.calendario?.equipas, { a: [5, -2], b: [-1, 1] });
  assert.equal(publishCouncil("basketball", learnCouncil([], "basketball").conselho, state, base, 0).estado, undefined);
});

test("linhas antigas, sem os especialistas novos, continuam a servir", () => {
  const next = noise(9), rows = Array.from({ length: 1500 }, () => { const x = Array.from({ length: 23 }, () => next() - 0.5); return { x, m: 6 * x[0] + next() * 4 - 2, t: next() * 4 - 2 }; });
  const { margem } = learnCouncil(rows, "basketball").conselho;
  assert.equal(margem.ativo, true);
  assert.ok(margem.pesos.every(Number.isFinite));
});

test("no voleibol a correção só vale com prova e com as duas equipas conhecidas", () => {
  const next = noise(3), rows: ChanceRow[] = Array.from({ length: 6000 }, () => { const x = VOLLEY_EXPERTS.map(() => next() * 4 - 2), z = next() * 3 - 1.5; return { x, base: z, y: next() < 1 / (1 + Math.exp(-(z + 0.5 * x[1]))) ? 1 : 0 }; });
  const { conselho } = learnChances(rows, VOLLEY_EXPERTS.length);
  assert.ok(conselho.ativo && Math.abs(conselho.pesos[1] - 0.5) < 0.12);
  const state = newVolley(), calendar = new Calendar();
  for (let i = 0; i < 20; i++) { const match = { at: T0 + i * DAY, home: "Leixões", away: "Esmoriz", hs: 3, as: i % 4 ? 0 : 2 }; volleyLearn(state, match); calendar.add("leixoes", "esmoriz", match.hs, match.as, match.at); }
  calendar.notes(T0 + 21 * DAY, state.calendario);
  const match = { at: T0 + 21 * DAY, home: "Leixões", away: "Esmoriz" }, data = publishVolley(conselho, { liga: state });
  assert.equal(volleyValues(state, match, 0.6).length, VOLLEY_EXPERTS.length);
  const view = volleyView(data, "liga", match, 0.6)!;
  assert.ok(view.p > 0.6);
  assert.ok(Math.abs(logit(view.p) - logit(0.6) - view.opinioes.reduce((s, o) => s + o.empurra, 0)) < 1e-9);
  assert.equal(volleyView(data, "liga", { ...match, away: "Desconhecida" }, 0.6), null);
  assert.equal(volleyView(data, "outra", match, 0.6), null);
  assert.equal(volleyView(publishVolley({ ...conselho, ativo: false }, { liga: state }), "liga", match, 0.6), null);
});

test("os lançadores do basebol ficam guardados com o resultado", () => {
  const side = (homeAway: string, displayName: string, score: string, id?: string, hits?: string) => ({ homeAway, score, team: { displayName }, ...(id ? { probables: [{ athlete: { id } }] } : {}), ...(hits ? { statistics: [{ abbreviation: "H", displayValue: hits }] } : {}) });
  const event = (id: string, competitors: object[]) => ({ id, date: "2026-07-01T23:00Z", season: { year: 2026, type: 2 }, status: { type: { completed: true, name: "STATUS_FINAL" } }, competitions: [{ competitors }] });
  const rows = readSportRows("mlb", { events: [event("1", [side("home", "Cubs", "2", "33950", "6"), side("away", "Pirates", "3", "41282", "7")]), event("2", [side("home", "Reds", "1"), side("away", "Brewers", "3", "5")])] });
  assert.deepEqual(rows.map((r) => r[10]), [{ l: ["33950", "41282"], b: [6, 7] }, undefined]);
});

test("uma goleada conta pouco mais do que uma vitória folgada, e o total não muda", () => {
  const [a, b] = cappedScore(110, 50, 11), [c, d] = cappedScore(83, 77, 11);
  assert.ok(a - b < 13.3 && a - b > 12 && Math.abs(a + b - 160) < 1e-9);
  assert.ok(c - d > 5 && c - d < 6);
  assert.ok(sportExperts("basketball").some((e) => e.id === "travado") && !sportExperts("rugby").some((e) => e.id === "travado"), "no râguebi não se provou");
});

test("homens e mulheres têm pesos próprios, e um ficheiro antigo serve aos dois", () => {
  const state = newTennis(), at = TENNIS_EXPERTS.findIndex((e) => e.id === "firme"), proof = (ativo: boolean, peso: number) => ({ ativo, n: 5000, ganho: 1, intervalo: [0.5, 1.5] as [number, number], pesos: TENNIS_EXPERTS.map((_, i) => (i === at ? peso : 0)) });
  for (let i = 0; i < 20; i++) tennisLearn(state, { at: T0 + i * DAY, home: "A", away: "B", tournament: "Estoril Open", won: i % 2 > 0 }, 0.5);
  const match = { at: T0 + 30 * DAY, home: "A", away: "B", tournament: "Estoril Open" }, both = publishTennis(proof(true, 0.5), state, 0, proof(true, -0.5)), onlyMen = publishTennis(proof(false, 0.5), state, 0, proof(true, -0.5));
  assert.ok(tennisView(both, match, 0.7, false)!.p > 0.7 && tennisView(both, match, 0.7, true)!.p < 0.7);
  assert.equal(tennisView(onlyMen, match, 0.7, false), null); assert.ok(tennisView(onlyMen, match, 0.7, true));
  assert.ok(tennisView(publishTennis(proof(true, 0.5), state, 0), match, 0.7, true)!.p > 0.7);
});

test("no ténis, quem ganha por muitos jogos vale mais do que quem ganha à justa", () => {
  const state = newTennis(), calendar = new Calendar(TENNIS_PACE), notes = state.jogos!.m.notas, at = TENNIS_EXPERTS.findIndex((e) => e.id === "jogos");
  for (let i = 0; i < 160; i++) {
    const strong = i % 2 === 0, when = T0 + i * DAY, jogos: [number, number] = strong ? [12, 2] : [13, 11], home = strong ? "Folgada" : "Justa", away = `Rival ${i % 7}`;
    calendar.notes(when, notes); tennisLearn(state, { at: when, home, away, tournament: "Estoril Open", won: true, sets: [2, 0], jogos }, 0.6);
    calendar.add(home.toLowerCase(), away.toLowerCase(), ...gameShare(jogos)!, when, true);
  }
  calendar.notes(T0 + 161 * DAY, notes);
  const match = { at: T0 + 161 * DAY, home: "Folgada", away: "Justa", tournament: "Estoril Open" };
  assert.ok(tennisValues(state, match, 0.5, false)[at] > 0.5);
  assert.equal(tennisValues(state, match, 0.5, true)[at], 0, "os homens têm notas próprias");
  assert.equal(gameShare([2, 1]), null, "um abandono no início não conta");
  const pesos = TENNIS_EXPERTS.map((_, i) => (i === at ? 0.8 : 0)), proof = { ativo: true, n: 5000, ganho: 1, intervalo: [0.5, 1.5] as [number, number], pesos }, data = publishTennis(proof, state, 0);
  assert.ok(data.estado?.jogos && tennisView(data, match, 0.5, false)!.p > 0.55);
  const old = { conselho: { ...proof, pesos: pesos.slice(0, at) }, estado: { jogadores: data.estado!.jogadores, pares: {} } };
  assert.equal(tennisView(old, match, 0.5, false)!.p, 0.5, "um ficheiro antigo, sem este especialista, continua a servir");
});
