import assert from "node:assert/strict";
import test from "node:test";
import { entriesOf, groupByGame, notCancelled, passes, tallyOf, type GameInfo } from "./lista-prognosticos.ts";
import type { SpecialPick } from "./especiais.ts";
import type { LivePick } from "./registo-vivo.ts";

const NOW = Date.parse("2026-12-28T15:00:00Z"), at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const pick = (matchId: string, h: number, more: Partial<LivePick> = {}): LivePick => ({ day: "2026-12-28", tier: "normais", matchId, match: "A – B", kickoff: at(h), market: "1", title: "A vence", probability: 0.7, odds: 1.43, ...more });
const info = (h: number, more: Partial<GameInfo> = {}): GameInfo => ({ sport: "football", fase: "pre", casa: "A", fora: "B", inicio: at(h), liga: "Liga", logos: [null, null], marcador: "", detalhe: "", ...more });
const special = { ...pick("1", 3, { market: "cantos · jogo", title: "Mais de 8,5 cantos no jogo" }), fonte: "equipas", estat: "cantos", meta: 9, lado: "mais", quem: "jogo", liga: "Liga", porque: "x" } as unknown as SpecialPick;
const live = { ...pick("2", -1, { market: "Over 1,5", title: "Mais de 1,5 golos" }), vivo: true, minuto: "30'", ao: [1, 0], porque: "y" } as unknown as LivePick;
const list = entriesOf({ day: "2026-12-28", futebol: [pick("1", 3), pick("4", -5, { won: true, score: "2–0" }), pick("9", 3, { day: "2026-12-29" })], outras: [pick("3", -1, { sport: "basketball", agora: { marcador: "50–48", detalhe: "Q3", decidida: null } }), pick("5", 1, { sport: "hockey" })], vivo: [live], especiais: [special, { ...special, nula: true, market: "z" }] });

test("junta tudo por jogo: a decorrer com o futebol à frente, depois por hora, e no fim os acabados", () => {
  const groups = groupByGame(list, new Map([["2", info(-1, { fase: "in", marcador: "1–0" })], ["1", info(3)]]), NOW);
  assert.deepEqual(groups.map((g) => [g.id, g.fase]), [["2", "in"], ["3", "in"], ["5", "pre"], ["1", "pre"], ["4", "post"]]);
  assert.deepEqual(groups.find((g) => g.id === "1")!.apostas.map((e) => e.origem), ["antes", "especial"]);
  assert.equal(groups.at(-1)!.marcador, "2–0");
  assert.equal(groups[0].apostas[0].quando, "30', estava 1–0");
});
test("filtros por desporto, tipo e categoria, e a contagem bate certo", () => {
  const n = (f: Partial<Parameters<typeof passes>[1]>) => list.filter((e) => passes(e, { desporto: "all", tipo: "tudo", risco: "all", ...f })).length;
  assert.deepEqual([n({}), n({ desporto: "football" }), n({ desporto: "hockey" }), n({ tipo: "vivo" }), n({ tipo: "especial" }), n({ risco: "fortes" })], [6, 4, 1, 1, 1, 0]);
  assert.deepEqual(tallyOf(list.map((e) => e.pick)), { total: 6, certas: 1, erradas: 0, abertas: 5 });
});
test("um jogo que já devia ter começado e não tem marcador fica à espera", () => {
  assert.equal(groupByGame(list.filter((e) => e.pick.matchId === "2"), new Map([["2", info(-1)]]), NOW)[0].fase, "espera");
});

test("a aposta ao vivo entra no cartão do jogo, à frente enquanto ele decorre, e sai se for cancelada", () => {
  const sent = (market: string, em: string) => ({ ...live, market, title: market, em }) as unknown as LivePick, vivo = [sent("a", "2026-12-28T12:00:00Z"), sent("b", "2026-12-28T12:20:00Z")];
  const list = (fase: "in" | "post", cancelled: string[] = []) => groupByGame(entriesOf({ day: "2026-12-28", futebol: [pick("2", -1)], outras: [], vivo: notCancelled(vivo, cancelled), especiais: [] }), new Map<string, GameInfo>([["2", { sport: "football", fase, casa: "A", fora: "B", inicio: at(-1), liga: "", logos: [null, null], marcador: "1–0", detalhe: "" }]]), Date.parse(at(0))).map((g) => g.apostas.map((e) => e.pick.market));
  assert.deepEqual(list("in"), [["b", "a", "1"]]);
  assert.deepEqual(list("post"), [["1", "b", "a"]]);
  assert.deepEqual(list("in", ["t:2|b"]), [["a", "1"]]);
});

test("a parte do jogo não aparece em inglês", () => {
  const when = (minuto: string, sport?: string) => entriesOf({ day: "2026-12-28", futebol: [], outras: [], vivo: [{ ...live, minuto, sport } as unknown as LivePick], especiais: [] })[0].quando;
  assert.equal(when("2nd", "tennis"), "2.º set, estava 1–0");
  assert.equal(when("3rd", "hockey"), "3.º período, estava 1–0");
  assert.equal(when("30'"), "30', estava 1–0");
});

test("um jogo adiado diz que foi adiado em vez de \"Fim\"", () => {
  const show = (detalhe: string) => groupByGame(list.filter((e) => e.pick.matchId === "2"), new Map<string, GameInfo>([["2", { ...info(-1), fase: "post", detalhe }]]), NOW)[0].detalhe;
  assert.deepEqual([show("Adiado"), show("FT")], ["Adiado", ""]);
});
