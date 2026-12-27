import assert from "node:assert/strict";
import test from "node:test";
import type { BetRecord } from "./bet-ledger.ts";
import { periods, type CountFile } from "./contagem.ts";
import { settlePick, type SavedPick } from "./day-picks.ts";
import type { MatchView } from "./football.ts";
import { eventPlaces, groupText, isDomesticLeague, matchPlaces, placeText, type PlacesFile } from "./lugares.ts";
import { byDay, curve, summarise } from "./minhas-apostas.ts";
import { dueOffsets, gamesOf, overlay } from "./registo-vivo.ts";

const match = (id: string, phase: "pre" | "in" | "post", h: number | null, a: number | null, detail = "") => ({ id, phase, home: "Casa", away: "Fora", homeScore: h, awayScore: a, detail, kickoff: "2026-12-26T15:00:00Z" }) as unknown as MatchView;
const pick = (matchId: string, market: string, won?: boolean): SavedPick => ({ day: "2026-12-26", tier: "normais", matchId, match: "Casa – Fora", kickoff: "2026-12-26T15:00:00Z", market, title: market, probability: 0.7, odds: 1.4, ...(won === undefined ? {} : { won }) });

test("as escolhas do registo ficam com o marcador de agora", () => {
  const matches = [match("a", "in", 2, 0, "60'"), match("b", "post", 1, 0, "FT"), match("c", "pre", null, null)], byId = new Map(matches.map((m) => [m.id, m])), games = gamesOf(matches, []);
  const out = overlay([pick("a", "Over 1,5"), pick("a", "Over 2,5"), pick("a", "Under 1,5"), pick("b", "1"), pick("c", "1"), pick("b", "2", true)], (p) => settlePick(p, byId.get(p.matchId)), games);
  assert.deepEqual(out.map((p) => [p.won, p.agora?.marcador, p.agora?.decidida]), [[undefined, "2–0", true], [undefined, "2–0", null], [undefined, "2–0", false], [true, undefined, undefined], [undefined, undefined, undefined], [true, undefined, undefined]]);
});
test("só se pedem os dias com jogos começados e por fechar", () => {
  const now = Date.parse("2026-12-26T16:00:00Z"), at = (day: string, h = "15") => ({ day, kickoff: `${day}T${h}:00:00Z` });
  assert.deepEqual(dueOffsets([at("2026-12-26"), at("2026-12-26", "18"), at("2026-12-25"), at("2026-12-10")], "20261226", now), [0, -1]);
  assert.deepEqual(dueOffsets([at("2026-12-26", "18")], "20261226", now), []);
});
test("o contador mostra o dia escolhido mesmo sem tips", () => {
  const file: CountFile = { em: "", dias: { "2026-12-26": { f: [3, 2, 1] } } };
  assert.deepEqual(periods(file, "dia", "tudo", "2026-12-26", "2026-12-20").map((p) => [p.key, p.launched]), [["2026-12-26", 3], ["2026-12-20", 0]]);
});
test("o lugar vem pelo número da equipa, também nas taças, ou pelo nome no campeonato", () => {
  const file: PlacesFile = { em: "", lidas: {}, equipas: { "1929": [2, 18, "por.1"], "jor.1|Al Ramtha": [1, 10, "jor.1"], "nba|New York Knicks": [3, 15, "nba", "Este"] } };
  assert.deepEqual(matchPlaces(file, { leagueId: "por.taca.portugal", home: "Benfica", away: "X", homeTeam: { id: "1929" } as MatchView["homeTeam"], awayTeam: null }), [[2, 18, "por.1"], null]);
  assert.deepEqual(matchPlaces(file, { leagueId: "jor.1", home: "Al Ramtha", away: "toString", homeTeam: null, awayTeam: null }), [[1, 10, "jor.1"], null]);
  assert.equal(eventPlaces(file, { espnSlug: "nba", home: "New York Knicks", away: "Boston Celtics" })[0]?.[0], 3);
  assert.equal(placeText([3, 15, "nba", "Eastern Conference"]), "3.º lugar em 15, Conferência Este");
  assert.equal(groupText("Semifinals - Group B"), "Meias-finais, Grupo B");
  assert.ok(isDomesticLeague("eng.6n") && !isDomesticLeague("uefa.champions") && !isDomesticLeague("eng.fa"));
});
test("contas das apostas registadas", () => {
  const bet = (status: BetRecord["status"], day: string, odds = 2): BetRecord => ({ id: day + status, matchId: "x", match: "A – B", league: "L", market: "1", selection: "A", capturedAt: `${day}T10:00:00Z`, kickoff: `${day}T15:00:00Z`, probability: 0.5, odds, stake: 10, status, ...(status === "pending" ? {} : { settledAt: `${day}T17:00:00Z` }) });
  const list = [bet("won", "2026-12-20"), bet("lost", "2026-12-20"), bet("won", "2026-12-22", 1.5), bet("void", "2026-12-22"), bet("pending", "2026-12-26"), bet("lost", "2026-10-01")];
  assert.deepEqual(summarise(list, 30, Date.parse("2026-12-26T12:00:00Z")), { ganhas: 2, perdidas: 1, apostado: 30, lucro: 5, acerto: 2 / 3, retorno: 5 / 30 });
  assert.deepEqual(curve(list), [{ dia: "2026-10-01", total: -10 }, { dia: "2026-12-20", total: -10 }, { dia: "2026-12-22", total: -5 }]);
  assert.deepEqual(byDay(list).map((d) => [d.dia, d.lucro]), [["2026-12-26", 0], ["2026-12-22", 5], ["2026-12-20", 0], ["2026-10-01", -10]]);
});
