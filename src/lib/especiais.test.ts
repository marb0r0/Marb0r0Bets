import assert from "node:assert/strict";
import test from "node:test";
import { readNext } from "../../scripts/especiais.ts";
import { readBox, readRosters } from "./especiais-leitura.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { canBoth, sameBet } from "./coerencia.ts";
import { closeTip, type LiveTip } from "./conversa.ts";
import type { MatchView } from "./football.ts";
import { atLeast, BANDS, chooseSpecials, learnPlayers, learnTeams, playerCandidates, playerSeen, proven, reserveSpecials, CARD_STATS, settleSpecial, teamCandidates, teamSeen, teamTitle, type NextGame, type PlayerFile, type SpecialPick, type TeamRow } from "./especiais.ts";

let seed = 11;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const poisson = (mean: number) => { const stop = Math.exp(-mean); let k = 0, p = 1; do { k += 1; p *= rand(); } while (p > stop); return k - 1; };
const NOW = Date.parse("2026-12-28T12:00:00Z");
const league = Array.from({ length: 12 }, (_, t) => ({ eq: `t${t}`, j: Array.from({ length: 8 }, (_, p) => ({ id: `${t}-${p}`, m: [6 + rand() * 20, 0.6 + rand() * 2.6, 3 + rand() * 7, 1.5 + rand() * 6] })) }));
const nba: PlayerFile = Object.fromEntries(Array.from({ length: 330 }, (_, g) => { const a = g % 12, b = (a + 1 + (g % 11)) % 12; return [`g${g}`, { at: NOW - (331 - g) * 3_600_000, liga: "NBA", lados: [a, b].map((t) => ({ eq: league[t].eq, j: league[t].j.map((p, i) => [p.id, `Jogador ${p.id}`, i < 6 ? 1 : 0, i < 6 ? 32 : 12, p.m.map(poisson)]) })) }]; })) as unknown as PlayerFile;
const next = (id: string, casa: number, fora: number, inicio = "2026-12-28T23:00:00Z"): NextGame => ({ id, inicio, casa: `Casa ${casa}`, fora: `Fora ${fora}`, casaId: `t${casa}`, foraId: `t${fora}`, liga: "NBA" });

test("a conta de chegar a um número bate certo com a soma das hipóteses", () => {
  assert.ok(Math.abs(atLeast(2, 1, 1) - (1 - Math.exp(-2))) < 1e-9);
  assert.equal(atLeast(5, 0, 1.4), 1);
  assert.ok(atLeast(20, 25, 2.6) > atLeast(20, 25, 1) && atLeast(20, 14, 2.6) < atLeast(20, 14, 1));
});

test("jogadores: a prova cumpre o prometido e só saem titulares certos, de tipos provados", () => {
  const { model, prova } = learnPlayers("nba", nba);
  for (const [key, cell] of Object.entries(prova)) assert.ok(Math.abs(cell.previsto - cell.certo) < 0.05, `${key}: ${cell.certo} para ${cell.previsto}`);
  const list = playerCandidates(model, [next("n1", 1, 2), next("n2", 3, 4), next("n3", 5, 6), next("n4", 7, 8), next("n5", 9, 10)], prova);
  assert.ok(list.length > 10 && list.every((p) => Number(p.quem.split("-")[1]) < 6), "os suplentes ficam de fora");
  assert.equal(playerCandidates(model, [next("n1", 1, 2)], {}).length, 0, "sem prova não sai nada");
  const chosen = chooseSpecials([], list, NOW), days = new Set(chosen.map((p) => p.day));
  assert.ok(chosen.length >= 8 && chosen.length <= 12, String(chosen.length));
  assert.ok(chosen.slice(8).every((p) => p.odds >= 1.5), "depois das primeiras, só de 1,50 para cima");
  assert.equal(days.size, 1);
  assert.equal(new Set(chosen.map((p) => p.quem)).size, chosen.length, "um jogador só entra uma vez");
  assert.ok([...new Set(chosen.map((p) => p.matchId))].every((id) => chosen.filter((p) => p.matchId === id).length <= 2));
  assert.ok(BANDS.every((b) => chosen.some((p) => p.probability >= b.low && p.probability < b.high)), "há das três faixas de odd");
  assert.equal(chooseSpecials(chosen, list, NOW).length, 0, "o que já saiu não muda");
  const spare = reserveSpecials(chosen, list, NOW);
  assert.ok(spare.length > 0 && spare.every((p) => !("band" in p) && chosen.some((c) => c.matchId === p.matchId) && !chosen.some((c) => c.quem === p.quem)));
});

test("equipas: cantos e remates aprendem-se do histórico e fecham com os números do jogo", () => {
  const rows = Array.from({ length: 700 }, (_, i): TeamRow => { const h = i % 14, a = (h + 1 + (i % 13)) % 14; return [new Date(NOW - (701 - i) * 7_200_000).toISOString(), `E${h}`, `E${a}`, 1, 1, poisson(3 + h / 7), poisson(3 + a / 8), poisson(9 + h / 2), poisson(8 + a / 2), poisson(4 + h / 6), poisson(4 + a / 7)]; });
  const { models, prova, jogos } = learnTeams(new Map([["por.1", rows]]));
  assert.ok(jogos > 400 && Object.values(prova).some(proven));
  const game: NextGame = { id: "9", inicio: "2026-12-28T20:45:00Z", casa: "E13", fora: "E2", casaId: "1", foraId: "2", liga: "Liga Portugal", dif: 0.8 }, list = teamCandidates(models, [game], prova, () => "por.1");
  assert.ok(list.length > 3);
  assert.equal(chooseSpecials([], list, NOW).length, 1, "nas equipas, uma por jogo");
  assert.equal(teamTitle(game, { estat: "cantos", quem: "jogo", lado: "menos", meta: 9 }), "Menos de 9,5 cantos no jogo");
  assert.equal(teamTitle(game, { estat: "alvo", quem: "casa", lado: "mais", meta: 1 }), "E13 faz pelo menos 1 remate à baliza");
  assert.equal(teamTitle(game, { estat: "remates", quem: "fora", lado: "menos", meta: 11 }), "E2 faz no máximo 11 remates");
});

const pick = (more: Partial<SpecialPick> = {}): SpecialPick => ({ day: "2026-12-28", tier: "normais", matchId: "g1", match: "A – B", kickoff: "2026-12-28T20:00:00Z", market: "pontos · 1-0 · 15", title: "X marca 15 ou mais pontos", probability: 0.7, odds: 1.43, fonte: "nba", estat: "pontos", meta: 15, lado: "mais", quem: "1-0", liga: "NBA", porque: "", ...more });
test("fecho: conta o que o jogador fez, e não conta se não jogou", () => {
  assert.deepEqual([settleSpecial(pick(), 15, NOW).won, settleSpecial(pick(), 14, NOW).won, settleSpecial(pick({ lado: "menos", meta: 9 }), 9, NOW).won], [true, false, true]);
  assert.equal(settleSpecial(pick(), "fora", NOW).nula, true);
  assert.equal(settleSpecial(pick(), null, NOW).won, undefined);
  assert.equal(settleSpecial(pick(), null, NOW + 5 * 86_400_000).nula, true);
  assert.equal(playerSeen(nba, pick({ matchId: "g1", quem: "ninguém" })), "fora");
  assert.equal(typeof playerSeen(nba, pick({ matchId: "g1", quem: nba.g1.lados[0].j[0][0] })), "number");
  assert.equal(playerSeen(nba, pick({ matchId: "por-jogar" })), null);
});

test("lê a tabela da NBA, os onzes do futebol e os jogos de hoje", () => {
  const keys = ["minutes", "points", "fieldGoalsMade-fieldGoalsAttempted", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "freeThrowsMade-freeThrowsAttempted", "rebounds", "assists"], man = (id: string, stats: string[], more = {}) => ({ athlete: { id, displayName: `J${id}` }, starter: true, didNotPlay: false, stats, ...more });
  const raw = { boxscore: { teams: [{ team: { id: "29" }, homeAway: "away" }, { team: { id: "13" }, homeAway: "home" }], players: [{ team: { id: "29" }, statistics: [{ keys, athletes: [man("1", ["33", "16", "5-16", "2-9", "4-4", "5", "1"])] }] }, { team: { id: "13" }, statistics: [{ keys, athletes: [man("2", ["36", "40", "14-22", "4-8", "8-9", "3", "9"]), man("3", [], { didNotPlay: true })] }] }] } };
  assert.deepEqual(readBox("nba", raw, 5), { at: 5, liga: "nba", lados: [{ eq: "13", j: [["2", "J2", 1, 36, [40, 4, 3, 9]]] }, { eq: "29", j: [["1", "J1", 1, 33, [16, 2, 5, 1]]] }] });
  assert.equal(readBox("nba", {}, 5), null);
  const squad = (id: string) => ({ team: { id }, roster: Array.from({ length: 13 }, (_, i) => ({ starter: i < 11, subbedIn: i === 11, athlete: { id: `${id}${i}`, displayName: "N" }, stats: [{ name: "totalShots", value: i }, { name: "shotsOnTarget", displayValue: "1" }] })) });
  const game = readRosters({ rosters: [squad("7"), squad("8")] }, { homeId: "8", awayId: "7", leagueId: "por.1" }, 1)!;
  assert.deepEqual([game.lados[0].eq, game.lados[0].j.length, game.lados[0].j[2][4]], ["8", 12, [2, 1]]);
  const events = { events: [{ id: "5", date: "2026-12-29T01:00Z", season: { type: 2 }, status: { type: { state: "pre" } }, competitions: [{ competitors: [{ homeAway: "home", team: { id: "1", displayName: "Suns" } }, { homeAway: "away", team: { id: "2", displayName: "Warriors" } }] }] }] };
  assert.deepEqual(readNext(events, "NBA", NOW).map((g) => [g.id, g.casa, g.foraId]), [["5", "Suns", "2"]]);
  assert.equal(readNext(events, "NBA", NOW + 3 * 86_400_000).length, 0);
});

test("combinadas e 2.ª parte decidem-se com o resultado final", () => {
  assert.deepEqual(["BTTS & Over 2,5", "X2 & Under 5,5", "Casa ou BTTS", "1X & BTTS"].map((m) => resolveBinaryMarketOutcome(m, 1, 2)), [true, true, true, false]);
  assert.deepEqual(["2P 1 @0-1", "2P 1X @0-1", "2P 2 @0-1", "2P X2 @1-1"].map((m) => resolveBinaryMarketOutcome(m, 1, 2)), [false, true, false, true]);
  assert.equal(resolveBinaryMarketOutcome("2P 1 @2-0", 1, 0), null, "um golo anulado depois do intervalo");
});

test("zeros da fonte não fecham apostas, e um jogo adiado não recebe apostas contrárias", () => {
  const blank: TeamRow = ["2026-12-20T15:00:00Z", "A", "B", 4, 5, 0, 0, 0, 0, 0, 0], good: TeamRow = ["2026-12-20T15:00:00Z", "A", "B", 1, 0, 3, 1, 9, 4, 6, 0];
  assert.deepEqual([teamSeen(blank, "cantos", "jogo"), teamSeen(good, "cantos", "fora"), teamSeen(good, "alvo", "jogo")], [null, 0, 4]);
  const kept = pick({ fonte: "equipas", estat: "cantos", quem: "jogo", market: "cantos · jogo · mais · 11", matchId: "z" }), moved = { ...kept, day: "2026-12-29", kickoff: "2026-12-29T20:00:00Z", market: "cantos · jogo · menos · 8", lado: "menos" as const, band: "n" as const, rank: 0 };
  assert.equal(chooseSpecials([kept], [moved], NOW).length, 0);
  assert.equal(chooseSpecials([], [moved], NOW).length, 1);
});
test("2.ª parte: igual a outra aposta não repete, e sem conta possível é anulada", () => {
  assert.equal(sameBet("1X", "2P 1X @0-0", [0, 0]), true);
  assert.equal(sameBet("1X", "2P 1X @1-0", [1, 0]), false);
  assert.equal(canBoth("1", "2P 2 @1-0", [1, 0]), false);
  const tip = { ...pick({ market: "2P 1X @1-0" }), vivo: true, em: "2026-12-28T20:50:00Z", minuto: "HT", ao: [1, 0] } as unknown as LiveTip;
  const end = (h: number, a: number) => closeTip(tip, { id: "g1", phase: "post", detail: "FT", home: "A", away: "B", homeScore: h, awayScore: a } as unknown as MatchView, NOW);
  assert.deepEqual([end(0, 1).nula, end(1, 1).won, end(2, 1).won], [true, false, true]);
});

test("cartões amarelos: um jogo sem nenhum conta, e o nome diz quem os vê", () => {
  const row = (i: number, h: number, a: number) => [new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), i % 2 ? "A" : "B", i % 2 ? "B" : "A", h, a] as const;
  assert.equal(teamSeen(row(1, 0, 0), "amarelos", "jogo"), 0);
  const { models, jogos } = learnTeams(new Map([["x", Array.from({ length: 80 }, (_, i) => row(i, i % 4, 2))]]), undefined, undefined, CARD_STATS), means = models.get("x")!.means(0, "A", "B")!;
  assert.ok(jogos > 20 && means[0] > 1 && means[0] < 2.2);
  const g = { casa: "Porto", fora: "Braga" };
  assert.equal(teamTitle(g, { estat: "amarelos", quem: "casa", lado: "mais", meta: 2 }), "Porto vê 2 ou mais cartões amarelos");
  assert.equal(teamTitle(g, { estat: "amarelos", quem: "jogo", lado: "menos", meta: 4 }), "Menos de 4,5 cartões amarelos no jogo");
});
