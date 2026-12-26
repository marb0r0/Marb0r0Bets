import test from "node:test";
import assert from "node:assert/strict";
import { addAlert, scoreAlert, scoreTitle, scoreUrl, worthNotifying, type ScoreNow } from "./marcador.ts";
import { pageFromUrl } from "./endereco.ts";

const now = (sport: ScoreNow["sport"], home: number, away: number): ScoreNow => ({ matchId: "7", sport, league: "Liga", when: "55'", home: { name: "Casa", logo: null, score: home }, away: { name: "Fora", logo: null, score: away } });

test("diz o que aconteceu com as palavras de cada desporto", () => {
  assert.equal(scoreTitle("football", 1), "Golo");
  assert.equal(scoreTitle("basketball", 3), "+3 pontos");
  assert.equal(scoreTitle("american-football", 7), "Touchdown");
  assert.equal(scoreTitle("rugby", 5), "Ensaio");
});
test("avisa quem marcou e não avisa quando o resultado é corrigido para trás", () => {
  const goal = scoreAlert({ home: 1, away: 1 }, now("football", 1, 2));
  assert.equal(goal?.side, "away");
  assert.equal(goal?.lead, true);
  assert.equal(scoreAlert({ home: 1, away: 1 }, now("football", 1, 1)), null);
  assert.equal(scoreAlert({ home: 2, away: 1 }, now("football", 1, 1)), null);
});
test("no basquetebol só interessa quando muda quem vai à frente", () => {
  assert.equal(worthNotifying(scoreAlert({ home: 50, away: 40 }, now("basketball", 53, 40))!), false);
  assert.equal(worthNotifying(scoreAlert({ home: 50, away: 51 }, now("basketball", 53, 51))!), true);
  assert.equal(worthNotifying(scoreAlert({ home: 3, away: 0 }, now("football", 4, 0))!), true);
});
test("um jogo ocupa um só aviso e nunca há mais de três", () => {
  const first = scoreAlert({ home: 0, away: 0 }, now("football", 1, 0))!, second = scoreAlert({ home: 1, away: 0 }, now("football", 2, 0))!;
  assert.deepEqual(addAlert([first], second), [second]);
  assert.equal(addAlert(["a", "b", "c"].map((matchId) => ({ ...first, matchId })), second).length, 3);
});
test("o toque num aviso abre o jogo certo", () => {
  assert.equal(scoreUrl({ sport: "football", matchId: "99", start: "2026-12-26T20:00:00Z" }), "/?jogo=99&dia=20261226");
  assert.equal(pageFromUrl(scoreUrl({ sport: "hockey", matchId: "1" }).slice(1)), "Outras modalidades");
  assert.equal(pageFromUrl("?tab=matches"), "Jogos e mercados");
  assert.equal(pageFromUrl("?pagina=constructor"), null);
  assert.equal(pageFromUrl(""), null);
});
