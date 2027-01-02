import test from "node:test";
import assert from "node:assert/strict";
import { EMPTY_MONTH, type ArchiveMonth } from "./arquivo.ts";
import { buckets, sportsOf, reviewPicks, updateEvolution } from "./evolucao.ts";
import { reviewed, setLearned } from "./learned.ts";
import type { SavedPick } from "./day-picks.ts";

const pick = (day: string, n: number, won: boolean | undefined, probability = 0.8): SavedPick => ({ day, tier: "cautelosas", matchId: String(n), match: "A – B", kickoff: `${day}T${String(n % 24).padStart(2, "0")}:00:00Z`, market: "x", title: "t", probability, odds: 1.25, ...(won === undefined ? {} : { won }) });
const month = (futebol: SavedPick[]): ArchiveMonth => ({ ...EMPTY_MONTH, futebol });

test("junta por semana e por mês sem contar o que falta decidir", () => {
  const december = month([pick("2026-12-27", 1, true), pick("2026-12-28", 2, false), pick("2026-12-28", 3, undefined)]), next = updateEvolution(new Map([["2026-12", december], ["2027-01", month([pick("2027-01-02", 4, true)])]]), "y");
  assert.deepEqual(buckets(next, "mes", "tudo").map((b) => [b.label, b.done, b.won]), [["dez 26", 2, 1], ["jan 27", 1, 1]]);
  assert.deepEqual(buckets(next, "semana", "football").map((b) => [b.label, b.done]), [["21/12", 1], ["28/12", 2]]);
  assert.deepEqual(buckets(next, "mes", "basketball"), []);
  assert.deepEqual(sportsOf(next), ["football"]);
});
test("na viragem do ano, um jogo da madrugada conta uma vez e no dia em que começa", () => {
  const nba = { ...pick("2026-12-31", 5, true), kickoff: "2027-01-01T00:30:00Z", sport: "basketball" }, file = updateEvolution(new Map([["2026-12", { ...EMPTY_MONTH, modalidades: [nba] } as unknown as ArchiveMonth], ["2027-01", month([pick("2027-01-01", 4, false)])]]), "x");
  assert.deepEqual(file.dias, { "2027-01-01": { football: [1, 0, 0.8], basketball: [1, 1, 0.8] } });
});
test("a revisão só entra em uso com muitos casos e um desvio que se confirma", () => {
  const list = (n: number, rate: number) => Array.from({ length: n }, (_, i) => pick(new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 5))).toISOString().slice(0, 10), i, (i * 37) % 100 < rate * 100));
  const bad = reviewPicks([month(list(600, 0.6))])["futebol|cautelosas"]!, few = reviewPicks([month(list(150, 0.6))])["futebol|cautelosas"]!, fine = reviewPicks([month(list(600, 0.8))])["futebol|cautelosas"]!;
  assert.equal(bad.ativa, true);
  assert.ok(bad.ajuste < -0.2);
  assert.equal(few.ativa, false);
  assert.equal(fine.ativa, false);
  setLearned({ em: "x", mercados: {}, agentes: {}, revisao: { "futebol|cautelosas": bad } });
  assert.ok(reviewed("futebol|cautelosas", 0.8) < 0.77);
  assert.equal(reviewed("outras|normais", 0.8), 0.8);
  setLearned(null);
  assert.equal(reviewed("futebol|cautelosas", 0.8), 0.8);
});
