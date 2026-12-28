import assert from "node:assert/strict";
import test from "node:test";
import { buildNfl, collectNfl, nflSeason, readCsv } from "../../scripts/nfl-jogadores.ts";
import type { PlayerGame } from "./especiais.ts";
import { parseMonth } from "./espn-month.ts";
import { readQuarters } from "./ritmo-nba.ts";
import { minuteOf, readPace } from "./ritmo.ts";

const play = (id: number, type: string, team: string, value: number, period = 1) => ({ play: { id: String(id), type: { type }, period: { number: period }, clock: { value }, team: { displayName: team } } });
const box = (home: number[], away: number[]) => ({ teams: [["home", home], ["away", away]].map(([homeAway, v]) => ({ homeAway, statistics: ["wonCorners", "totalShots", "shotsOnTarget"].map((name, i) => ({ name, displayValue: String((v as number[])[i]) })) })) });
const fouls = Array.from({ length: 20 }, (_, i) => play(100 + i, "foul", "A", 60 * i));

test("lê o minuto de cada canto e remate, sem repetir lances, e recusa relatos incompletos", () => {
  assert.deepEqual([minuteOf(59, 1), minuteOf(540, 1), minuteOf(2830, 1), minuteOf(2700, 2), minuteOf(5600, 2)], [1, 10, 45, 46, 90]);
  const commentary = [...fouls, play(1, "corner-awarded", "A", 500), play(1, "corner-awarded", "A", 500), play(2, "corner-awarded", "B", 3000, 2), play(3, "shot-on-target", "A", 600), play(4, "shot-off-target", "B", 700), play(5, "goal---header", "A", 900), play(6, "own-goal", "A", 950)], game = { casa: "A", fora: "B", liga: "por.1" };
  assert.deepEqual(readPace({ commentary, boxscore: box([1, 2, 2], [1, 1, 0]) }, game, 5), { at: 5, ...{ liga: "por.1", casa: "A", fora: "B" }, cantos: [18, 103], remates: [22, 25, 32], alvo: [22, 32] });
  assert.equal(readPace({ commentary, boxscore: box([5, 2, 2], [1, 1, 0]) }, game, 5)!.cantos, null);
  assert.equal(readPace({ commentary: [], boxscore: box([1, 2, 2], [1, 1, 0]) }, game, 5), null);
});
test("NFL: quem jogou e não fez nada conta zero, e um nome que não bate certo não conta", () => {
  assert.deepEqual(readCsv('a,b\n"x, ""y""",2\n'), [{ a: 'x, "y"', b: "2" }]);
  const g = { game_id: "G", home_team: "DET", away_team: "NYG", espn: "9", gameday: "2026-12-28", gametime: "20:15" }, snap = (team: string, player: string, position = "WR") => ({ game_id: "G", team, player, pfr_player_id: player, position, offense_snaps: "50", offense_pct: "0.8" });
  const stat = (team: string, name: string, more = {}) => ({ game_id: "G", team, player_display_name: name, position: "WR", receiving_yards: "71", receptions: "5", receiving_tds: "1", ...more });
  const out = buildNfl([g], [stat("DET", "Amon-Ra St. Brown"), stat("NYG", "Chig Okonkwo")], [snap("DET", "Amon-Ra St. Brown"), snap("DET", "Sem Bolas"), snap("DET", "Um Defesa", "CB"), snap("NYG", "Chigoziem Okonkwo"), snap("NYG", "Outro Jogador")]);
  assert.deepEqual(out["9"].lados.map((s) => s.j.map((j) => [j[1], j[4]])), [[["Amon-Ra St. Brown", [0, 0, 71, 5, 1]], ["Sem Bolas", [0, 0, 0, 0, 0]]], [["Outro Jogador", [0, 0, 0, 0, 0]]]]);
  assert.deepEqual(buildNfl([g], [stat("DET", "Amon-Ra St. Brown")], [snap("DET", "Amon-Ra St. Brown"), snap("NYG", "Outro Jogador")]), {}, "sem a estatística das duas equipas o jogo espera");
  assert.deepEqual([nflSeason(Date.parse("2027-01-03T00:00:00Z")), nflSeason(Date.parse("2026-09-10T00:00:00Z"))], [2026, 2026]);
});
test("NFL: uma resposta cortada não apaga o que já havia, e sem lista de lesões fica a anterior", async () => {
  const now = Date.parse("2026-12-28T00:00:00Z"), before = { em: 0, jogos: { "9": { at: now - 1000, liga: "nfl", lados: [{ eq: "DET", j: [] }, { eq: "NYG", j: [] }] as never } }, fora: ["DET|x"] };
  await assert.rejects(collectNfl(before, now, (async () => new Response("game_id,season\n")) as typeof fetch), /já havia 1/);
  const again = await collectNfl({ ...before, jogos: {} }, now, (async (url: string) => (String(url).includes("injuries") ? new Response("", { status: 500 }) : new Response("game_id,season\n"))) as typeof fetch);
  assert.deepEqual(again.fora, ["DET|x"]);
});

test("NBA: soma os lances até ao fim de cada período e só aceita o que bate certo com a tabela", () => {
  const p = (period: number, id: string, more = {}) => ({ period: { number: period }, participants: [{ athlete: { id } }], text: "", ...more });
  const shot = (period: number, id: string, value: number, helper = "") => p(period, id, { scoringPlay: true, scoreValue: value, text: helper ? "(X assists)" : "", participants: [{ athlete: { id } }, ...(helper ? [{ athlete: { id: helper } }] : [])], homeScore: 10 * period, awayScore: 8 * period });
  const plays = [...Array.from({ length: 200 }, () => p(1, "z", { type: { text: "Turnover" } })), shot(1, "a", 3, "b"), p(1, "b", { type: { text: "Defensive Rebound" } }), shot(2, "a", 2), shot(4, "a", 1)];
  const box = (points: number): PlayerGame => ({ at: 1, liga: "nba", lados: [{ eq: "1", j: [["a", "A", 1, 30, [points, 1, 0, 0]], ["b", "B", 1, 30, [0, 0, 1, 1]]] }, { eq: "2", j: [] }] });
  const game = readQuarters({ plays }, box(6))!;
  assert.deepEqual([game.j.a, game.j.b, game.m], [[[3, 1, 0, 0], [5, 1, 0, 0], [5, 1, 0, 0]], [[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]], [[10, 8], [20, 16], [20, 16]]]);
  const many = { ...box(6), lados: [{ eq: "1", j: [["a", "A", 1, 30, [9, 1, 0, 0]], ["b", "B", 1, 30, [4, 0, 1, 1]]] }, { eq: "2", j: [] }] } as unknown as PlayerGame;
  assert.equal(readQuarters({ plays }, many), null);
  assert.equal(readQuarters({ plays: plays.slice(0, 50) }, box(6)), null);
});
test("cartões amarelos por minuto, e um jogo sem lances não conta como zero", () => {
  const event = (id: string, details: unknown[]) => ({ id, date: "2026-12-20T15:00Z", status: { type: { state: "post", completed: true } }, competitions: [{ details, competitors: [{ homeAway: "home", score: "1", team: { id: "1", displayName: "A" } }, { homeAway: "away", score: "0", team: { id: "2", displayName: "B" } }] }] });
  const [one, two] = parseMonth({ events: [event("1", [{ clock: { value: 1700 }, team: { id: "2" }, yellowCard: true }, { clock: { value: 900 }, team: { id: "1" }, scoringPlay: true }]), event("2", [{ clock: { value: 900 }, team: { id: "1" }, scoringPlay: true }])] }, "por.1").jogos;
  assert.deepEqual([one.amarelos, one.lances, two.lances], [[[29, 1]], true, false]);
});
