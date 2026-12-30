import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { stamp } from "../../scripts/selar.ts";
import type { SavedPick } from "./day-picks.ts";
import type { EvidenceRecord } from "./evidence.ts";
import { blockText, checkSeals, readSeen, rewritten, sealBlock, stable, type SealBlock, type SealData } from "./selo.ts";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const HOUR = 3_600_000, T0 = Date.parse("2026-12-25T10:00:00Z"), at = (h: number) => new Date(T0 + h * HOUR).toISOString();
const record = (hour: number): EvidenceRecord => ({ liga: "por.1", casa: "A", fora: "B", inicio: at(hour), primeira: { p: [0.5, 0.3, 0.2] }, ultima: { p: [0.5, 0.3, 0.2] }, resultado: null } as unknown as EvidenceRecord);
const pick = (id: string, hour: number): SavedPick => ({ day: "2026-12-25", tier: "normais", matchId: id, match: "A – B", kickoff: at(hour), market: "1X", title: "A ou empate", probability: 0.7, odds: 1.43 });
/** O bloco inicial é um registo antigo; os jogos do teste entram no segundo. */
const setup = () => {
  const data: SealData = { livros: { "2026-12": { agentes: [], jogos: { velho: record(-50) } } }, escolhas: [] }, blocks: SealBlock[] = [];
  const seal = (hour: number) => { const b = sealBlock(hash, blocks, data, T0 + hour * HOUR); if (b) blocks.push(b); return b; };
  seal(0);
  data.livros["2026-12"].jogos.g1 = record(5);
  data.escolhas.push(pick("g1", 5), pick("g2", 6));
  seal(1);
  return { data, blocks, seal, game: data.livros["2026-12"].jogos.g1, bad: () => checkSeals(hash, blocks, data).alterados };
};
const finish = (s: ReturnType<typeof setup>) => {
  s.game.resultado = { g: [1, 0], fecho: null, golos: [], vermelhos: [] };
  s.data.escolhas = s.data.escolhas.map((p) => ({ ...p, won: true, score: "1–0" }));
  s.seal(9);
};

test("selo: mudar antes do jogo é normal, e sem novidades não há bloco", () => {
  const s = setup();
  s.game.ultima.p = [0.6, 0.2, 0.2];
  s.data.escolhas = [pick("g1", 5), pick("g3", 7)];
  s.seal(3);
  assert.deepEqual([s.bad(), s.blocks.length, s.seal(4)], [[], 3, null]);
  finish(s);
  assert.deepEqual(s.bad(), []);
  assert.deepEqual(checkSeals(hash, s.blocks.slice(1), { livros: {}, escolhas: s.data.escolhas }).alterados, [], "pode conferir-se a meio da corrente");
});

test("selo: acusa qualquer número antigo que mude, e não volta a selá-lo", () => {
  const edits: Array<[string, (s: ReturnType<typeof setup>) => void]> = [
    ["p|2026-12|g1", (s) => { s.game.ultima.p = [0.9, 0.05, 0.05]; }],
    ["r|2026-12|g1", (s) => { s.game.resultado!.g = [0, 1]; }],
    ["r|2026-12|g1", (s) => { s.game.anulado = true; }],
    ["e|normais|g1", (s) => { s.data.escolhas[0].probability = 0.9; }],
    ["f|normais|g1", (s) => { s.data.escolhas[0].won = false; }],
    ["p|2026-12|velho", (s) => { s.data.livros["2026-12"].jogos.velho.primeira.p = [1, 0, 0]; }],
    ["p|2026-12|g1", (s) => { delete s.data.livros["2026-12"].jogos.g1; }],
    ["p|2026-12|novo", (s) => { s.data.livros["2026-12"].jogos.novo = record(4); }],
  ];
  for (const [key, edit] of edits) {
    const s = setup();
    finish(s);
    edit(s);
    assert.ok(s.bad().includes(key), key);
    s.seal(12);
    assert.ok(s.bad().includes(key), `${key} continua a acusar depois de outra recolha`);
  }
});

test("selo: um bloco mudado, apagado ou selado fora de horas parte a corrente", () => {
  const edited = setup();
  edited.blocks[1].itens["p|2026-12|g1"] = "x@1";
  assert.ok(edited.bad().includes("bloco 1"));
  const removed = setup();
  finish(removed);
  removed.blocks.splice(1, 1);
  assert.ok(removed.bad().some((k) => k.startsWith("bloco")));
  const late = setup();
  finish(late);
  late.game.ultima.p = [0.9, 0.05, 0.05];
  const honest = sealBlock(hash, [], { livros: late.data.livros, escolhas: [] }, T0 + 12 * HOUR)!;
  const block = { n: 3, em: at(12), anterior: late.blocks[2].selo, itens: { "p|2026-12|g1": honest.itens["p|2026-12|g1"] } };
  late.blocks.push({ ...block, selo: hash(blockText(block)) });
  assert.ok(late.bad().includes("p|2026-12|g1"), "selar de novo depois do jogo não limpa a alteração");
});

test("selo: jogo adiado ou remarcado não é uma alteração", () => {
  const s = setup();
  s.game.anulado = true;
  s.data.escolhas = [pick("g1", 5)];
  s.seal(8);
  assert.deepEqual([s.bad(), checkSeals(hash, s.blocks, s.data).retiradas], [[], 1]);
  s.data.livros["2026-12"].jogos.g1 = record(40);
  s.data.escolhas = [pick("g1", 40)];
  s.seal(20);
  assert.deepEqual(s.bad(), []);
});

test("selo: o aparelho nota quando a corrente é refeita", () => {
  const a = "a".repeat(64), b = "b".repeat(64), seen = readSeen({ getItem: () => JSON.stringify({ n: 4, selo: a }) });
  assert.deepEqual([rewritten(seen, a, 9), rewritten(seen, b, 9), rewritten(seen, null, 2), rewritten(seen, null, 9), rewritten(null, null, 0)], [false, true, true, false, false]);
  assert.equal(readSeen({ getItem: () => "{mau" }), null);
  assert.equal(stable({ b: 1, a: undefined, c: [undefined, "é"] }), '{"b":1,"c":[null,"é"]}');
});

test("carimbo: usa o segundo calendário se o primeiro falhar e só envia o código", async () => {
  const sent: number[] = [], seal = "ab".repeat(32);
  const file = await stamp(seal, (async (url: string, init: RequestInit) => {
    sent.push((init.body as Buffer).length);
    return url.includes("a.pool") ? new Response("", { status: 500 }) : new Response(Buffer.alloc(60, 1));
  }) as unknown as typeof fetch);
  assert.deepEqual(sent, [32, 32]);
  assert.equal(file!.subarray(33, 65).toString("hex"), seal);
  assert.equal(await stamp(seal, (async () => { throw new Error("sem rede"); }) as unknown as typeof fetch), null);
});

test("um resultado posto pelo administrador não acusa alteração da aposta", async () => {
  const { createHash } = await import("node:crypto"), { applyManual } = await import("./resultado-manual.ts");
  const hash = (text: string) => createHash("sha256").update(text).digest("hex"), start = Date.parse("2026-12-30T12:00:00Z");
  const pick = { day: "2026-12-30", tier: "normais" as const, matchId: "1", match: "A – B", kickoff: new Date(start).toISOString(), market: "1", title: "A vence", probability: 0.7, odds: 1.43 };
  const first = sealBlock(hash, [], { livros: {}, escolhas: [pick] }, start - 3_600_000)!, escolhas = applyManual([pick], [{ chave: "1|A vence", won: true, em: new Date(start).toISOString(), de: "dono" }]);
  const second = sealBlock(hash, [first], { livros: {}, escolhas }, start + 6 * 3_600_000)!;
  assert.deepEqual(Object.keys(second.itens), ["f|normais|1"]);
});

test("uma correção à mão não acusa adulteração, porque o resultado selado continua guardado", async () => {
  const { createHash } = await import("node:crypto"), { applyManual } = await import("./resultado-manual.ts");
  const hash = (text: string) => createHash("sha256").update(text).digest("hex"), start = Date.parse("2026-12-30T12:00:00Z"), em = new Date(start).toISOString();
  const pick = { day: "2026-12-30", tier: "normais" as const, matchId: "1", match: "A – B", kickoff: em, market: "1", title: "A vence", probability: 0.7, odds: 1.43 }, lost = { ...pick, won: false, score: "0–1" };
  const first = sealBlock(hash, [], { livros: {}, escolhas: [pick] }, start - 3_600_000)!, second = sealBlock(hash, [first], { livros: {}, escolhas: [lost] }, start + 3 * 3_600_000)!;
  const fixed = applyManual([lost], [{ chave: "1|A vence", won: true, score: "2–1", em, de: "dono", corrige: true }]);
  assert.equal(fixed[0].won, true);
  assert.deepEqual(checkSeals(hash, [first, second], { livros: {}, escolhas: fixed }).alterados, []);
  assert.deepEqual(checkSeals(hash, [first, second], { livros: {}, escolhas: [{ ...lost, won: true }] }).alterados, ["f|normais|1"], "trocar o número às escondidas continua a acusar");
});
