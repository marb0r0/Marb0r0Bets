import assert from "node:assert/strict";
import test from "node:test";
import { analysePressure, compactPlays, describePressure, HEAT_COLUMNS, HEAT_ROWS, shotXg, zoneThreat } from "./match-pressure.ts";
import { remainingGoalShare, remainingGoals } from "./live-model.ts";
import { parseLastGames, removeUnplayedResults, unplayedLabel, type MatchView } from "./football.ts";

const play = (team: number, type: string, minute: number, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  type: { type }, clock: { value: minute * 60 }, period: { number: minute < 45 ? 1 : 2 },
  team: { $ref: `http://sports.core.api.espn.com/v2/sports/soccer/leagues/por.1/seasons/2026/teams/${team}?lang=en` },
  fieldPositionX: x, fieldPositionY: y, ...extra,
});

test("os golos esperados sobem perto da baliza e descem de cabeça", () => {
  assert.ok(shotXg(95, 50) > shotXg(85, 50) && shotXg(85, 50) > shotXg(72, 50));
  assert.ok(shotXg(94, 50) > shotXg(94, 80));
  assert.ok(shotXg(93, 50, { head: 1 }) < shotXg(93, 50) * 0.5);
  assert.equal(shotXg(88, 50, { penalty: 1 }), 0.76);
  assert.ok([[100, 50], [0, 0], [50, 100]].every(([x, y]) => shotXg(x, y) > 0 && shotXg(x, y) < 1));
  assert.equal(zoneThreat(97, 10), zoneThreat(97, 90));
});

test("só ficam as jogadas com posição e equipa, com os remates identificados", () => {
  const data = compactPlays([
    play(3822, "pass", 10, 33.1, 56.5),
    play(3822, "out", 10, 63, 101),
    play(1929, "goal-kick", 11, 5, 50),
    play(3822, "goal", 84, 79.5, 68.7, { scoringPlay: true, contactType: { text: "Left Foot" }, text: "Goal! Rio Ave 2, Benfica 4. Malik Sellouki (Rio Ave) left footed shot from outside the box to the top right corner." }),
    play(1929, "shot-off-target", 50, 90, 50, { text: "Attempt missed. Pavlidis (Benfica) header from the centre of the box." }),
    play(1929, "own-goal", 60, 4, 50, { scoringPlay: true, ownGoal: true }),
    { type: { type: "pass" } }, null,
  ]);
  assert.deepEqual(data.teams, ["3822", "1929"]);
  assert.equal(data.plays.length, 3);
  assert.deepEqual(data.plays[1].slice(3), ["s", 80, 69, { goal: 1, player: "Malik Sellouki" }]);
  assert.deepEqual(data.plays[2][6], { head: 1, player: "Pavlidis" });
  assert.equal(compactPlays([]).available, false);
});

test("a pressão separa as equipas e segue os últimos 15 minutos", () => {
  const items = [
    ...Array.from({ length: 30 }, (_, i) => play(1, "pass", 5 + i * 0.5, 80, 20)),
    ...Array.from({ length: 30 }, (_, i) => play(2, "pass", 50 + i * 0.4, 85, 60)),
    play(2, "shot-on-target", 61, 90, 50), play(1, "interception", 61, 70, 50),
  ];
  const pressure = analysePressure(compactPlays(items), "1", "2")!;
  assert.equal(pressure.tilt, 0.5);
  assert.equal(pressure.recentTilt, 0);
  assert.ok(pressure.away.xg > 0 && pressure.home.xg === 0);
  assert.equal(pressure.home.highRegains, 1);
  assert.equal(pressure.home.heat.length, HEAT_COLUMNS);
  assert.ok(pressure.home.heat.every((column) => column.length === HEAT_ROWS));
  assert.equal(Math.max(...pressure.home.heat.flat(), ...pressure.away.heat.flat()), 1);
  // y = 20 é a ala direita de quem ataca: fica na parte de baixo do desenho.
  assert.ok(pressure.home.heat[9][6] > pressure.home.heat[9][1]);
  assert.match(describePressure(pressure, "Casa", "Fora")!, /^Fora por cima: 100%/);
  const swapped = analysePressure(compactPlays(items), "2", "1")!;
  assert.equal(swapped.recentTilt, 1);
});

test("sem jogadas não há mapa", () => {
  assert.equal(analysePressure({ available: false, teams: [], plays: [] }, "1"), null);
  assert.equal(analysePressure(compactPlays([play(1, "pass", 5, 50, 50)]), "9", "8"), null);
  assert.equal(analysePressure(null, "1"), null);
});

test("os golos que faltam descem com o relógio e nunca são negativos", () => {
  const shares = Array.from({ length: 101 }, (_, m) => remainingGoalShare(m));
  assert.equal(shares[0], 1);
  assert.equal(shares[45], 0.55);
  assert.ok(shares.every((v, i) => v >= 0 && (i === 0 || v <= shares[i - 1])));
  const goals = (score: { home: number; away: number }) =>
    remainingGoals({ prior: { home: 1.5, away: 1.1 }, priorSource: "odds", minute: 70, score, evidence: { reds: { home: 0, away: 0 } } });
  assert.ok(goals({ home: 0, away: 1 }).home > goals({ home: 0, away: 0 }).home);
  assert.equal(goals({ home: 0, away: 2 }).home, goals({ home: 0, away: 1 }).home);
  assert.equal(goals({ home: 1, away: 0 }).home, goals({ home: 0, away: 0 }).home);
});

test("os últimos jogos são lidos do ponto de vista da equipa", () => {
  const event = (id: string, date: string, home: string, h: string, a: string, result?: string) => ({
    id, gameDate: date, homeTeamId: home, homeTeamScore: h, awayTeamScore: a, gameResult: result, competitionName: "Liga",
    opponent: { displayName: `Adv ${id}` }, opponentLogo: "https://a.espncdn.com/i/teamlogos/soccer/500/2250.png",
  });
  const payload = { lastFiveGames: [{ team: { id: "10" }, events: [
    event("1", "2026-12-01T20:00Z", "10", "2", "0", "W"),
    event("2", "2026-12-10T20:00Z", "77", "3", "1"),
    event("3", "2026-12-05T20:00Z", "77", "1", "1", "W"),
    { id: "4", gameDate: "2026-12-20T20:00Z", opponent: { displayName: "Sem resultado" } },
  ] }] };
  const games = parseLastGames(payload, "10");
  assert.deepEqual(games.map((g) => g.id), ["2", "3", "1"]);
  assert.deepEqual([games[0].goalsFor, games[0].goalsAgainst, games[0].result, games[0].atHome], [1, 3, "L", false]);
  assert.equal(games[1].result, "W", "o vencedor nos penáltis mantém-se");
  assert.deepEqual(parseLastGames(payload, "99"), []);
});

test("um jogo adiado não tem resultado, mesmo que a ESPN publique 0-0", async () => {
  assert.equal(unplayedLabel({ name: "STATUS_POSTPONED", state: "post", completed: false, detail: "Postponed" }), "Adiado");
  assert.equal(unplayedLabel({ name: "STATUS_CANCELED", state: "post", completed: false }), "Cancelado");
  assert.equal(unplayedLabel({ name: "STATUS_FULL_TIME", state: "post", completed: true, detail: "FT" }), null);
  assert.equal(unplayedLabel({ name: "STATUS_SUSPENDED", state: "in", completed: false }), null);
  assert.equal(unplayedLabel({ name: "STATUS_SCHEDULED", state: "pre", completed: false }), null);
  const row = { leagueId: "rsa.1", kickoff: "2026-12-22T17:30Z", home: "Orlando Pirates", away: "Polokwane City FC" };
  const real = { ...row, kickoff: "2026-12-01T17:30Z", homeGoals: 0, awayGoals: 0 };
  const match = { ...row, phase: "post", homeScore: null, awayScore: null } as unknown as MatchView;
  assert.deepEqual(removeUnplayedResults([{ ...row, homeGoals: 0, awayGoals: 0 }, real], [match]), [real]);
});

test("as recargas da mesma jogada nunca valem mais de um golo", () => {
  const shot = (minute: number) => play(1, "shot-saved", minute, 97, 50);
  const chain = analysePressure(compactPlays([shot(18), shot(18), shot(18)]), "1", "2")!;
  assert.ok(chain.home.xg > shotXg(97, 50) && chain.home.xg <= 1);
  assert.equal(chain.home.shots, 3);
  const apart = analysePressure(compactPlays([shot(18), shot(30), shot(40)]), "1", "2")!;
  assert.ok(apart.home.xg > 2);
});
