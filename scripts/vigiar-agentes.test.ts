import assert from "node:assert/strict";
import test from "node:test";
import { agentState, stoppedAgents, type AgentFile } from "../src/lib/agentes-aprender.ts";
import { resetDadosForTests } from "../server/dados.ts";
import { watchLearning } from "../server/avisos.ts";
import { watchAgents } from "./vigiar-agentes.ts";

const T0 = Date.parse("2027-01-02T10:00:00Z"), H = 3_600_000;
function disk(files: Record<string, unknown>) {
  const lines: string[] = [], read = <T,>(name: string, fallback: T): T => (name in files ? structuredClone(files[name]) as T : fallback);
  return { files, lines, run: (now: number, failures: Record<string, string> = {}) => watchAgents({ read, write: (name, value) => { files[name] = value; }, log: (l) => lines.push(l), now: new Date(now) }, failures) };
}
const council = (jogos: number, peso: number, em: string) => ({ v: 1, em, grupos: { campeonatos: { jogos, especialistas: [{ peso }] } } }), row = (f: AgentFile, id: string) => f.grupos.find((g) => g.id === id)!;

test("nota quando um agente aprende, e não se deixa enganar por uma data nova", () => {
  const d = disk({ "conselho.json": council(100, 0.1, "2027-01-02T09:00:00Z") });
  assert.equal(row(d.run(T0), "conselho").em, "2027-01-02T09:00:00Z");
  d.files["conselho.json"] = council(100, 0.1, "2027-01-02T11:00:00Z"); assert.equal(row(d.run(T0 + H), "conselho").em, "2027-01-02T09:00:00Z", "só mudou a data");
  d.files["conselho.json"] = council(103, 0.12, "2027-01-02T12:00:00Z"); const after = row(d.run(T0 + 2 * H), "conselho"); assert.equal(after.novos, 3); assert.equal(after.em, new Date(T0 + 2 * H).toISOString());
});
test("uma falha não apaga o que se sabia; três seguidas dão o alarme e um acerto limpa-o", () => {
  const d = disk({ "conselho.json": council(100, 0.1, "2027-01-02T09:00:00Z") }); d.run(T0);
  for (let i = 1; i <= 3; i++) { const g = row(d.run(T0 + i * H, { conselho: "HTTP 500" }), "conselho"); assert.equal(g.casos, 100); assert.equal(g.falhas, i); assert.equal(agentState(g, T0 + i * H), i < 3 ? "aprende" : "falhou"); assert.equal(g.visto, new Date(T0).toISOString()); }
  assert.equal(row(d.run(T0 + 4 * H), "conselho").falhas, 0);
});
test("dá por parado quem não muda há dias, ou todos sem recolhas", () => {
  const d = disk({ "conselho.json": council(100, 0.1, "2027-01-02T09:00:00Z") }), file = d.run(T0);
  assert.deepEqual(stoppedAgents(file, T0 + 11 * H), []); assert.deepEqual(stoppedAgents(file, T0 + 13 * H), ["todos"]);
  assert.deepEqual(stoppedAgents({ ...file, em: new Date(T0 + 100 * H).toISOString() }, T0 + 100 * H), ["Conselho do futebol"]);
});
test("avisa só o administrador, e uma vez por motivo", async () => {
  resetDadosForTests(); const kept = new Map<string, unknown>(), sent: string[] = [], prefs = { silencio: null, semDesportos: [], semEquipas: [] }, device = (dono: boolean) => ({ s: { endpoint: dono ? "dono" : "outro" }, prefs, favoritos: [], jogos: [], ...(dono ? { dono } : {}) });
  const store = { get: async <T,>(k: string) => (kept.get(k) as T) ?? null, set: async (k: string, v: unknown) => void kept.set(k, v) };
  const { storeDevices } = { storeDevices: (v: unknown) => { for (const k of ["aparelhos", "registo", "devices"]) kept.set(k, v); } }; storeDevices({ a: device(true), b: device(false) });
  const late: AgentFile = { em: new Date(T0 - 20 * H).toISOString(), grupos: [{ id: "conselho", nome: "x", casos: 1, novos: 0, em: "", visto: "", marca: "", falhas: 0 }] };
  const go = () => watchLearning({ now: T0, store, load: async () => late, send: async (d, payload) => { sent.push(`${(d.s as { endpoint: string }).endpoint}:${JSON.parse(payload).title}`); return 201; } });
  await go(); await go(); kept.delete("agentes-visto"); await go();
  assert.deepEqual(sent, ["dono:Os agentes estão parados"]);
  kept.delete("agentes-visto"); kept.delete("agentes-avisado"); assert.equal(await watchLearning({ now: T0, store, load: async () => { throw new Error("sem rede"); } }), 0);
});
