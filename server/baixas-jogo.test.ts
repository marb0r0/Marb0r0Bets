import assert from "node:assert/strict";
import test from "node:test";
import type { MatchView } from "../src/lib/football.ts";
import type { TeamProfile } from "../src/lib/team-profile.ts";
import { nameLikeness, shortNameOf } from "./ao-vivo.ts";
import { withAbsentees, type AbsenceRow } from "./baixas-jogo.ts";

const at = Date.parse("2026-12-26T15:00:00Z");
const game = (home: string, away: string): MatchView => ({ id: `${home}-${away}`, phase: "pre", kickoff: new Date(at).toISOString(), leagueId: "x", home, away, homeTeam: { id: home }, awayTeam: { id: away } }) as unknown as MatchView;
const off = (team: string): AbsenceRow => [team, "J. Silva", "lesão", 0, at];
const board = [game("Fulham", "Brighton & Hove Albion"), game("Tottenham Hotspur", "AFC Bournemouth"), game("Wolverhampton Wanderers", "Preston North End"), game("Lincoln City", "West Bromwich Albion"), game("Dundee", "St Mirren"), game("Falkirk", "Dundee United")];

test("cada falta conta só na equipa certa, mesmo com o nome abreviado", () => {
  const profile = (id: string): TeamProfile => ({ id, jogos: 5, xgf: null, xga: null, dom: null, onzes: 5, titulares: [["1", "João Silva", "F", 5]] });
  const profiles = Object.fromEntries(board.flatMap((m) => [m.home, m.away]).map((id) => [id, profile(id)]));
  const hit = (name: string) => withAbsentees(board, [off(name)], profiles, null).flatMap((m) => [...(m.baixas?.casa.lista.length ? [m.home] : []), ...(m.baixas?.fora.lista.length ? [m.away] : [])]);
  for (const [name, team] of [["Brighton", "Brighton & Hove Albion"], ["Tottenham", "Tottenham Hotspur"], ["Bournemouth", "AFC Bournemouth"], ["Wolves", "Wolverhampton Wanderers"], ["Preston", "Preston North End"], ["West Brom", "West Bromwich Albion"], ["Dundee", "Dundee"], ["Dundee Utd", "Dundee United"]]) assert.deepEqual(hit(name), [team], name);
  assert.deepEqual(hit("Leeds"), []);
});
test("nomes curtos e nomes parecidos", () => {
  for (const [a, b] of [["Brighton", "Brighton & Hove Albion"], ["Tottenham", "Tottenham Hotspur"], ["Preston", "Preston North End"], ["West Brom", "West Bromwich Albion"], ["Plymouth", "Plymouth Argyle"]]) assert.ok(shortNameOf(a, b) && nameLikeness(a, b) >= 0.45, `${a} / ${b}`);
  assert.ok(nameLikeness("Wolves", "Wolverhampton Wanderers") >= 0.5);
  assert.equal(nameLikeness("Bayern München", "Bayern Munich"), 1);
  for (const [a, b] of [["Sheffield Wednesday", "Sheffield United"], ["Bristol City", "Bristol Rovers"], ["Brighton U21", "Brighton & Hove Albion"], ["United", "Leeds United"]]) assert.ok(!shortNameOf(a, b), `${a} / ${b}`);
});
