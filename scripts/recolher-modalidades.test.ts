import assert from "node:assert/strict";
import test from "node:test";
import { readAgainAfter, waitingLeagues } from "./recolher-modalidades.ts";

test("com apostas em jogadores por fechar, o mês atual volta a ler-se mais cedo", () => {
  const now = Date.parse("2027-01-01T23:59:00Z"), pick = (fonte: string, kickoff: string, more: object = {}) => ({ fonte, kickoff, ...more });
  const waiting = waitingLeagues([pick("nhl", "2027-01-01T19:00:00Z"), pick("nba", "2027-01-01T23:00:00Z"), pick("nba", "2027-01-01T01:00:00Z", { won: true }), pick("futebol", "2027-01-01T15:00:00Z")], now);
  assert.deepEqual([...waiting], ["nhl"], "só jogos que já devem ter acabado e sem resultado");
  assert.equal(readAgainAfter("nhl", true, waiting), 50 * 60_000);
  assert.equal(readAgainAfter("nhl", false, waiting), 6 * 3_600_000, "os meses antigos não");
  assert.equal(readAgainAfter("nba", true, waiting), 6 * 3_600_000);
});
