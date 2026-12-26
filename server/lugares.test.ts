import assert from "node:assert/strict";
import test from "node:test";
import { resetDadosForTests } from "./dados.ts";
import { resetLiveForTests } from "./ao-vivo.ts";
import { allPlaces, placeByName, readTable } from "./lugares.ts";

const rows = (names: string[]) => ({ tables: [{ group: "", rows: names.map((team, i) => ({ pos: i + 1, team, p: 11 })) }] });
test("lê a tabela e recusa a que vem em grupos", () => {
  assert.deepEqual(readTable(rows(["Al-Arabi(JOR)", "Al Salt"])), [["Al-Arabi", 1, 2], ["Al Salt", 2, 2]]);
  assert.deepEqual(readTable({ tables: [...rows(["A"]).tables, ...rows(["B"]).tables] }), []);
  const lines = readTable(rows(["Al-Ramtha SC", "Al-Faisaly Amman", "Dundee United", "Dundee"]));
  assert.deepEqual(placeByName(lines, "Al Ramtha"), [1, 4]);
  assert.deepEqual(placeByName(lines, "Dundee"), [4, 4]);
  assert.equal(placeByName(lines, "Leeds"), null);
});
test("junta à tabela da ESPN os campeonatos abertos e o basquetebol, e guarda o que leu", async () => {
  resetDadosForTests(); resetLiveForTests();
  const now = Date.now(), kept = new Map<string, unknown>(), asked: string[] = [];
  const store = { get: async <T>(k: string) => (kept.get(k) as T) ?? null, set: async (k: string, v: unknown) => { kept.set(k, v); } };
  const fetcher = (async (url: string) => {
    if (url.includes("standings/")) { asked.push(url); return Response.json(url.includes("jordan") ? rows(["Al-Ramtha SC", "Al-Hussein SC (Irbid)"]) : url.includes("portuguesa") ? rows(["Porto", "Lisboa e Benfica"]) : { tables: [] }); }
    if (url.endsWith("lugares.json")) return Response.json({ em: "x", lidas: {}, equipas: { "437": [1, 18, "por.1"] } });
    if (url.endsWith("jogos.json")) return Response.json({ jogos: [{ liga: "jor.1", inicio: new Date(now).toISOString(), casa: "Al Ramtha", fora: "Al Hussein" }] });
    if (url.endsWith("finais.json")) return Response.json({ ligas: { "jor.1": "jordan-premier-league" }, jogos: {} });
    return new Response("", { status: 404 });
  }) as unknown as typeof fetch;
  const { file, completo } = await allPlaces({ store, fetcher, now });
  assert.deepEqual([file?.equipas["437"], file?.equipas["jor.1|Al Ramtha"], file?.equipas["jor.1|Al Hussein"], file?.equipas["liga-portuguesa-de-basquetebol|Benfica"]], [[1, 18, "por.1"], [1, 2, "jor.1"], [2, 2, "jor.1"], [2, 2, "liga-portuguesa-de-basquetebol"]]);
  assert.equal(completo, false);
  assert.equal(asked.length, 8);
  resetLiveForTests();
  await allPlaces({ store, fetcher, now: now + 60_000 });
  assert.ok(!asked.slice(8).some((u) => u.includes("jordan")));
});
