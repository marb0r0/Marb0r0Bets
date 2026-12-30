import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { archivePicks, EMPTY_MONTH, looksLost, type ArchiveMonth } from "./arquivo.ts";
import type { SavedSportPick } from "./escolhas-modalidades.ts";
import { checkSeals, sealBlock, type SealBlock, type SealData } from "./selo.ts";

const pick = (matchId: string, kickoff: string, extra: Partial<SavedSportPick> = {}): SavedSportPick =>
  ({ day: kickoff.slice(0, 10), tier: "normais", matchId, match: "A – B", kickoff, market: "x", title: "t", selection: "t", probability: 0.7, odds: 1.4, sport: "basketball", liga: "NBA", ...extra });
const at = Date.parse("2027-01-02T12:00:00Z");

test("arquiva por mês, só depois do início, e nunca perde nem muda o que já lá está", () => {
  const files = new Map<string, ArchiveMonth>(), read = (m: string) => files.get(m) ?? EMPTY_MONTH;
  const run = (modalidades: SavedSportPick[]) => { const out = archivePicks({ ...EMPTY_MONTH, modalidades }, read, at); for (const [m, v] of out) files.set(m, v); return out.size; };
  run([pick("1", "2026-12-31T20:00:00Z"), pick("2", "2027-01-01T20:00:00Z", { won: true, score: "2–1" }), pick("3", "2027-01-02T20:00:00Z")]);
  assert.deepEqual([...files.keys()].sort(), ["2026-12", "2027-01"]);
  assert.equal(files.get("2027-01")!.modalidades.length, 1);
  // O registo curto já deitou fora as antigas e traz um resultado novo e uma adulteração.
  run([pick("1", "2026-12-31T20:00:00Z", { won: false, score: "0–1", probability: 0.2 }), pick("2", "2027-01-01T20:00:00Z", { won: false, score: "9–9" })]);
  assert.equal(files.get("2026-12")!.modalidades[0].won, false);
  assert.equal(files.get("2026-12")!.modalidades[0].probability, 0.7);
  assert.equal(files.get("2027-01")!.modalidades[0].won, true);
  assert.equal(run([]), 0);
});
test("um ficheiro que encolhe de repente não substitui o bom", () => {
  assert.equal(looksLost("historico/por.1.json", 90_000, 200), true);
  assert.equal(looksLost("historico/por.1.json", 90_000, 88_000), false);
  assert.equal(looksLost("apostas-dia.json", 90_000, 200), false);
  assert.equal(looksLost("escolhas.json", 300, 20), false);
});
test("as escolhas das outras modalidades também ficam seladas", () => {
  const hash = (t: string) => createHash("sha256").update(t).digest("hex"), blocks: SealBlock[] = [];
  const base: SealData = { livros: {}, escolhas: [pick("f", "2027-01-03T20:00:00Z")] };
  blocks.push(sealBlock(hash, blocks, base, at)!);
  // Já tinham começado quando o selo passou a incluí-las: ficam de fora em vez de acusarem uma alteração.
  const old = pick("velha", "2026-12-26T20:00:00Z", { won: true }), mine = pick("n", "2027-01-02T20:00:00Z"), twin = pick("n", "2027-01-02T20:00:00Z", { market: "y" });
  const data: SealData = { ...base, modalidades: [old, mine, twin] };
  blocks.push(sealBlock(hash, blocks, data, at)!);
  assert.deepEqual(checkSeals(hash, blocks, data).alterados, []);
  const done = { ...data, modalidades: [old, { ...mine, won: true, score: "1–0" }, twin] };
  blocks.push(sealBlock(hash, blocks, done, at + 12 * 3_600_000)!);
  assert.deepEqual(checkSeals(hash, blocks, done).alterados, []);
  assert.deepEqual(checkSeals(hash, blocks, { ...done, modalidades: [old, { ...mine, won: false, score: "1–0" }, twin] }).alterados, ["f|m-normais|n|x"]);
});

test("uma correção à mão chega ao arquivo e pode desfazer-se", () => {
  const p = { day: "2026-12-29", tier: "normais" as const, matchId: "c1", match: "A – B", kickoff: "2026-12-29T20:00:00Z", market: "1", title: "A vence", probability: 0.7, odds: 1.43, won: false, score: "0–1" }, month = (x: object) => ({ ...EMPTY_MONTH, futebol: [x as typeof p] }), at = Date.parse("2026-12-30T12:00:00Z");
  const fixed = archivePicks(month({ ...p, won: true, score: "2–1", antes: { won: false, score: "0–1" } }), () => month(p), at).get("2026-12")!;
  assert.deepEqual([fixed.futebol[0].won, fixed.futebol[0].antes], [true, { won: false, score: "0–1" }]);
  assert.deepEqual(archivePicks(month(p), () => fixed, at).get("2026-12")!.futebol[0], p);
  assert.equal(archivePicks(month({ ...p, won: true }), () => month(p), at).size, 0, "sem correção, o arquivo não muda");
});
