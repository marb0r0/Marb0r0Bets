import assert from "node:assert/strict";
import test from "node:test";
import { groupResults, betKind, pinPublicPicks, type SavedPick } from "./day-picks.ts";
import type { MatchView } from "./football.ts";
import { dayPicksHeader, findTeamMatch, formatDayPicks, formatPublicRecord } from "./telegram-escolhas.ts";

const pick = (over: Partial<SavedPick>): SavedPick => ({ day: "2026-12-26", tier: "cautelosas", matchId: "1", match: "A – B", kickoff: "2026-12-26T15:00:00Z", market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.8, odds: 1.25, ...over });
const file = (escolhas: SavedPick[]) => ({ em: "x", desde: "x", escolhas });
const match = (id: string, home: string, away: string, leagueId: string, hour: number) => ({ id, home, away, leagueId, phase: "pre", kickoff: `2026-12-26T${hour}:00:00Z` }) as MatchView;

test("bot: as escolhas vêm por categoria, com a odd mínima, e sem escolhas não há mensagem", () => {
  const text = formatDayPicks(file([pick({}), pick({ tier: "arriscadas", matchId: "2", probability: 0.5, won: false })]), "2026-12-26")!;
  assert.match(text, /Cautelosas[\s\S]*mín\\\. 1,25[\s\S]*Arriscadas[\s\S]*❌/);
  assert.equal(formatDayPicks(file([pick({})]), "2026-12-27"), null);
  assert.equal(formatDayPicks(null, "2026-12-26"), null);
  assert.deepEqual(dayPicksHeader(null, "2026-12-26"), []);
  assert.match(formatPublicRecord(file([]), null), /Ainda não há resultados/);
});

test("bot: a procura prefere o nome certo e a equipa portuguesa", () => {
  const list = [match("a", "Sporting Gijón", "X", "esp.2", 12), match("b", "Sporting CP", "Y", "por.1", 20), match("c", "Real Madrid", "Atlético Madrid", "esp.1", 14), match("d", "Benfica", "Z", "por.1", 18)];
  assert.equal(findTeamMatch(list, "sporting")?.id, "b");
  assert.equal(findTeamMatch(list, "ATLETICO")?.id, "c");
  assert.equal(findTeamMatch(list, "benf")?.id, "d");
  assert.equal(findTeamMatch(list, "a"), null);
  assert.equal(findTeamMatch(list, "Porto"), null);
});

test("página: as escolhas do registo público vêm primeiro e não se repetem", () => {
  const now = Date.parse("2026-12-26T10:00:00Z"), one = match("1", "A", "B", "por.1", 15), two = match("2", "C", "D", "por.1", 16);
  const bet = (market: string, fairOdds = 1.2) => ({ market, fairOdds, bookOdds: null, probability: 1 / fairOdds }) as never;
  const live = { cautelosas: [{ match: two, bet: bet("1X"), tier: "cautelosas" as const }, { match: one, bet: bet("1X"), tier: "cautelosas" as const }], normais: [], arriscadas: [] };
  const pinned = pinPublicPicks(live, [pick({}), pick({ matchId: "9" })], [one, two], () => ({ cautelosas: [bet("Over 1,5")], normais: [], arriscadas: [] }), now);
  const moved = pinPublicPicks(live, [pick({})], [one, two], () => ({ cautelosas: [], normais: [bet("Over 1,5", 1.4)], arriscadas: [] }), now);
  assert.equal(moved.cautelosas[0].bet.probability, 0.8, "mudou de categoria: valem os números gravados");
  assert.deepEqual(pinned.cautelosas.map((p) => [p.match.id, p.bet.market]), [["1", "Over 1,5"]], "só o que está no registo, porque só isso conta");
  assert.equal(pinPublicPicks(live, [], [one, two], () => null, now).cautelosas.length, 2);
});

test("resultados: agrupam por dia e por tipo de aposta", () => {
  const { byDay, byBet } = groupResults([pick({ won: true }), pick({ matchId: "2", won: false, day: "2026-12-27" }), pick({ matchId: "3" })]);
  assert.deepEqual(byDay.map((d) => [d.day, d.picks.length]), [["2026-12-27", 1], ["2026-12-26", 1]]);
  assert.deepEqual([byBet[0].name, byBet[0].won, byBet[0].done], ["Mais de 1,5 golos", 1, 2]);
  assert.deepEqual(["Fora over 0,5", "Casa & Over 1,5", "AH Casa +1,5", "2–4 golos", "Under 3,5"].map(betKind), ["Fora: mais de 0,5 golos", "Combinadas", "Handicap", "Intervalo de golos", "Menos de 3,5 golos"]);
});
