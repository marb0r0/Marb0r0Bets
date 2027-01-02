import assert from "node:assert/strict";
import test from "node:test";
import { earlyBets, learnPace, paceBets, remaining, timedCornerLeagues, type Curve, type Known } from "./cantos-vivo.ts";
import { advancePace, isPaceModel, paceState, type PaceModel } from "./conversa-cantos.ts";
import { EMPTY_FEED, isTip, liveGroupOf, type Feed } from "./conversa.ts";
import { liveCounts, type MatchView } from "./football.ts";
import { paceTitle } from "./lances-nome.ts";

let seed = 7;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const poisson = (mean: number) => { const stop = Math.exp(-mean); let k = 0, p = 1; do { k += 1; p *= rand(); } while (p > stop); return k - 1; };
const flat: Curve = Array.from({ length: 91 }, (_, i) => i / 90);

test("quanto falta: baixa com o tempo, sobe com o que já se viu e com quem está a perder", () => {
  const at = (minuto: number, vistos: [number, number], golos: [number, number] = [0, 0]) => remaining("cantos", [5, 5], flat, { minuto, vistos, golos });
  assert.ok(at(30, [2, 2])[0] > at(60, [3, 3])[0]);
  assert.ok(at(45, [6, 0])[0] > at(45, [1, 0])[0]);
  assert.ok(at(45, [2, 2], [0, 1])[0] > at(45, [2, 2])[0] && at(45, [2, 2], [0, 1])[1] < at(45, [2, 2])[1]);
  assert.equal(at(90, [4, 4])[0], 0);
  const reds = remaining("cantos", [5, 5], flat, { minuto: 45, vistos: [2, 2], golos: [0, 0], vermelhos: [1, 0] });
  assert.ok(reds[0] < at(45, [2, 2])[0] * 0.75 && reds[1] > at(45, [2, 2])[1] * 1.3);
});
test("a prova mede cada jogo antes de aprender com ele e cumpre o prometido em jogos inventados", () => {
  const games: Known[] = Array.from({ length: 700 }, (_, i) => { const means: [number, number] = [3 + rand() * 4, 3 + rand() * 4], marks = means.flatMap((m, s) => Array.from({ length: poisson(m) }, () => (1 + Math.floor(rand() * 90)) * 2 + s)); return { pace: { at: i, liga: "x", casa: "A", fora: "B", cantos: marks, remates: null, alvo: null }, golos: [], means: { cantos: means } }; });
  const { prova, curvas, jogos } = learnPace(games);
  assert.equal(jogos, 550);
  assert.ok(Math.abs(curvas.cantos[45] - 0.5) < 0.04);
  for (const [key, c] of Object.entries(prova)) if (c.n > 900) assert.ok(Math.abs(c.certo - c.previsto) < 0.05, `${key}: ${c.certo} para ${c.previsto}`);
  assert.ok(earlyBets([5, 5], curvas.cantos).some((b) => b.quem === "jogo" && b.lado === "mais" && b.meta === 1));
});
test("nomes e contagem", () => {
  const name = (estat: string, quem: "casa" | "jogo", lado: "mais" | "menos", meta: number) => paceTitle("Porto", "Braga", { estat, quem, lado, meta });
  assert.deepEqual([name("cedo", "jogo", "mais", 1), name("cedo", "jogo", "menos", 0), name("cedo", "casa", "mais", 1), name("cedo", "casa", "menos", 0), name("alvo", "casa", "mais", 4), name("cantos", "jogo", "menos", 9)],
    ["Pelo menos 1 canto antes do minuto 10", "Nenhum canto antes do minuto 10", "Porto tem pelo menos 1 canto antes do minuto 10", "Porto sem cantos antes do minuto 10", "Porto faz 4 ou mais remates à baliza", "Menos de 9,5 cantos no jogo"]);
  const s = (corners: string, shots: string) => [{ name: "wonCorners", displayValue: corners }, { name: "totalShots", displayValue: shots }];
  assert.deepEqual(liveCounts(s("3", "5"), s("0", "2")), { cantos: [3, 0], remates: [5, 2] });
  assert.equal(liveCounts(s("0", "0"), s("0", "0")), null, "um jogo que a fonte não conta");
  assert.deepEqual([paceState("LC cantos jogo mais 9", { cantos: [5, 4] }, false), paceState("LC cantos jogo mais 9", { cantos: [4, 4] }, false), paceState("LC cantos jogo mais 9", { cantos: [4, 4] }, true), paceState("LC cantos casa menos 4", { cantos: [5, 0] }, false), paceState("LC cantos casa menos 4", { cantos: [4, 9] }, true), paceState("LC cantos casa menos 4", undefined, true)], [true, null, false, false, true, null]);
});

const T0 = Date.parse("2026-12-28T20:40:00Z");
const game = (more: Partial<MatchView> = {}) => ({ id: "1", league: "Liga Portugal", leagueId: "por.1", home: "Porto", away: "Braga", kickoff: "2026-12-28T20:00:00Z", phase: "in", detail: "40'", homeScore: 0, awayScore: 0, lances: { cantos: [3, 2], remates: [6, 4], alvo: [2, 1] }, ...more }) as unknown as MatchView;
const sure = Object.fromEntries(["cantos", "remates", "alvo"].flatMap((s) => ["jogo", "equipa"].flatMap((q) => ["mais", "menos"].flatMap((l) => ["s", "n", "a"].map((b) => [`vivo|${s}|${q}|${l}|${b}`, { n: 3000, previsto: 0.6, certo: 0.6 }])))));
const model: PaceModel = { em: "", curvas: { cantos: flat, remates: flat, alvo: flat }, folgas: {}, prova: sure, jogos: 500, medias: { "1": { cantos: [5, 4.5], alvo: [5, 4] } } };
test("ao vivo: propõe uma por jogo, só com prova, e fecha quando o número é confirmado", () => {
  const go = (feed: Feed, before: Feed, m: MatchView, now: number, use: PaceModel | null = model) => advancePace(feed, { matches: [m], before, model: use, now });
  const first = go(EMPTY_FEED, EMPTY_FEED, game(), T0), tip = first.apostas[0];
  assert.equal(first.apostas.length, 1);
  assert.ok(isTip(tip) && liveGroupOf(tip).startsWith("lances") && /Já houve \d+/.test(tip.porque));
  assert.equal(go(first, first, game({ detail: "60'" }), T0 + 20 * 60_000).apostas.length, 1, "uma por jogo");
  for (const m of [game({ detail: "10'" }), game({ detail: "80'" }), game({ detail: "45'+2'" }), game({ detail: "45'" }), game({ lances: undefined }), game({ vermelhos: [1, 0] }), game({ vermelhos: [1, 1] }), game({ id: "2" })]) assert.equal(go(EMPTY_FEED, EMPTY_FEED, m, T0).apostas.length, 0);
  assert.equal(go(EMPTY_FEED, EMPTY_FEED, game(), T0, { ...model, prova: {} }).apostas.length, 0);
  const ten = Object.fromEntries(Object.entries(sure).map(([k, c]) => [k.replace("vivo", "dez"), { ...c, n: 1600 }])), short = go(EMPTY_FEED, EMPTY_FEED, game({ vermelhos: [1, 0] }), T0, { ...model, prova: ten });
  assert.ok(/Porto joga com menos um/.test(short.apostas[0].porque), "com expulsão só sai com a prova própria");
  const own: Feed = { ...EMPTY_FEED, apostas: [{ ...tip, market: "LC cantos jogo mais 6", title: "Mais de 5,5 cantos no jogo" }] }, six = game({ lances: { cantos: [4, 2] } });
  const seen = go(own, own, six, T0 + 60_000), sure_ = go(seen, seen, six, T0 + 180_000);
  assert.deepEqual([seen.apostas[0].won, sure_.apostas[0].won], [undefined, true]);
  const back = go(seen, seen, game(), T0 + 180_000);
  assert.equal(back.apostas[0].won, undefined, "o canto foi corrigido");
  const end = game({ phase: "post", detail: "FT" }), last = go(own, own, end, T0 + 4_000_000);
  assert.equal(go(last, last, end, T0 + 4_100_000).apostas[0].won, false);
  const extra = game({ detail: "100'", lances: { cantos: [6, 5] } }), first_ = go(own, own, extra, T0 + 3_600_000);
  assert.equal(go(first_, first_, extra, T0 + 3_700_000).apostas[0].won, undefined, "no prolongamento não se decide");
  assert.deepEqual([isPaceModel({}), isPaceModel(null), isPaceModel(model)], [false, false, true]);
  assert.equal(advancePace(EMPTY_FEED, { matches: [game()], before: EMPTY_FEED, model, now: T0, evitar: new Set(["1"]) }).apostas.length, 0);
  assert.equal(go(own, own, game({ phase: "post", detail: "AET" }), T0 + 4_000_000).apostas[0].nula, true);
});
test("cantos antes do minuto 10 só onde a fonte diz o minuto", () => {
  const now = Date.UTC(2027, 0, 2), many = (liga: string, n: number, cantos: number[] | null, days = 5) => Array.from({ length: n }, () => ({ at: now - days * 86_400_000, liga, cantos }));
  const leagues = timedCornerLeagues([...many("eng.1", 20, [4]), ...many("ksa.1", 20, null), ...many("eng.3", 1, [4]), ...many("old", 20, [4], 90), ...many("meio", 10, [4]), ...many("meio", 10, null)], now);
  assert.deepEqual([...leagues], ["eng.1"]);
});
