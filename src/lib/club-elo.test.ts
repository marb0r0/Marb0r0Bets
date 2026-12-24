import assert from "node:assert/strict";
import test from "node:test";
import { blendClubElo, buildClubElo, clubEloFor, clubEloXg, setClubElo } from "./club-elo.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "./football.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

const game = (leagueId: string, day: number, home: string, away: string, homeGoals: number, awayGoals: number): HistoricalMatchResult => ({
  id: `${leagueId}-${day}-${home}`, leagueId, league: leagueId, kickoff: new Date(Date.UTC(2026, 7, day, 20)).toISOString(), home, away, homeGoals, awayGoals,
} as HistoricalMatchResult);
const season = [1, 8, 15, 22, 29, 36].flatMap((day) => [game("por.1", day, "Benfica", "Arouca", 3, 0), game("eng.4", day, "Barrow", "Walsall", 1, 1), game("ecu.1", day, "Barcelona", "Emelec", 1, 0), game("esp.1", day, "Barcelona", "Getafe", 2, 0)]);
const file = buildClubElo(season, "2026-10-01T00:00:00Z");
const cup: MatchView = {
  id: "c", league: "Taça", leagueId: "uefa.champions", home: "Barcelona", away: "Benfica", kickoff: "2026-12-01T20:00:00Z", phase: "pre", detail: "", homeScore: null, awayScore: null,
  formHome: "", formAway: "", model: { home: 0.4, draw: 0.3, away: 0.3, over25: 0.5, btts: 0.5 }, modelRaw: { home: 0.4, draw: 0.3, away: 0.3 }, markets: [],
  homeXg: 1.4, awayXg: 1.2, odds: null, book: null, modelSource: "recent-form", historicalMatches: 0,
} as unknown as MatchView;

test("Elo de clubes: quem ganha sobe, e os homónimos de países diferentes ficam separados", () => {
  assert.ok(file.clubes["por|Benfica"][0] > 1560 && file.clubes["por|Arouca"][0] < 1560);
  assert.ok(file.clubes["esp|Barcelona"][0] > file.clubes["ecu|Barcelona"][0] + 50);
  setClubElo(file);
  const europe = clubEloFor("uefa.champions", "Barcelona", "Arouca")!, america = clubEloFor("conmebol.libertadores", "Barcelona", "Arouca")!;
  assert.ok(europe.gap > america.gap, "na Europa é o de Espanha, na Libertadores o do Equador");
  setClubElo(null);
});

test("Elo de clubes: cada jogo só vê o que se sabia antes dele", () => {
  const seen: number[] = [];
  buildClubElo(season, "x", (g, elo) => { if (g.home === "Benfica") seen.push(elo.games[0]); });
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5]);
});

test("Elo de clubes: casa conta, campo neutro não, e provas fora da lista ficam de fora", () => {
  setClubElo(file);
  assert.ok(clubEloFor("por.1", "Benfica", "Arouca")!.gap > clubEloFor("por.1", "Benfica", "Arouca", true)!.gap);
  assert.equal(clubEloFor("eng.w.1", "Benfica", "Arouca"), null);
  assert.equal(clubEloFor("por.1", "Desconhecido", "Outro"), null);
  setClubElo(null);
  assert.equal(clubEloFor("por.1", "Benfica", "Arouca"), null, "sem ficheiro não inventa");
});

test("Elo de clubes: a mistura mexe na diferença, não no total, e nunca dá golos negativos", () => {
  const [h, a] = blendClubElo("por.1", 1.6, 1.1, { gap: 1.5, games: [9, 9] });
  assert.ok(Math.abs(h + a - 2.7) < 1e-9 && Math.abs(h - a - (0.7 * 0.5 + 0.3 * 1.5)) < 1e-9);
  for (const gap of [-6, 0, 6]) assert.ok(clubEloXg({ gap, games: [9, 9] }).every((x) => x > 0));
});

test("Elo de clubes: dá previsão a uma taça sem histórico; num campeonato sem histórico não mexe", () => {
  const strong = applyHistoricalStrengthToMatch({ ...cup, clubElo: { gap: 1.6, games: [20, 20] } }, []);
  assert.equal(strong.modelSource, "historical-strength");
  assert.ok(strong.modelRaw.home > 0.6 && strong.markets.length > 0);
  assert.equal(applyHistoricalStrengthToMatch({ ...cup, clubElo: { gap: 1.6, games: [20, 2] } }, []).modelSource, "recent-form", "com 2 jogos ainda não é de confiança");
  const league = applyHistoricalStrengthToMatch({ ...cup, leagueId: "por.1", clubElo: { gap: 1.6, games: [20, 20] } }, []);
  assert.deepEqual([league.homeXg, league.modelSource], [1.4, "recent-form"]);
});

test("Elo de clubes: ficheiro estragado é ignorado", () => {
  for (const bad of [{ em: "x", clubes: null }, { em: "x", clubes: { Benfica: [1, 2], "por|A": "1" } }, null]) {
    setClubElo(bad as never);
    assert.equal(clubEloFor("por.1", "Benfica", "A"), null);
  }
});
