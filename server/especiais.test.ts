import assert from "node:assert/strict";
import test from "node:test";
import { specialRecord, trustedKinds, type SpecialFile, type SpecialPick } from "../src/lib/especiais.ts";
import { followMultis } from "../src/lib/multiplas-vivo.ts";
import { buildMultis, legKey, settleMultis, type MultiPick } from "../src/lib/multiplas.ts";
import { followSpecials, markTold, specialsNow } from "./especiais.ts";
import type { Store } from "./memoria.ts";

const T0 = Date.parse("2026-12-28T20:00:00Z"), MINUTE = 60_000;
const memory = (): Store => { const map = new Map<string, unknown>(); return { get: async <T>(k: string) => (map.get(k) as T) ?? null, set: async (k, v) => { map.set(k, structuredClone(v)); } }; };
const pick = (more: Partial<SpecialPick> = {}): SpecialPick => ({ day: "2026-12-28", tier: "normais", matchId: "11", match: "A – B", kickoff: new Date(T0).toISOString(), market: "cantos · jogo · mais · 9", title: "Mais de 8,5 cantos no jogo", probability: 0.76, odds: 1.32, fonte: "equipas", estat: "cantos", meta: 9, lado: "mais", quem: "jogo", liga: "Liga Portugal", ligaId: "por.1", porque: "", ...more });
const file = (escolhas: SpecialPick[]) => async (): Promise<SpecialFile> => ({ em: "", desde: "", escolhas, prova: {}, jogos: {} });
const team = (homeAway: string, corners: number) => ({ homeAway, team: { id: homeAway }, statistics: [{ name: "wonCorners", displayValue: String(corners) }] });
const over = (more = {}) => ({ header: { competitions: [{ status: { type: { name: "STATUS_FULL_TIME", state: "post", completed: true } } }] }, boxscore: { teams: [team("home", 6), team("away", 4)] }, ...more });

test("fecha os cantos logo depois do fim, com uma confirmação, e a página já o mostra", async () => {
  const store = memory(), load = file([pick(), pick({ matchId: "12", market: "x", kickoff: new Date(T0 + 86_400_000).toISOString() })]), asked: string[] = [];
  const fetcher = (async (url: string) => { asked.push(String(url)); return Response.json(over()); }) as typeof fetch, options = { store, load, fetcher };
  await followSpecials(T0 + 60 * MINUTE, () => undefined, options);
  assert.equal(asked.length, 0, "a meio do jogo não pergunta");
  assert.equal((await followSpecials(T0 + 112 * MINUTE, () => undefined, options))!.escolhas[0].won, undefined, "à primeira só toma nota de que acabou");
  await followSpecials(T0 + 113 * MINUTE, () => undefined, options);
  assert.equal(asked.length, 1, "não insiste a cada minuto");
  const done = (await followSpecials(T0 + 117 * MINUTE, () => undefined, options))!.escolhas[0];
  assert.deepEqual([done.won, done.fez, asked[0].includes("soccer/por.1/summary?event=11")], [true, 10, true]);
  assert.equal((await specialsNow({ store, load }))!.escolhas[0].won, true);
  await followSpecials(T0 + 130 * MINUTE, () => undefined, options);
  assert.equal(asked.length, 2, "depois de fechada não pergunta mais");
});
test("prolongamento e falhas de rede não fecham nada", async () => {
  const extra = { header: { competitions: [{ status: { type: { name: "STATUS_FINAL_AET", state: "post", completed: true } } }] } }, store = memory();
  for (const at of [112, 118, 124]) assert.equal((await followSpecials(T0 + at * MINUTE, () => undefined, { store, load: file([pick()]), fetcher: (async () => Response.json(over(extra))) as typeof fetch }))!.escolhas[0].won, undefined);
  const broken = await followSpecials(T0 + 112 * MINUTE, () => undefined, { store: memory(), load: file([pick()]), fetcher: (async () => { throw new Error("rede"); }) as typeof fetch });
  assert.equal(broken!.escolhas[0].won, undefined);
});
test("avisa uma vez quando o jogador não está no onze ou está dado como ausente", async () => {
  const eleven = (from: number) => ({ roster: Array.from({ length: 11 }, (_, i) => ({ starter: true, athlete: { id: String(from + i) } })) });
  const list = [pick({ fonte: "futebol", estat: "remates", quem: "500", market: "a", title: "X faz 2 ou mais remates" }), pick({ fonte: "futebol", estat: "remates", quem: "3", market: "b" }), pick({ matchId: "13", fonte: "nba", estat: "pontos", quem: "77", market: "c" }), pick({ matchId: "14", fonte: "nfl", estat: "passe", quem: "GoffJa00", market: "d", title: "Jared Goff faz 200 ou mais jardas de passe" })];
  const fetcher = (async (url: string) => Response.json(String(url).includes("soccer") ? { rosters: [eleven(0), eleven(100)] } : { injuries: [{ injuries: [{ status: "Out", athlete: { id: "77", displayName: "Y" } }, { status: "Out", athlete: { id: "9" } }, { status: "Questionable", athlete: { id: "1", displayName: "Jared Goff" } }] }] })) as typeof fetch;
  const options = { store: memory(), load: file(list), fetcher }, first = await followSpecials(T0 - 50 * MINUTE, () => undefined, options), again = await followSpecials(T0 - 40 * MINUTE, () => undefined, options);
  assert.deepEqual(first!.ausentes.map((p) => p.market).sort(), ["a", "c"]);
  assert.equal(again!.ausentes.length, 2, "enquanto o aviso não sair, continua por dar");
  await markTold(again!.ausentes, options.store);
  assert.equal((await followSpecials(T0 - 39 * MINUTE, () => undefined, options))!.ausentes.length, 0);
  const forgetful: Store = { get: async () => null, set: async () => { throw new Error("cheia"); } };
  assert.equal((await followSpecials(T0 - 50 * MINUTE, () => undefined, { ...options, store: forgetful }))!.ausentes.length, 0, "sem memória não se repete o aviso a cada minuto");
  assert.deepEqual(again!.escolhas.map((p) => p.fora ?? false), [true, false, true, false]);
  assert.equal((await followSpecials(T0 - 50 * MINUTE, () => undefined, { ...options, store: memory(), fetcher: (async () => Response.json({ rosters: [{ roster: [] }, { roster: [] }] })) as typeof fetch }))!.ausentes.length, 0, "sem os onzes ainda não se sabe");
});
test("troca o ausente por outra do mesmo jogo, só com quem está no onze, e a troca fecha como as outras", async () => {
  const eleven = (from: number) => ({ roster: Array.from({ length: 11 }, (_, i) => ({ starter: true, athlete: { id: String(from + i) } })) });
  const player = (quem: string, probability: number, title = `Jogador ${quem} faz 1 ou mais remates`) => pick({ fonte: "futebol", estat: "remates", quem, meta: 1, market: `remates · ${quem} · 1`, title, probability });
  const store = memory(), book = async (): Promise<SpecialFile> => ({ em: "", desde: "", escolhas: [player("500", 0.77), player("3", 0.6)], reservas: [player("700", 0.77), player("4", 0.62), player("5", 0.75)], prova: {}, jogos: {} });
  const before = await followSpecials(T0 - 50 * MINUTE, () => undefined, { store, load: book, fetcher: (async () => Response.json({ rosters: [eleven(0), eleven(100)] })) as typeof fetch });
  assert.deepEqual([before!.ausentes.map((p) => [p.quem, p.entra]), before!.escolhas.filter((p) => p.troca).map((p) => [p.quem, p.troca])], [[["500", "Jogador 5 faz 1 ou mais remates"]], [["5", "11|remates · 500 · 1"]]]);
  const squad = { roster: [{ starter: true, athlete: { id: "5", displayName: "J5" }, stats: [{ name: "totalShots", value: 2 }] }, ...Array.from({ length: 10 }, (_, i) => ({ starter: true, athlete: { id: `x${i}`, displayName: "N" }, stats: [{ name: "totalShots", value: 0 }] }))] };
  const end = { ...over(), rosters: [{ team: { id: "home" }, ...squad }, { team: { id: "away" }, roster: squad.roster.map((x, i) => ({ ...x, athlete: { id: `y${i}`, displayName: "N" } })) }] }, options = { store, load: book, fetcher: (async () => Response.json(end)) as typeof fetch };
  await followSpecials(T0 + 112 * MINUTE, () => undefined, options);
  const last = await followSpecials(T0 + 118 * MINUTE, () => undefined, options);
  assert.equal(last!.escolhas.find((p) => p.troca)!.won, true);
  assert.equal((await specialsNow({ store, load: book }))!.escolhas.length, 3);
});
test("trocas: hipótese parecida, nada em pausa, e uma leitura falhada não as apaga", async () => {
  const eleven = (from: number) => ({ roster: Array.from({ length: 11 }, (_, i) => ({ starter: true, athlete: { id: String(from + i) } })) });
  const player = (quem: string, probability: number) => pick({ fonte: "futebol", estat: "remates", quem, meta: 1, market: `remates · ${quem} · 1`, title: `Jogador ${quem} faz 1 ou mais remates`, probability });
  const book = (spare: number) => async (): Promise<SpecialFile> => ({ em: "", desde: "", escolhas: [player("500", 0.77)], reservas: [player("5", spare)], prova: {}, jogos: {} });
  const fetcher = (async () => Response.json({ rosters: [eleven(0), eleven(100)] })) as typeof fetch, at = T0 - 50 * MINUTE;
  assert.equal((await followSpecials(at, () => undefined, { store: memory(), load: book(0.3), fetcher }))!.ausentes[0].entra, undefined);
  const store = memory(), options = { store, load: book(0.75), fetcher };
  await followSpecials(at, () => undefined, options);
  const shown = await specialsNow(options);
  assert.deepEqual([shown!.escolhas.length, shown!.reservas], [2, undefined]);
  const down = { get: async () => { throw new Error("rede"); }, set: async () => { throw new Error("não devia gravar"); } };
  assert.equal((await followSpecials(at, () => undefined, { ...options, store: down }))!.ausentes.length, 0);
  process.env.RECOMMENDATIONS_PAUSED = "1";
  try { assert.equal((await specialsNow(options))!.escolhas.length, 0); } finally { delete process.env.RECOMMENDATIONS_PAUSED; }
});
test("múltiplas: só entram depois da prova, uma por múltipla, e fecham com os números do jogo", () => {
  const past = (n: number, won: number) => Array.from({ length: n }, (_, i) => pick({ matchId: `p${i}`, won: i < won }));
  const mixed = [...past(80, 66), ...past(20, 5).map((p) => ({ ...p, fonte: "nfl" as const, estat: "td" as const }))];
  assert.deepEqual([past(59, 59), past(60, 47), past(60, 44), mixed].map((list) => [...trustedKinds(list)]), [[], ["equipas|cantos"], [], ["equipas|cantos"]]);
  const noon = Date.parse("2026-12-28T12:00:00Z"), esp = (id: string): MultiPick => ({ ...pick({ matchId: id }), esp: true }), usual = (id: string): MultiPick => ({ ...pick({ matchId: id, market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.88 }), firme: true });
  const made = buildMultis([esp("1"), esp("2"), usual("3"), usual("4")], [], noon);
  assert.ok(made.length > 0 && made.every((m) => m.pernas.filter((l) => l.esp).length <= 1) && made.some((m) => m.pernas.some((l) => l.esp)));
  const m = made.find((x) => x.pernas.some((l) => l.esp))!, leg = m.pernas.find((l) => l.esp)!, closed = [{ ...pick({ matchId: leg.matchId }), won: false, score: "7" }];
  assert.equal(followMultis([m], { matches: new Map(), specials: closed, now: T0 })[0].won, false);
  assert.equal(settleMultis([m], { football: () => ({}), voided: new Set(), sports: null, specials: closed as MultiPick[] }, T0)[0].pernas.find((l) => legKey(l) === legKey(leg))!.won, false);
});
test("acerto por tipo: junta por desporto e não conta as anuladas", () => {
  assert.deepEqual(specialRecord([pick({ won: true }), pick({ won: false }), pick({ nula: true }), pick({ fonte: "nba", estat: "pontos", won: true })]).map((r) => [r.nome, r.certas, r.n]), [["Cantos, equipas", 1, 2], ["Pontos, NBA", 1, 1]]);
});

test("com o relógio atrasado, um jogo acabado há muito fecha logo na primeira pergunta", async () => {
  const fetcher = (async () => Response.json(over())) as typeof fetch;
  const done = await followSpecials(T0 + 140 * MINUTE, () => undefined, { store: memory(), load: file([pick()]), fetcher });
  assert.equal(done!.escolhas[0].won, true);
});
