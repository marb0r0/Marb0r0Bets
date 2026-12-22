import assert from "node:assert/strict";
import test from "node:test";
import { findSharpMatch, nameSimilarity, readSharpOdds, sharpValues, type SharpMatch } from "./sharp-odds.ts";

const book = (key: string, home: string, away: string, prices: [number, number, number]) => ({
  key, markets: [{ key: "h2h", last_update: "2026-12-22T18:00:00Z", outcomes: [{ name: away, price: prices[2] }, { name: home, price: prices[0] }, { name: "Draw", price: prices[1] }] }],
});
const game = (home: string, away: string, books: unknown[], at = "2026-12-22T20:45:00Z") => ({ commence_time: at, home_team: home, away_team: away, bookmakers: books });

test("a Pinnacle sem margem é a referência e a Betclic só tem valor acima dela", () => {
  const [m] = readSharpOdds([game("Sporting Lisbon", "Estoril", [
    book("pinnacle", "Sporting Lisbon", "Estoril", [1.2, 7.5, 14]),
    book("betclic_fr", "Sporting Lisbon", "Estoril", [1.27, 6.2, 9.5]),
    book("matchbook", "Sporting Lisbon", "Estoril", [1.5, 4, 6]),
  ])]);
  assert.deepEqual(m.referencias, ["Pinnacle"]);
  assert.ok(Math.abs(m.justa.reduce((s, p) => s + p, 0) - 1) < 1e-4);
  assert.ok(m.justa[0] > 0.8 && m.justa[0] < 1 / 1.2);
  const values = sharpValues(m);
  assert.equal(values.length, 1);
  assert.equal(values[0].side, 0);
  assert.ok(values[0].ev > 0.02 && values[0].ev < 0.06);
});

test("sem casa de referência, com preços largos ou incompletos, não há comparação", () => {
  assert.deepEqual(readSharpOdds([game("A", "B", [book("betclic_fr", "A", "B", [2, 3, 4])])]), []);
  assert.deepEqual(readSharpOdds([game("A", "B", [book("matchbook", "A", "B", [1.5, 2, 3])])]), []);
  assert.deepEqual(readSharpOdds([game("A", "B", [{ key: "pinnacle", markets: [{ key: "h2h", outcomes: [{ name: "A", price: 2 }] }] }])]), []);
  assert.deepEqual(readSharpOdds({ message: "erro" }), []);
});

test("uma diferença absurda é erro de dados e não valor", () => {
  const m: SharpMatch = { inicio: "", casa: "", fora: "", referencias: [], justa: [0.5, 0.25, 0.25], betclic: [2.6, 3.5, 3.5], betclicEm: null };
  assert.deepEqual(sharpValues(m), []);
});

test("os nomes da ESPN e da The Odds API encontram-se sem trocar equipas", () => {
  const list = readSharpOdds([
    game("Sporting Lisbon", "Estoril", [book("pinnacle", "Sporting Lisbon", "Estoril", [1.2, 7.5, 14])]),
    game("SC Braga", "Académico Viseu", [book("pinnacle", "SC Braga", "Académico Viseu", [1.45, 4.9, 7])]),
    game("Manchester City", "Wolverhampton Wanderers", [book("pinnacle", "Manchester City", "Wolverhampton Wanderers", [1.3, 6, 10])]),
    game("Manchester United", "Newcastle United", [book("pinnacle", "Manchester United", "Newcastle United", [2, 3.8, 3.6])]),
  ]);
  const find = (home: string, away: string, kickoff = "2026-12-22T20:45Z") => findSharpMatch({ home, away, kickoff }, list)?.casa ?? null;
  assert.equal(find("Sporting CP", "Estoril"), "Sporting Lisbon");
  assert.equal(find("Braga", "Académico de Viseu"), "SC Braga");
  assert.equal(find("Manchester United", "Newcastle United"), "Manchester United");
  assert.equal(find("Manchester City", "Wolverhampton Wanderers"), "Manchester City");
  assert.equal(find("Porto", "Benfica"), null);
  assert.equal(find("Sporting CP", "Estoril", "2026-12-25T20:45Z"), null);
  assert.equal(nameSimilarity("FC Porto", "Porto"), 1);
});
