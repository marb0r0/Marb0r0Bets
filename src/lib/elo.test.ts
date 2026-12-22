import assert from "node:assert/strict";
import test from "node:test";
import { buildEloLeague, eloForecast, runElo, setElo, tennisSurface, ELO_START, type EloGame } from "./elo.ts";
import { seededRandom } from "./forecast-metrics.ts";

const DAY = 86_400_000, START = Date.parse("2024-10-01T00:00:00Z");
/** Liga inventada com forças conhecidas. */
function league(n: number, spread: number): EloGame[] {
  const rand = seededRandom(7), teams = Array.from({ length: 12 }, (_, i) => ({ name: `Equipa ${i}`, force: (i - 5.5) * spread }));
  return Array.from({ length: n }, (_, i) => {
    const h = teams[Math.floor(rand() * 12)];
    let a = teams[Math.floor(rand() * 12)];
    if (a === h) a = teams[(teams.indexOf(h) + 1) % 12];
    const margin = Math.round(h.force - a.force + 2 + (rand() + rand() + rand() - 1.5) * 16) || 1;
    return { at: START + Math.floor(i / 5) * DAY, home: h.name, away: a.name, homeScore: 100 + margin, awayScore: 100, season: "2025" };
  });
}

test("aprende quem é mais forte e só é usado onde provou ganhar ao método anterior", () => {
  const built = buildEloLeague("nba", league(1500, 1.6));
  assert.ok(built.participantes["equipa 11"].r > built.participantes["equipa 0"].r + 150);
  assert.ok(built.teste && built.teste.n >= 200 && built.teste.perda < 0.69);
  setElo({ em: "", ligas: { nba: { ...built, teste: { ...built.teste!, provado: true } } } });
  const at = START + 400 * DAY;
  const strong = eloForecast("nba", { home: "Equipa 11", away: "Equipa 0", at })!;
  assert.ok(strong.home > 0.75 && Math.abs(strong.home + strong.away - 1) < 1e-9);
  assert.equal(eloForecast("nba", { home: "Equipa 11", away: "Desconhecida", at }), null);
  setElo({ em: "", ligas: { nba: { ...built, teste: { ...built.teste!, provado: false } } } });
  assert.equal(eloForecast("nba", { home: "Equipa 11", away: "Equipa 0", at }), null);
  setElo(null);
});

test("uma previsão não muda com o que acontece depois", () => {
  const games = league(300, 1.6);
  const before = runElo("nba", games.slice(0, 200), ELO_START.nba).previsoes[150];
  assert.deepEqual(runElo("nba", games, ELO_START.nba).previsoes[150], before);
});

test("jogar no dia seguinte baixa a probabilidade", () => {
  const at = START + 10 * DAY;
  const one = (last: number) => ({ at: last, home: "A", away: "C", homeScore: 100, awayScore: 99, season: "2025" });
  const p = (last: number) => runElo("nba", [one(last), { at, home: "A", away: "B", homeScore: 1, awayScore: 0, season: "2025" }], ELO_START.nba).previsoes[1].p;
  assert.ok(p(at - DAY) < p(at - 4 * DAY));
});

test("no ténis conta o piso", () => {
  const games: EloGame[] = Array.from({ length: 60 }, (_, i) => ({
    at: START + i * DAY, home: "Ana", away: "Bia", homeScore: i % 2 ? 0 : 2, awayScore: i % 2 ? 2 : 0, season: "", surface: i % 2 ? "relva" as const : "terra batida" as const,
  }));
  const built = buildEloLeague("wta", games);
  setElo({ em: "", ligas: { wta: { ...built, teste: { n: 500, desde: "", perda: 0, perdaAnterior: 0, diferenca: 0, intervalo: [0, 0], provado: true } } } });
  const at = START + 61 * DAY;
  assert.ok(eloForecast("wta", { home: "Ana", away: "Bia", at, surface: "terra batida" })!.home > 0.6);
  assert.ok(eloForecast("wta", { home: "Ana", away: "Bia", at, surface: "relva" })!.home < 0.4);
  setElo(null);
  assert.equal(tennisSurface("Rolex Paris Masters", Date.parse("2026-11-03")), "piso rápido");
  assert.equal(tennisSurface("Roland Garros", Date.parse("2026-05-30")), "terra batida");
  assert.equal(tennisSurface("Wimbledon", Date.parse("2026-07-01")), "relva");
});
