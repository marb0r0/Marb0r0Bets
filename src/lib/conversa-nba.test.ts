import assert from "node:assert/strict";
import test from "node:test";
import { advanceNba, breakOf, readNbaMarket, type NbaBox, type NbaLive } from "./conversa-nba.ts";
import { EMPTY_FEED, isTip, liveGroupOf, type Feed } from "./conversa.ts";
import { advanceSports } from "./conversa-outras.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { breakKey, leftOver } from "./nba-vivo.ts";
import { nbaBoxes } from "../../server/nba-vivo.ts";

const T0 = Date.parse("2026-12-29T01:00:00Z"), HOUR = 3_600_000;
const game = (more: Partial<MultiSportEvent> = {}): MultiSportEvent => ({ id: "77", sport: "basketball", espnSlug: "nba", competition: "NBA", home: "Lakers", away: "Celtics", start: new Date(T0).toISOString(), phase: "in", detail: "Halftime", homeScore: "60", awayScore: "55", ...more });
const prova = Object.fromEntries([0, 1, 2, 3].flatMap((s) => (["s", "n", "a"] as const).map((b) => [breakKey(s, 1, b), { n: 900, previsto: 0.6, certo: 0.6 }])));
const model: NbaLive = { em: "", parte: { "0|1": 0.5 }, folga: { "0|1": 3 }, prova, jogos: 300, medias: { 77: { inicio: T0, j: { 9: ["Ana Base", [24, null, null, null]] } } } };
const box = (points: number, more: Partial<NbaBox> = {}): Map<string, NbaBox> => new Map([["77", { pausa: 1, fim: false, j: new Map([["9", [points, 1, 2, 3]]]), ...more }]]);
const go = (feed: Feed, boxes: Map<string, NbaBox>, e = game(), now = T0 + HOUR, own: NbaLive | null = model) => advanceNba(feed, { events: [e], boxes, before: feed, model: own, now });

test("pausas do jogo pelo texto do marcador", () => {
  assert.deepEqual(["End of 1st", "Halftime", "End of 3rd", "0:00 - 3rd", "Q2 08:10", "End of 2nd", "End of 4th", "7:32 - 3rd"].map(breakOf), [0, 1, 2, 2, null, null, null, null]);
});
test("quem já fez mais vai fazer mais, e um jogo desnivelado conta", () => {
  assert.ok(leftOver(0, 1, 24, 20, 3, model) > leftOver(0, 1, 24, 6, 3, model));
  assert.ok(leftOver(0, 1, 24, 12, 25, { parte: { "0|1": 0.5, "g|0|1|2": 0.8 } }) < 10);
});
test("propõe na pausa, fecha quando chega lá ou no fim, e as contas das equipas não lhe mexem", () => {
  const first = go(EMPTY_FEED, box(14)), [tip] = first.apostas, bet = readNbaMarket(tip.market)!;
  assert.ok(isTip(tip) && bet.meta > 14 && /^Ana Base marca \d+ ou mais pontos$/.test(tip.title) && tip.sport === "basketball");
  assert.equal(liveGroupOf(tip).replace(/\++$/, ""), "jogadores");
  assert.equal(go(first, box(14), game(), T0 + 2 * HOUR).apostas.length, 1, "um jogador só leva uma aposta");
  assert.equal(go(EMPTY_FEED, box(14), game(), T0 + HOUR, { ...model, prova: {} }).apostas.length, 0);
  assert.equal(go(EMPTY_FEED, box(14, { pausa: null })).apostas.length, 0);
  assert.equal(go(first, box(bet.meta, { pausa: 2 })).apostas[0].won, true, "ganha logo que chega à meta");
  const end = game({ phase: "post", detail: "Final" });
  assert.equal(go(first, box(bet.meta - 1, { pausa: null, fim: true }), end, T0 + 3 * HOUR).apostas[0].won, false);
  assert.equal(go(first, new Map(), end, T0 + 10 * HOUR).apostas[0].nula, true);
  assert.equal(advanceSports(first, { events: [end], before: first, measure: null, now: T0 + 3 * HOUR }).apostas[0].won, undefined);
});
test("só pergunta pela tabela nas pausas e quando há o que fazer", async () => {
  const asked: string[] = [], team = (id: string, homeAway: string) => ({ homeAway, team: { id } }), line = (id: string) => ({ team: { id }, statistics: [{ keys: ["minutes", "points", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "rebounds", "assists"], athletes: [{ starter: true, athlete: { id: `${id}0`, displayName: "X" }, stats: ["20", "14", "2-5", "3", "4"] }] }] });
  const fetcher = (async (url: string) => { asked.push(url); return Response.json({ header: { competitions: [{ status: { type: { state: "in", completed: false } } }] }, boxscore: { teams: [team("1", "home"), team("2", "away")], players: [line("1"), line("2")] } }); }) as unknown as typeof fetch;
  assert.equal((await nbaBoxes([game({ detail: "5:10 - 2nd" }), game({ id: "78" })], [], model, fetcher)).size, 0);
  assert.equal(asked.length, 0);
  assert.deepEqual((await nbaBoxes([game()], [], model, fetcher)).get("77")?.j.get("10"), [14, 2, 3, 4]);
  assert.equal((await nbaBoxes([game({ phase: "post" })], go(EMPTY_FEED, box(14)).apostas, model, fetcher)).size, 0, "a tabela ainda não diz que acabou");
});
